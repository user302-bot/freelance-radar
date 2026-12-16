import { handleUpdate, loadState, realDeps, runCheck, COMMANDS } from "./bot";
import { hasSecret, tgBase } from "./config";
import { escapeHtml as e, Telegram, webhookSecret } from "./telegram";
import type { Env } from "./types";

function page(title: string, body: string, status = 200): Response {
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title>
<style>body{font:17px/1.5 system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;color:#1d1d1f}h1{font-size:24px}a.btn{display:inline-block;background:#229ed9;color:#fff;padding:12px 18px;border-radius:12px;text-decoration:none;font-weight:600}.muted{color:#6e6e73;font-size:15px}</style>
</head><body>${body}</body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

/** Opening the Worker's address once connects Telegram to it. */
async function setup(env: Env, origin: string): Promise<Response> {
  if (!hasSecret(env.TELEGRAM_BOT_TOKEN)) {
    return page(
      "Нужен токен бота",
      `<h1>Почти готово</h1><p>Добавьте секрет <b>TELEGRAM_BOT_TOKEN</b> в настройках этого Worker в Cloudflare (Settings → Variables and Secrets), затем откройте эту страницу ещё раз.</p>`,
    );
  }
  const tg = new Telegram(env.TELEGRAM_BOT_TOKEN, realDeps.fetch, tgBase(env));
  try {
    await tg.setWebhook(`${origin}/telegram`, await webhookSecret(env.TELEGRAM_BOT_TOKEN));
    await tg.setCommands(COMMANDS).catch(() => undefined);
    const me = await tg.call<{ username?: string }>("getMe", {});
    const state = await loadState(env.STATE);
    const link = me.username ? `https://t.me/${me.username}` : "";
    const next = state.chatId
      ? `<p>Бот уже привязан к вашему чату и проверяет заказы каждые 10 минут.</p>`
      : `<p>Откройте бота в Telegram и нажмите <b>Start</b>.</p>`;
    return page(
      "Бот подключён",
      `<h1>✅ Бот подключён</h1>${next}${link ? `<p><a class="btn" href="${e(link)}">Открыть @${e(me.username ?? "")}</a></p>` : ""}<p class="muted">Эту страницу можно открывать сколько угодно раз, ничего не сломается.</p>`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return page(
      "Ошибка",
      `<h1>Не получилось подключить Telegram</h1><p>${e(msg)}</p><p class="muted">Чаще всего это значит, что токен бота скопирован не полностью. Проверьте секрет TELEGRAM_BOT_TOKEN.</p>`,
      502,
    );
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/telegram") {
      if (!hasSecret(env.TELEGRAM_BOT_TOKEN)) return new Response("not configured", { status: 503 });
      const expected = await webhookSecret(env.TELEGRAM_BOT_TOKEN);
      if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== expected) {
        return new Response("forbidden", { status: 403 });
      }
      let update: unknown;
      try {
        update = await request.json();
      } catch {
        return new Response("bad request", { status: 400 });
      }
      ctx.waitUntil(handleUpdate(env, update as Parameters<typeof handleUpdate>[1]).catch((err) => console.error("update failed", err)));
      return new Response("ok");
    }
    if (request.method === "GET" && url.pathname === "/") return setup(env, url.origin);
    if (url.pathname === "/health") return new Response("ok");
    return new Response("not found", { status: 404 });
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runCheck(env, realDeps).then(
        (r) => console.log("check", JSON.stringify(r)),
        (err) => console.error("check failed", err),
      ),
    );
  },
} satisfies ExportedHandler<Env>;
