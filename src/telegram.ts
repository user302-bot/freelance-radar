type FetchFn = typeof fetch;

export interface InlineButton {
  text: string;
  url?: string;
  callback_data?: string;
}

export interface TgMessage {
  message_id?: number;
}

export class TelegramError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "TelegramError";
  }
}

export class Telegram {
  constructor(
    private readonly token: string,
    private readonly fetchFn: FetchFn = (...a) => fetch(...a),
    private readonly base: string = "https://api.telegram.org",
  ) {}

  async call<T = unknown>(method: string, payload: Record<string, unknown>): Promise<T> {
    const res = await this.fetchFn(`${this.base}/bot${this.token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    let body: { ok?: boolean; result?: T; description?: string } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      // handled below
    }
    if (!res.ok || !body.ok) {
      // Never put the token in an error message.
      throw new TelegramError(`${method}: ${body.description ?? `HTTP ${res.status}`}`, res.status);
    }
    return body.result as T;
  }

  send(chatId: number, html: string, buttons?: InlineButton[][]): Promise<TgMessage> {
    return this.call<TgMessage>("sendMessage", {
      chat_id: chatId,
      text: html,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}),
    });
  }

  sendPlain(chatId: number, text: string, buttons?: InlineButton[][]): Promise<TgMessage> {
    return this.call<TgMessage>("sendMessage", {
      chat_id: chatId,
      text,
      link_preview_options: { is_disabled: true },
      ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}),
    });
  }

  /** Take the buttons off a message, so Send cannot be pressed twice. */
  removeButtons(chatId: number, messageId: number): Promise<unknown> {
    return this.call("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } });
  }

  answerCallback(id: string, text?: string): Promise<unknown> {
    return this.call("answerCallbackQuery", { callback_query_id: id, ...(text ? { text } : {}) });
  }

  setWebhook(url: string, secret: string): Promise<unknown> {
    return this.call("setWebhook", {
      url,
      secret_token: secret,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: false,
    });
  }

  setCommands(commands: { command: string; description: string }[]): Promise<unknown> {
    return this.call("setMyCommands", { commands });
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Secret Telegram sends back on every webhook call, derived from the bot token. */
export async function webhookSecret(token: string): Promise<string> {
  const data = new TextEncoder().encode(`freelance-radar:${token}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
