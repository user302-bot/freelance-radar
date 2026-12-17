import { readConfig } from "./config";
import { FreelancehuntError, fhPlaceBid } from "./freelancehunt";
import { FreelancerError, getSelfId, placeBid } from "./freelancer";
import { advise } from "./pricing";
import { canSend, projectFor, writeProposal, siteName, tokenName, urlOf } from "./source";
import type { Telegram } from "./telegram";
import type { Draft, Env, State } from "./types";

const WEEK = 7 * 24 * 3600;
/** Freelancer.com asks for a proposal of this length. */
export const MIN_TEXT = 100;
export const MAX_TEXT = 1500;
/** Freelancehunt limits are not published; these only catch an empty or runaway text. */
export const FH_MIN_TEXT = 30;
export const FH_MAX_TEXT = 3000;

const draftKey = (projectId: number) => `draft:${projectId}`;
const messageKey = (messageId: number) => `msg:${messageId}`;
const sentKey = (projectId: number) => `bid:${projectId}`;

export const sendButton = (projectId: number) => [[{ text: "🚀 Отправить отклик", callback_data: `s:${projectId}` }]];

export async function saveDraft(kv: KVNamespace, projectId: number, draft: Draft, messageId?: number): Promise<void> {
  await kv.put(draftKey(projectId), JSON.stringify(draft), { expirationTtl: WEEK });
  if (messageId) await kv.put(messageKey(messageId), String(projectId), { expirationTtl: WEEK });
}

export async function loadDraft(kv: KVNamespace, projectId: number): Promise<Draft | null> {
  return kv.get<Draft>(draftKey(projectId), "json");
}

/** Which project a draft message belongs to, if it is one. */
export async function projectOfMessage(kv: KVNamespace, messageId: number): Promise<number | null> {
  const v = await kv.get(messageKey(messageId));
  return v ? Number(v) : null;
}

export async function alreadySent(kv: KVNamespace, projectId: number): Promise<boolean> {
  return (await kv.get(sentKey(projectId))) !== null;
}

/**
 * A reply to a draft replaces its text. "Цена: 300" and "Срок: 5" on the
 * first lines change the amount and the days.
 */
export function parseEdit(text: string): { text: string; amount?: number; days?: number } {
  const lines = text.replace(/\r/g, "").split("\n");
  let amount: number | undefined;
  let days: number | undefined;
  while (lines.length) {
    const line = lines[0].trim();
    const price = /^(цена|ціна|сумма|сума|вартість|стоимость|ставка|price)\s*:?\s*[$€£₹₴]?\s*(\d+(?:[.,]\d+)?)/i.exec(line);
    const term = /^(срок|термін|дней|днів|days?)\s*:?\s*(\d+)/i.exec(line);
    if (price) amount = Number(price[2].replace(",", "."));
    else if (term) days = Number(term[2]);
    else if (line !== "") break;
    lines.shift();
  }
  return { text: lines.join("\n").trim(), amount, days };
}

export function draftSummary(d: Draft): string {
  return d.type === "hourly" ? `${d.sign}${d.amount}/час, срок ${d.days} дн.` : `${d.sign}${d.amount}, срок ${d.days} дн.`;
}

function bidErrorText(err: unknown): string {
  if (err instanceof FreelancehuntError) {
    if (err.status === 401 || err.status === 403) {
      return `Freelancehunt не принял отклик: ${err.message}. Если дело в ключе, сделайте новый на freelancehunt.com/my/api2 и замените секрет FREELANCEHUNT_TOKEN.`;
    }
    if (err.status === 429) return "Freelancehunt просит подождать. Попробуйте через пару минут.";
    return `Freelancehunt не принял отклик: ${err.message}`;
  }
  if (err instanceof FreelancerError) {
    if (err.status === 401 || err.status === 403) {
      return "Freelancer.com не принял ключ: возможно, он истёк или у него нет права на ставки. Сделайте новый ключ с этим правом и замените секрет FREELANCER_TOKEN.";
    }
    if (err.status === 429) return "Freelancer.com просит подождать. Попробуйте через пару минут.";
    return `Freelancer.com не принял отклик: ${err.message}`;
  }
  return `Не получилось отправить отклик: ${err instanceof Error ? err.message : String(err)}`;
}

export interface SendDeps {
  fetch: typeof fetch;
  now: () => number;
}

/** Send the proposal for one project. Runs only when the user presses Send. */
export async function sendBid(
  env: Env,
  deps: SendDeps,
  tg: Telegram,
  state: State,
  chatId: number,
  projectId: number,
  messageId?: number,
): Promise<{ sent: boolean; stateChanged: boolean }> {
  const result = { sent: false, stateChanged: false };
  const cfg = readConfig(env);
  const local = cfg.source === "freelancehunt";
  if (!canSend(env, cfg)) {
    await tg.sendPlain(chatId, `Чтобы отправлять отклики кнопкой, добавьте секрет ${tokenName(cfg)} в настройках Worker (как в инструкции).`);
    return result;
  }
  const kv = env.STATE;
  if (await alreadySent(kv, projectId)) {
    await tg.sendPlain(chatId, "Отклик на этот заказ уже отправлен.");
    return result;
  }
  // Take the button off first, so a second press cannot send twice.
  if (messageId) await tg.removeButtons(chatId, messageId).catch(() => undefined);
  await kv.put(sentKey(projectId), "sending", { expirationTtl: 120 });

  try {
    const project = await projectFor(env, cfg, projectId, deps.fetch);
    if (project.frontend_project_status && project.frontend_project_status !== "open") {
      await kv.delete(sentKey(projectId));
      await tg.sendPlain(chatId, "Этот заказ уже закрыт, отклик не отправлен.");
      return result;
    }
    let draft = await loadDraft(kv, projectId);
    if (!draft) {
      const price = advise(project);
      draft = {
        text: await writeProposal(env, cfg, project, price),
        amount: price.amount,
        days: price.days,
        type: price.type,
        sign: price.currencySign,
      };
    }
    const [minText, maxText] = local ? [FH_MIN_TEXT, FH_MAX_TEXT] : [MIN_TEXT, MAX_TEXT];
    if (draft.text.length < minText || draft.text.length > maxText) {
      await kv.delete(sentKey(projectId));
      await tg.sendPlain(
        chatId,
        `Текст отклика должен быть от ${minText} до ${maxText} символов, сейчас ${draft.text.length}. Ответьте на черновик другим текстом.`,
        sendButton(projectId),
      );
      return result;
    }
    if (local) {
      await fhPlaceBid(
        env,
        cfg,
        {
          projectId,
          amount: draft.amount,
          currency: project.currency?.code ?? "UAH",
          days: Math.max(1, draft.days),
          comment: draft.text,
          safeType: project.safe_type ?? null,
        },
        deps.fetch,
      );
    } else {
      if (!state.bidderId) {
        state.bidderId = await getSelfId(env, cfg, deps.fetch);
        result.stateChanged = true;
      }
      await placeBid(
        env,
        cfg,
        { projectId, bidderId: state.bidderId, amount: draft.amount, period: Math.max(1, draft.days), description: draft.text },
        deps.fetch,
      );
    }
    await kv.put(sentKey(projectId), JSON.stringify({ at: deps.now() }), { expirationTtl: 60 * 24 * 3600 });
    await tg.sendPlain(chatId, `✅ Отклик отправлен на ${siteName(cfg)}: ${draftSummary(draft)}\n${urlOf(project, cfg)}`);
    result.sent = true;
  } catch (err) {
    await kv.delete(sentKey(projectId)).catch(() => undefined);
    await tg.sendPlain(chatId, bidErrorText(err), sendButton(projectId)).catch(() => undefined);
  }
  return result;
}
