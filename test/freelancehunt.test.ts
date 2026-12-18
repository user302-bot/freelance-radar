import { describe, expect, it } from "vitest";
import { handleUpdate, runCheck, saveState } from "../src/bot";
import { readConfig } from "../src/config";
import { judge } from "../src/filter";
import { fhSearch, toProject } from "../src/freelancehunt";
import { budgetLine } from "../src/format";
import { advise } from "../src/pricing";
import { draftLocalProposal } from "../src/proposal-local";
import { proposalFor, writeProposal } from "../src/source";
import { makeEnv, NOW, telegramCalls } from "./helpers";

const iso = (t: number) => new Date(t * 1000).toISOString();

/** A project as Freelancehunt's API v2 documents it. */
function raw(over: Record<string, any> = {}, attrs: Record<string, any> = {}) {
  return {
    id: 777001,
    type: "project",
    attributes: {
      name: "Зробити лендінг для кав'ярні",
      description: "Потрібен адаптивний лендінг з формою замовлення. Є макет у Figma.",
      skills: [
        { id: 124, name: "Веб-програмування" },
        { id: 99, name: "HTML і CSS верстка" },
      ],
      status: { id: 11, name: "Прийом ставок" },
      budget: { amount: 8000, currency: "UAH" },
      bid_count: 4,
      is_remote_job: false,
      is_premium: false,
      is_only_for_plus: false,
      safe_type: "employer",
      employer: { id: 55, login: "client55" },
      published_at: iso(NOW - 300),
      expired_at: iso(NOW + 7 * 86400),
      ...attrs,
    },
    links: { self: { api: "https://api.freelancehunt.com/v2/projects/777001", web: "https://freelancehunt.com/project/lending/777001.html" } },
    ...over,
  };
}

interface Call {
  url: string;
  method: string;
  body?: Record<string, any>;
  headers: Record<string, string>;
}

function fhFetch(opts: { pages?: any[][]; bids?: any[]; status?: number; bidStatus?: number; single?: any } = {}) {
  const calls: Call[] = [];
  let messageId = 500;
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init?.method ?? "GET", body, headers });
    if (url.startsWith("https://api.telegram.org/")) {
      if (url.endsWith("/sendMessage")) return Response.json({ ok: true, result: { message_id: ++messageId } });
      return Response.json({ ok: true, result: true });
    }
    if (opts.status && opts.status !== 200) {
      return Response.json({ error: { status: opts.status, title: "Unauthorized", detail: "Invalid token" } }, { status: opts.status });
    }
    const bidsPath = /\/v2\/projects\/(\d+)\/bids$/.exec(url);
    if (bidsPath && init?.method === "POST") {
      if (opts.bidStatus && opts.bidStatus !== 200) {
        return Response.json({ error: { status: opts.bidStatus, title: "Bad request", detail: "Ставки закінчились" } }, { status: opts.bidStatus });
      }
      return Response.json({ data: { id: 1, type: "bid" } });
    }
    if (bidsPath) return Response.json({ data: opts.bids ?? [] });
    if (/\/v2\/projects\/\d+$/.test(url)) return Response.json({ data: opts.single ?? raw() });
    const page = Number(/page%5Bnumber%5D=(\d+)/.exec(url)?.[1] ?? 1);
    const pages = opts.pages ?? [[raw()]];
    const data = pages[page - 1] ?? [];
    return Response.json({ data, links: page < pages.length ? { next: `https://api.freelancehunt.com/v2/projects?page[number]=${page + 1}` } : {} });
  }) as typeof fetch;
  return { fn, calls };
}

const fhEnv = (extra = {}) => makeEnv({ FREELANCEHUNT_TOKEN: "fh-tok", ...extra });
const cfg = readConfig(fhEnv());
const deps = (fn: typeof fetch) => ({ fetch: fn, now: () => NOW });

async function linked(extra = {}) {
  const env = fhEnv(extra);
  await saveState(env.STATE as unknown as KVNamespace, { seen: [], chatId: 42, lastRunAt: NOW - 600 });
  return env;
}

describe("Freelancehunt", () => {
  it("switches to Freelancehunt once its token is set", () => {
    expect(cfg.source).toBe("freelancehunt");
    expect(readConfig(makeEnv()).source).toBe("freelancer");
    expect(readConfig(fhEnv({ SOURCE: "freelancer" })).source).toBe("freelancer");
  });

  it("reads a project from the API", () => {
    const p = toProject(raw(), cfg)!;
    expect(p).toMatchObject({
      id: 777001,
      source: "freelancehunt",
      type: "fixed",
      currency: { code: "UAH", sign: "₴" },
      budget: { maximum: 8000 },
      bid_stats: { bid_count: 4 },
      language: "uk",
      frontend_project_status: "open",
      url: "https://freelancehunt.com/project/lending/777001.html",
      safe_type: "employer",
    });
    expect(p.time_submitted).toBe(NOW - 300);
    expect(toProject(raw({}, { name: "Сделать сайт", description: "Нужен сайт" }), cfg)?.language).toBe("ru");
  });

  it("pages through new projects and stops at old ones", async () => {
    const old = raw({ id: 2 }, { published_at: iso(NOW - 5 * 3600) });
    const { fn, calls } = fhFetch({ pages: [[raw({ id: 1 })], [old], [raw({ id: 3 })]] });
    const found = await fhSearch(fhEnv(), cfg, NOW - 3600, fn);
    expect(found.map((p) => p.id)).toEqual([1, 2]);
    expect(calls).toHaveLength(2);
    expect(calls[0].headers.authorization).toBe("Bearer fh-tok");
  });

  it("keeps work the bot looks for and skips the rest", () => {
    const p = (attrs: Record<string, any>) => toProject(raw({}, attrs), cfg)!;
    expect(judge(p({}), cfg).ok).toBe(true);
    expect(judge(p({ name: "Телеграм бот для запису клієнтів", skills: [] }), cfg).ok).toBe(true);
    expect(judge(p({ name: "Написати 10 статей для блогу", skills: [] }), cfg).ok).toBe(true);
    expect(judge(p({ is_only_for_plus: true }), cfg).ok).toBe(false);
    expect(judge(p({ is_remote_job: true }), cfg).ok).toBe(false);
    expect(judge(p({ budget: { amount: 300, currency: "UAH" } }), cfg).ok).toBe(false);
    expect(judge(p({ name: "Доробити сайт на WordPress" }), cfg).ok).toBe(false);
    expect(judge(p({ name: "Курсова робота з економіки", skills: [] }), cfg).ok).toBe(false);
    expect(judge(p({ name: "Розробка логотипу", skills: [{ id: 1, name: "Логотипи" }] }), cfg).ok).toBe(false);
  });

  it("suggests a price in hryvnias inside the client's budget", () => {
    const price = advise(toProject(raw(), cfg)!);
    expect(price.currencyCode).toBe("UAH");
    expect(price.amount).toBeGreaterThan(0);
    expect(price.amount).toBeLessThanOrEqual(8000);
    expect(price.payoutUsd).toBeUndefined();
    expect(price.why.join(" ")).toContain("₴8000");
  });

  it("drafts the proposal in the project's language", () => {
    const uk = toProject(raw(), cfg)!;
    const textUk = draftLocalProposal(uk, advise(uk), "Дмитро");
    expect(textUk).toContain("Добрий день!");
    expect(textUk).toContain("грн");
    expect(textUk).not.toContain("\n");
    expect(textUk).not.toContain("Дмитро");
    const ru = toProject(raw({}, { name: "Сделать лендинг для кофейни", description: "Нужен адаптивный лендинг" }), cfg)!;
    expect(draftLocalProposal(ru, advise(ru), "Дмитро")).toContain("Здравствуйте!");
  });

  it("sends found projects with a link to Freelancehunt", async () => {
    const env = await linked();
    const bids = [1, 2].map((i) => ({ id: i, attributes: { budget: { amount: 6000, currency: "UAH" } } }));
    const { fn, calls } = fhFetch({ bids });
    const r = await runCheck(env, deps(fn));
    expect(r.sent).toBe(1);
    const msg = telegramCalls(calls as any, "sendMessage")[0].body!;
    expect(String(msg.text)).toContain("Зробити лендінг");
    expect(String(msg.text)).toContain("₴");
    expect(String(msg.text)).toContain("средняя ₴6,000");
    expect(JSON.stringify(msg.reply_markup)).toContain("freelancehunt.com/project/lending/777001.html");
  });

  it("tells the user once when the token is refused", async () => {
    const env = await linked();
    const { fn, calls } = fhFetch({ status: 401 });
    await runCheck(env, deps(fn));
    await runCheck(env, deps(fn));
    const warnings = telegramCalls(calls as any, "sendMessage").map((c) => String(c.body?.text));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("FREELANCEHUNT_TOKEN");
  });

  it("places the bid on Freelancehunt only after Send is pressed", async () => {
    const env = await linked();
    const { fn, calls } = fhFetch();
    const press = (data: string, messageId = 600) => ({ callback_query: { id: "cb", data, message: { message_id: messageId, chat: { id: 42 } } } });
    await handleUpdate(env, press("d:777001"), deps(fn));
    const draft = telegramCalls(calls as any, "sendMessage")[0].body!;
    expect(String(draft.text)).toContain("На Freelancehunt отклик уйдёт");
    expect(String(draft.text)).toContain("Добрий день!");
    const posts = () => calls.filter((c) => c.method === "POST" && c.url.includes("api.freelancehunt.com"));
    expect(posts()).toHaveLength(0);

    await handleUpdate(env, press("s:777001", 501), deps(fn));
    expect(posts()).toHaveLength(1);
    expect(posts()[0].url).toBe("https://api.freelancehunt.com/v2/projects/777001/bids");
    expect(posts()[0].body).toMatchObject({ budget: { currency: "UAH" }, safe_type: "employer" });
    expect(posts()[0].body?.days).toBeGreaterThan(0);
    expect(String(posts()[0].body?.comment)).toContain("Добрий день!");
    expect(String(telegramCalls(calls as any, "sendMessage").at(-1)?.body?.text)).toContain("✅ Отклик отправлен на Freelancehunt");
  });

  it("skips mass hiring posts and answers English posts in English", () => {
    const en = (name: string) =>
      toProject(raw({}, { name, description: "We need an English book translated into Ukrainian.", skills: [{ id: 1, name: "Text Translation" }], budget: { amount: 1500, currency: "UAH" } }), cfg)!;
    expect(judge(en("International Freelance Book Translators Wanted – Multiple Languages"), cfg).ok).toBe(false);
    const ok = en("English to Ukrainian Book Translation");
    expect(ok.language).toBe("en");
    expect(judge(ok, cfg).ok).toBe(true);
    const text = proposalFor(ok, advise(ok), cfg);
    expect(text).toContain("Hi,");
    expect(text).not.toContain("Freelancer portfolio");
  });

  it("skips video, even when AI is in the title", () => {
    const p = toProject(
      raw({}, { name: "Створення AI відео", skills: [{ id: 1, name: "AI Video Creation" }, { id: 2, name: "Audio & Video Editing" }] }),
      cfg,
    )!;
    expect(judge(p, cfg).ok).toBe(false);
  });

  it("asks the AI model for the draft and keeps the template as a fallback", async () => {
    const p = toProject(raw(), cfg)!;
    const price = advise(p);
    const inputs: any[] = [];
    const good = `Добрий день! Лендінг для кав'ярні з формою замовлення зроблю за вашим макетом у Figma.\n\nЗа роботу візьму ${price.amount} грн, ${price.days} днів. Форма має надсилати замовлення на пошту чи в CRM?`;
    const ai = (response: string) => ({ run: async (_m: string, input: any) => (inputs.push(input), { response }) });
    const env = fhEnv({ AI: ai(good) });
    expect(await writeProposal(env, readConfig(env), p, price)).toBe(good.replace("\n\n", " "));
    expect(JSON.stringify(inputs[0].messages)).toContain("Зробити лендінг для кав'ярні");

    // A link, a list or a missing price means the template is used.
    for (const bad of [`${good} https://t.me/x`, `1. Зроблю\n2. Здам\n${good}`, good.replace(String(price.amount), "1")]) {
      const e2 = fhEnv({ AI: ai(bad) });
      expect(await writeProposal(e2, readConfig(e2), p, price)).toContain("Пропоную так");
    }
    const off = fhEnv({ AI: ai(good), AI_MODEL: "off" });
    expect(await writeProposal(off, readConfig(off), p, price)).toContain("Пропоную так");
    const broken = fhEnv({ AI: { run: async () => { throw new Error("limit"); } } });
    expect(await writeProposal(broken, readConfig(broken), p, price)).toContain("Пропоную так");
  });

  it("reads budgets in złoty, euro and dollars as those currencies", () => {
    const pln = toProject(raw({}, { name: "AI-пайплайн для YouTube", budget: { amount: 1000, currency: "PLN" } }), cfg)!;
    expect(pln.currency).toMatchObject({ code: "PLN" });
    const line = budgetLine(pln);
    expect(line).toContain("1,000 PLN");
    expect(line).not.toContain("₴");
    expect(line).toMatch(/≈ \$2[5-9]\d/);
    const price = advise(pln);
    expect(price.currencyCode).toBe("PLN");
    expect(price.amount).toBeLessThanOrEqual(1000);
    expect(price.amountUsd).toBeGreaterThan(100);
    const eur = toProject(raw({}, { budget: { amount: 500, currency: "EUR" } }), cfg)!;
    expect(budgetLine(eur)).toContain("€500");
    expect(advise(eur).amount).toBeLessThanOrEqual(500);
    const odd = toProject(raw({}, { budget: { amount: 500, currency: "XYZ" } }), cfg)!;
    expect(odd.budget).toBeUndefined();
  });

  it("never suggests more than the client's budget", () => {
    for (const amount of [1000, 2500, 4300, 6100, 10000, 12345]) {
      const p = toProject(raw({}, { budget: { amount, currency: "UAH" } }), cfg)!;
      expect(advise(p).amount).toBeLessThanOrEqual(amount);
    }
  });

  it("drafts with the same price and type of work as the message", async () => {
    const env = await linked();
    const listed = raw({}, {
      name: "Доопрацювання BAS / BAF для автобізнесу, API",
      description: "Потрібна автоматизація обліку та інтеграція API.",
      skills: [{ id: 5, name: "Автоматизація управління підприємством" }],
      budget: { amount: 10000, currency: "UAH" },
    });
    // The single-project answer can differ from the list (here: no skills).
    const single = raw({}, { ...listed.attributes, skills: [] });
    const { fn, calls } = fhFetch({ pages: [[listed]], single });
    await runCheck(env, deps(fn));
    const msg = String(telegramCalls(calls as any, "sendMessage")[0].body?.text);
    const shown = /Ставьте ₴([\d,]+)/.exec(msg)?.[1].replace(/,/g, "");
    await handleUpdate(env, { callback_query: { id: "cb", data: "d:777001", message: { message_id: 600, chat: { id: 42 } } } }, deps(fn));
    const draft = String(telegramCalls(calls as any, "sendMessage").at(-1)?.body?.text);
    expect(draft).toContain(`Сумма: ₴${shown},`);
    expect(draft).not.toContain("адаптивні сайти");
    expect(draft).toContain("скрипти");
  });

  it("shows the site's reason when a bid is refused", async () => {
    const env = await linked();
    const { fn, calls } = fhFetch({ bidStatus: 422 });
    await handleUpdate(env, { callback_query: { id: "cb", data: "s:777001", message: { message_id: 600, chat: { id: 42 } } } }, deps(fn));
    const last = String(telegramCalls(calls as any, "sendMessage").at(-1)?.body?.text);
    expect(last).toContain("Ставки закінчились");
  });
});
