import { describe, expect, it } from "vitest";
import { handleUpdate, loadState, runCheck, saveState } from "../src/bot";
import worker from "../src/index";
import { webhookSecret } from "../src/telegram";
import { fakeFetch, makeEnv, NOW, project, telegramCalls } from "./helpers";

const deps = (fn: typeof fetch, now = NOW) => ({ fetch: fn, now: () => now });

async function linked(extra = {}) {
  const env = makeEnv(extra);
  await saveState(env.STATE as unknown as KVNamespace, { seen: [], chatId: 42, lastRunAt: NOW - 600 });
  return env;
}

describe("runCheck", () => {
  it("does nothing until someone presses Start", async () => {
    const env = makeEnv();
    const { fn, calls } = fakeFetch({ projects: [project()] });
    expect(await runCheck(env, deps(fn))).toMatchObject({ sent: 0, skippedReason: "no chat yet" });
    expect(calls).toHaveLength(0);
  });

  it("sends new matching projects once, with buttons", async () => {
    const env = await linked();
    const good = project();
    const wp = project({ id: 1002, title: "WordPress site fix" });
    const users = { "77": { id: 77, location: { country: { name: "Germany" } }, employer_reputation: { entire_history: { overall: 4.8, reviews: 5 } } } };
    const { fn, calls } = fakeFetch({ projects: [good, wp], users });

    const r = await runCheck(env, deps(fn));
    expect(r.sent).toBe(1);
    const sends = telegramCalls(calls, "sendMessage");
    expect(sends).toHaveLength(1);
    expect(sends[0].body?.chat_id).toBe(42);
    expect(String(sends[0].body?.text)).toContain("Germany, ★ 4.8");
    const kb = (sends[0].body?.reply_markup as { inline_keyboard: { url?: string; callback_data?: string }[][] }).inline_keyboard[0];
    expect(kb[0].url).toBe("https://www.freelancer.com/projects/nextjs/build-landing-page-saas");
    expect(kb[1].callback_data).toBe("d:1001");

    // Freelancer was asked for new active projects with details, once per search phrase.
    const searches = calls.filter((c) => c.url.includes("/api/projects/0.1/projects/active/"));
    expect(searches).toHaveLength(14);
    const u = new URL(searches[0].url);
    expect(u.searchParams.get("query")).toBe("website");
    expect(u.searchParams.get("job_details")).toBe("true");
    expect(Number(u.searchParams.get("from_time"))).toBe(NOW - 600 - 900);
    expect(searches[0].headers["freelancer-oauth-v1"]).toBeUndefined();

    // Second run: nothing new to send.
    const again = fakeFetch({ projects: [good, wp] });
    expect((await runCheck(env, deps(again.fn, NOW + 600))).sent).toBe(0);
    expect(telegramCalls(again.calls, "sendMessage")).toHaveLength(0);
  });

  it("sends the token when one is set", async () => {
    const env = await linked({ FREELANCER_TOKEN: "tok" });
    const { fn, calls } = fakeFetch({ projects: [] });
    await runCheck(env, deps(fn));
    expect(calls[0].headers["freelancer-oauth-v1"]).toBe("tok");
  });

  it("sends at most 3 on the very first check, newest first", async () => {
    const env = makeEnv();
    await saveState(env.STATE as unknown as KVNamespace, { seen: [], chatId: 42 });
    const many = [1, 2, 3, 4, 5].map((i) => project({ id: i, time_submitted: NOW - i * 60 }));
    const { fn, calls } = fakeFetch({ projects: many });
    expect((await runCheck(env, deps(fn))).sent).toBe(3);
    const ids = telegramCalls(calls, "sendMessage").map((c) => (c.body?.reply_markup as any).inline_keyboard[0][1].callback_data);
    expect(ids).toEqual(["d:1", "d:2", "d:3"]);
  });

  it("stays quiet while paused, unless asked by hand", async () => {
    const env = await linked();
    const s = await loadState(env.STATE as unknown as KVNamespace);
    await saveState(env.STATE as unknown as KVNamespace, { ...s, paused: true });
    const { fn } = fakeFetch({ projects: [project()] });
    expect((await runCheck(env, deps(fn))).skippedReason).toBe("paused");
    expect((await runCheck(env, deps(fn), { manual: true })).sent).toBe(1);
  });

  it("tells the user once when Freelancer.com wants a token", async () => {
    const env = await linked();
    const { fn, calls } = fakeFetch({ freelancerStatus: 401 });
    const r = await runCheck(env, deps(fn));
    expect(r.error).toContain("FREELANCER_TOKEN");
    expect(telegramCalls(calls, "sendMessage")).toHaveLength(1);
    // Stops after the first refused search instead of trying all five.
    expect(calls.filter((c) => c.url.includes("freelancer.com"))).toHaveLength(1);

    const again = fakeFetch({ freelancerStatus: 401 });
    await runCheck(env, deps(again.fn, NOW + 600));
    expect(telegramCalls(again.calls, "sendMessage")).toHaveLength(0);

    const fixed = fakeFetch({ projects: [] });
    await runCheck(env, deps(fixed.fn, NOW + 1200));
    const msgs = telegramCalls(fixed.calls, "sendMessage");
    expect(msgs).toHaveLength(1);
    expect(String(msgs[0].body?.text)).toContain("Снова получаю");
  });

  it("writes the state once per check", async () => {
    const env = await linked();
    const before = env.STATE.statePuts;
    const { fn } = fakeFetch({ projects: [project(), project({ id: 5 })] });
    await runCheck(env, deps(fn));
    expect(env.STATE.statePuts - before).toBe(1);
  });
});

describe("handleUpdate", () => {
  const msg = (text: string, chatId = 42) => ({ message: { chat: { id: chatId, type: "private" }, text } });

  it("links the first chat that presses Start and refuses others", async () => {
    const env = makeEnv();
    const { fn, calls } = fakeFetch({});
    await handleUpdate(env, msg("/start"), deps(fn));
    expect((await loadState(env.STATE as unknown as KVNamespace)).chatId).toBe(42);
    expect(String(telegramCalls(calls, "sendMessage")[0].body?.text)).toContain("бот привязан");

    const other = fakeFetch({});
    await handleUpdate(env, msg("/start", 99), deps(other.fn));
    expect((await loadState(env.STATE as unknown as KVNamespace)).chatId).toBe(42);
    expect(String(telegramCalls(other.calls, "sendMessage")[0].body?.text)).toContain("другого человека");

    const stranger = fakeFetch({});
    await handleUpdate(env, msg("/status", 99), deps(stranger.fn));
    expect(stranger.calls).toHaveLength(0);
  });

  it("ignores group chats", async () => {
    const env = makeEnv();
    const { fn, calls } = fakeFetch({});
    await handleUpdate(env, { message: { chat: { id: -5, type: "group" }, text: "/start" } }, deps(fn));
    expect(calls).toHaveLength(0);
  });

  it("pauses, resumes and reports status", async () => {
    const env = await linked();
    const { fn, calls } = fakeFetch({});
    await handleUpdate(env, msg("/pause"), deps(fn));
    expect((await loadState(env.STATE as unknown as KVNamespace)).paused).toBe(true);
    await handleUpdate(env, msg("/status"), deps(fn));
    expect(String(telegramCalls(calls, "sendMessage").at(-1)?.body?.text)).toContain("На паузе");
    await handleUpdate(env, msg("/resume"), deps(fn));
    expect((await loadState(env.STATE as unknown as KVNamespace)).paused).toBe(false);
  });

  it("checks right away on /check", async () => {
    const env = await linked();
    const { fn, calls } = fakeFetch({ projects: [] });
    await handleUpdate(env, msg("/check"), deps(fn));
    const texts = telegramCalls(calls, "sendMessage").map((c) => String(c.body?.text));
    expect(texts).toEqual(["Проверяю…", "Новых подходящих заказов пока нет."]);
  });

  it("sends a proposal draft for the draft button", async () => {
    const env = await linked();
    const { fn, calls } = fakeFetch({ single: project() });
    await handleUpdate(env, { callback_query: { id: "cb1", data: "d:1001", message: { chat: { id: 42 } } } }, deps(fn));
    expect(calls.some((c) => c.url.includes("/api/projects/0.1/projects/1001/"))).toBe(true);
    expect(telegramCalls(calls, "answerCallbackQuery")).toHaveLength(1);
    const draft = String(telegramCalls(calls, "sendMessage")[0].body?.text);
    expect(draft).toContain("Сумма: $350, срок:");
    expect(draft).toContain("My price is $350.");
    expect(telegramCalls(calls, "sendMessage")[0].body?.parse_mode).toBeUndefined();
  });
});

describe("sending proposals", () => {
  const press = (data: string, messageId = 600) => ({
    callback_query: { id: "cb", data, message: { message_id: messageId, chat: { id: 42 } } },
  });
  const bidCalls = <T extends { url: string }>(calls: T[]) => calls.filter((c) => c.url.includes("/api/projects/0.1/bids/"));

  it("shows no Send button without a Freelancer token", async () => {
    const env = await linked();
    const { fn, calls } = fakeFetch({ single: project() });
    await handleUpdate(env, press("d:1001"), deps(fn));
    expect(telegramCalls(calls, "sendMessage")[0].body?.reply_markup).toBeUndefined();
    await handleUpdate(env, press("s:1001"), deps(fn));
    expect(bidCalls(calls)).toHaveLength(0);
  });

  it("sends the draft only after Send is pressed, and only once", async () => {
    const env = await linked({ FREELANCER_TOKEN: "tok" });
    const { fn, calls } = fakeFetch({ single: project() });
    await handleUpdate(env, press("d:1001"), deps(fn));
    const draftMsg = telegramCalls(calls, "sendMessage")[0].body;
    expect(JSON.stringify(draftMsg?.reply_markup)).toContain("s:1001");
    expect(bidCalls(calls)).toHaveLength(0);

    await handleUpdate(env, press("s:1001", 501), deps(fn));
    const bids = bidCalls(calls);
    expect(bids).toHaveLength(1);
    expect(bids[0].body).toMatchObject({ project_id: 1001, bidder_id: 555, amount: 350, milestone_percentage: 100 });
    expect(String(bids[0].body?.description)).toContain("My price is $350.");
    expect(bids[0].headers["freelancer-oauth-v1"]).toBe("tok");
    expect(telegramCalls(calls, "editMessageReplyMarkup")).toHaveLength(1);
    expect(String(telegramCalls(calls, "sendMessage").at(-1)?.body?.text)).toContain("✅ Отклик отправлен на Freelancer.com: $350");
    expect((await loadState(env.STATE as unknown as KVNamespace)).bidderId).toBe(555);

    await handleUpdate(env, press("s:1001", 501), deps(fn));
    expect(bidCalls(calls)).toHaveLength(1);
    expect(String(telegramCalls(calls, "sendMessage").at(-1)?.body?.text)).toBe("Отклик на этот заказ уже отправлен.");
  });

  it("lets a reply change the text, price and days", async () => {
    const env = await linked({ FREELANCER_TOKEN: "tok" });
    const { fn, calls } = fakeFetch({ single: project() });
    await handleUpdate(env, press("d:1001"), deps(fn));
    const own = "Hello! I have built many landing pages in Next.js and can start today. ".repeat(3).trim();
    await handleUpdate(
      env,
      { message: { message_id: 700, chat: { id: 42, type: "private" }, text: `Цена: 400\nСрок: 6\n\n${own}`, reply_to_message: { message_id: 501 } } },
      deps(fn),
    );
    expect(String(telegramCalls(calls, "sendMessage").at(-1)?.body?.text)).toContain("Черновик обновлён: $400, срок 6 дн.");
    await handleUpdate(env, press("s:1001", 502), deps(fn));
    expect(bidCalls(calls)[0].body).toMatchObject({ amount: 400, period: 6, description: own });
  });

  it("reports a refused proposal and lets you try again", async () => {
    const env = await linked({ FREELANCER_TOKEN: "tok" });
    const { fn, calls } = fakeFetch({ single: project(), bidStatus: 409 });
    await handleUpdate(env, press("s:1001"), deps(fn));
    const last = telegramCalls(calls, "sendMessage").at(-1)?.body;
    expect(String(last?.text)).toContain("You have used all your bids");
    expect(JSON.stringify(last?.reply_markup)).toContain("s:1001");
    const ok = fakeFetch({ single: project() });
    await handleUpdate(env, press("s:1001"), deps(ok.fn));
    expect(bidCalls(ok.calls)).toHaveLength(1);
  });

  it("does not send to a closed project", async () => {
    const env = await linked({ FREELANCER_TOKEN: "tok" });
    const { fn, calls } = fakeFetch({ single: project({ frontend_project_status: "closed" }) });
    await handleUpdate(env, press("s:1001"), deps(fn));
    expect(bidCalls(calls)).toHaveLength(0);
    expect(String(telegramCalls(calls, "sendMessage").at(-1)?.body?.text)).toContain("уже закрыт");
  });
});

describe("worker", () => {
  const ctx = { waitUntil: (p: Promise<unknown>) => void p, passThroughOnException: () => {} } as unknown as ExecutionContext;

  it("rejects webhook calls without the secret", async () => {
    const env = makeEnv();
    const res = await worker.fetch(new Request("https://x.workers.dev/telegram", { method: "POST", body: "{}" }), env, ctx);
    expect(res.status).toBe(403);
  });

  it("accepts webhook calls with the secret", async () => {
    const env = makeEnv();
    const secret = await webhookSecret("123:abc");
    expect(secret).toMatch(/^[0-9a-f]{48}$/);
    const res = await worker.fetch(
      new Request("https://x.workers.dev/telegram", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": secret },
        body: JSON.stringify({}),
      }),
      env,
      ctx,
    );
    expect(res.status).toBe(200);
  });

  it("explains what to do when the bot token is missing", async () => {
    const env = makeEnv({ TELEGRAM_BOT_TOKEN: "" });
    const res = await worker.fetch(new Request("https://x.workers.dev/"), env, ctx);
    expect(await res.text()).toContain("TELEGRAM_BOT_TOKEN");
  });
});
