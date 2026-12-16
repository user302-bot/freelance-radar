import { hasSecret, readConfig, tgBase, type Config } from "./config";
import { judge } from "./filter";
import { draftMessage, plural, projectMessage } from "./format";
import { FreelancerError, getProject, projectUrl, searchActive } from "./freelancer";
import { advise } from "./pricing";
import { draftProposal } from "./proposal";
import { escapeHtml as e, Telegram } from "./telegram";
import type { Env, Owner, Project, State } from "./types";

const STATE_KEY = "state";
const SEEN_LIMIT = 1000;
const FIRST_LOOKBACK = 3 * 3600;
const OVERLAP = 15 * 60;
const FIRST_RUN_MAX = 3;

export interface Deps {
  fetch: typeof fetch;
  /** Unix time in seconds. */
  now: () => number;
}

export const realDeps: Deps = { fetch: (...a) => fetch(...a), now: () => Math.floor(Date.now() / 1000) };

export async function loadState(kv: KVNamespace): Promise<State> {
  const raw = await kv.get<State>(STATE_KEY, "json");
  return { seen: [], ...(raw ?? {}) };
}

export async function saveState(kv: KVNamespace, state: State): Promise<void> {
  state.seen = state.seen.slice(-SEEN_LIMIT);
  await kv.put(STATE_KEY, JSON.stringify(state));
}

export const COMMANDS = [
  { command: "check", description: "Проверить заказы сейчас" },
  { command: "status", description: "Как дела у бота" },
  { command: "pause", description: "Поставить на паузу" },
  { command: "resume", description: "Снова присылать заказы" },
  { command: "help", description: "Что умеет бот" },
];

const HELP = [
  "Каждые 10 минут я проверяю новые заказы на Freelancer.com и присылаю подходящие сюда: сайты и веб-приложения, тексты, переводы, парсеры и автоматизацию, ботов и ИИ, таблицы и данные.",
  "",
  "К каждому заказу пишу цену, которую можно поставить, и почему. Кнопка «Черновик отклика» пришлёт текст на английском: поправьте его и отправьте сами на сайте. Сам я ничего на сайт не отправляю.",
  "",
  "/check проверить сейчас",
  "/status как дела у бота",
  "/pause пауза, /resume снова присылать",
].join("\n");

function errorText(err: unknown): string {
  if (err instanceof FreelancerError) {
    if (err.status === 401 || err.status === 403) {
      return "Freelancer.com не пускает без ключа доступа. Добавьте секрет FREELANCER_TOKEN в настройках Worker (как в инструкции), и я продолжу.";
    }
    if (err.status === 429) return "Freelancer.com просит делать запросы реже. Попробую позже.";
    return `Freelancer.com ответил ошибкой: ${err.message}`;
  }
  return `Ошибка: ${err instanceof Error ? err.message : String(err)}`;
}

export interface CheckResult {
  sent: number;
  found: number;
  error?: string;
  skippedReason?: string;
}

/** Look for new projects and send the good ones to the linked chat. */
export async function runCheck(env: Env, deps: Deps = realDeps, opts: { manual?: boolean } = {}): Promise<CheckResult> {
  if (!hasSecret(env.TELEGRAM_BOT_TOKEN)) return { sent: 0, found: 0, skippedReason: "no telegram token" };
  const cfg = readConfig(env);
  const state = await loadState(env.STATE);
  if (!state.chatId) return { sent: 0, found: 0, skippedReason: "no chat yet" };
  if (state.paused && !opts.manual) return { sent: 0, found: 0, skippedReason: "paused" };

  const tg = new Telegram(env.TELEGRAM_BOT_TOKEN, deps.fetch, tgBase(env));
  const now = deps.now();
  const firstRun = !state.lastRunAt;
  const fromTime = firstRun ? now - FIRST_LOOKBACK : (state.lastRunAt as number) - OVERLAP;

  const projects = new Map<number, Project>();
  const owners = new Map<number, Owner>();
  let error: string | undefined;
  let okQueries = 0;
  for (const q of cfg.queries) {
    try {
      const res = await searchActive(env, cfg, q, fromTime, deps.fetch);
      okQueries++;
      for (const p of res.projects) if (!projects.has(p.id)) projects.set(p.id, p);
      for (const [id, o] of res.owners) owners.set(id, o);
    } catch (err) {
      error = errorText(err);
      if (err instanceof FreelancerError && [401, 403, 429].includes(err.status)) break;
    }
  }

  const seen = new Set(state.seen);
  const picked = [...projects.values()]
    .filter((p) => !seen.has(p.id))
    .map((p) => ({ p, v: judge(p, cfg) }))
    .filter((x) => x.v.ok)
    .sort((a, b) => (b.p.time_submitted ?? 0) - (a.p.time_submitted ?? 0))
    .slice(0, firstRun ? FIRST_RUN_MAX : cfg.maxPerRun);

  let sent = 0;
  for (const { p } of picked) {
    try {
      await sendProject(tg, state.chatId, p, p.owner_id !== undefined ? owners.get(p.owner_id) : undefined, cfg, now);
      state.seen.push(p.id);
      sent++;
    } catch (err) {
      error = errorText(err);
      break;
    }
  }

  // Tell the user once when something breaks, and once when it works again.
  const finalError = okQueries === 0 ? error : sent === 0 && error ? error : undefined;
  if (finalError && finalError !== state.lastError) {
    await tg.send(state.chatId, `⚠️ ${e(finalError)}`).catch(() => undefined);
  } else if (!finalError && state.lastError) {
    await tg.send(state.chatId, "✅ Снова получаю заказы с Freelancer.com.").catch(() => undefined);
  }

  state.lastError = finalError;
  state.lastRunAt = now;
  state.lastSentCount = sent;
  state.totalSent = (state.totalSent ?? 0) + sent;
  await saveState(env.STATE, state);
  return { sent, found: projects.size, error: finalError };
}

async function sendProject(tg: Telegram, chatId: number, p: Project, owner: Owner | undefined, cfg: Config, now: number) {
  const price = advise(p);
  await tg.send(chatId, projectMessage(p, owner, price, now), [
    [
      { text: "Открыть заказ", url: projectUrl(p, cfg) },
      { text: "✍️ Черновик отклика", callback_data: `d:${p.id}` },
    ],
  ]);
}

interface TgUpdate {
  message?: { chat?: { id: number; type?: string }; text?: string };
  callback_query?: { id: string; data?: string; message?: { chat?: { id: number } } };
}

/** Handle one update that Telegram sent to the webhook. */
export async function handleUpdate(env: Env, update: TgUpdate, deps: Deps = realDeps): Promise<void> {
  if (!hasSecret(env.TELEGRAM_BOT_TOKEN)) return;
  const tg = new Telegram(env.TELEGRAM_BOT_TOKEN, deps.fetch, tgBase(env));
  const state = await loadState(env.STATE);

  if (update.callback_query) {
    const cq = update.callback_query;
    const chatId = cq.message?.chat?.id;
    const m = /^d:(\d+)$/.exec(cq.data ?? "");
    if (!m || chatId === undefined || chatId !== state.chatId) {
      await tg.answerCallback(cq.id).catch(() => undefined);
      return;
    }
    const cfg = readConfig(env);
    try {
      const { project } = await getProject(env, cfg, Number(m[1]), deps.fetch);
      const price = advise(project);
      await tg.answerCallback(cq.id, "Готовлю черновик");
      await tg.sendPlain(chatId, draftMessage(price, draftProposal(project, price, cfg.signature)));
    } catch (err) {
      await tg.answerCallback(cq.id, "Не получилось загрузить заказ").catch(() => undefined);
      await tg.sendPlain(chatId, `Не получилось сделать черновик. ${errorText(err)}`).catch(() => undefined);
    }
    return;
  }

  const msg = update.message;
  const chatId = msg?.chat?.id;
  if (!msg || chatId === undefined || msg.chat?.type !== "private") return;
  const cmd = (msg.text ?? "").trim().split(/\s+/)[0].replace(/@.*$/, "").toLowerCase();

  if (cmd === "/start") {
    if (state.chatId && state.chatId !== chatId) {
      await tg.sendPlain(chatId, "Этот бот уже работает для другого человека.");
      return;
    }
    const isNew = !state.chatId;
    state.chatId = chatId;
    state.paused = false;
    await saveState(env.STATE, state);
    await tg.sendPlain(chatId, `${isNew ? "Готово, бот привязан к этому чату. " : ""}${HELP}`);
    if (isNew) await tg.setCommands(COMMANDS).catch(() => undefined);
    return;
  }
  if (chatId !== state.chatId) return; // strangers get nothing

  switch (cmd) {
    case "/pause":
      state.paused = true;
      await saveState(env.STATE, state);
      await tg.sendPlain(chatId, "Пауза. Новые заказы не присылаю, пока не напишете /resume.");
      return;
    case "/resume":
      state.paused = false;
      await saveState(env.STATE, state);
      await tg.sendPlain(chatId, "Снова присылаю заказы. Следующая проверка в течение 10 минут.");
      return;
    case "/status":
      await tg.send(chatId, statusText(state, readConfig(env), deps.now()));
      return;
    case "/check": {
      await tg.sendPlain(chatId, "Проверяю…");
      const r = await runCheck(env, deps, { manual: true });
      if (r.sent === 0 && !r.error) await tg.sendPlain(chatId, "Новых подходящих заказов пока нет.");
      else if (r.error) await tg.sendPlain(chatId, r.error);
      return;
    }
    default:
      await tg.sendPlain(chatId, HELP);
  }
}

export function statusText(state: State, cfg: Config, now: number): string {
  const last = state.lastRunAt ? `${Math.round((now - state.lastRunAt) / 60)} мин назад` : "ещё не было";
  const sent = state.totalSent ?? 0;
  return [
    `<b>${state.paused ? "⏸ На паузе" : "▶️ Работает"}</b>`,
    `Последняя проверка: ${last}`,
    `Всего прислал: ${sent} ${plural(sent, "заказ", "заказа", "заказов")}`,
    state.lastError ? `⚠️ ${e(state.lastError)}` : "Ошибок нет",
    "",
    `Ищу: ${e(cfg.queries.join(", "))}`,
    `Пропускаю: ${e(cfg.exclude.join(", "))}`,
    `Мин. бюджет: $${cfg.minBudgetUsd} (фикс), $${cfg.minHourlyUsd}/час`,
  ].join("\n");
}
