export class TelegramApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly description: string,
    public readonly retryAfterSec?: number
  ) {
    super(`Telegram API error ${status}: ${description}`);
    this.name = "TelegramApiError";
  }
  get blocked(): boolean {
    return this.status === 403 && /blocked|kicked|chat not found|deactivated/i.test(this.description);
  }
}

export interface InlineButton {
  text: string;
  url: string;
}

export interface SendMessageOptions {
  buttons?: InlineButton[][];
  disablePreview?: boolean;
}

export type ChatMemberStatus = "creator" | "administrator" | "member" | "restricted" | "left" | "kicked";

export interface TelegramApi {
  sendMessage(chatId: bigint | number | string, text: string, opts?: SendMessageOptions): Promise<void>;
  sendPhoto(chatId: bigint | number | string, photoUrl: string, caption: string, opts?: SendMessageOptions): Promise<void>;
  getChatMemberStatus(chatId: string, userId: bigint | number | string): Promise<ChatMemberStatus>;
}

type FetchFn = typeof fetch;

export function createTelegramApi(token: string | undefined, fetchImpl: FetchFn = fetch, baseUrl = "https://api.telegram.org"): TelegramApi {
  if (!token) {
    const fail = async () => {
      throw new TelegramApiError(0, "BOT_TOKEN is not configured");
    };
    return { sendMessage: fail, sendPhoto: fail, getChatMemberStatus: fail };
  }
  const base = `${baseUrl}/bot${token}`;

  async function call<T>(method: string, payload?: Record<string, unknown>, timeoutMs = 15_000): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(`${base}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload ?? {}),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: T;
        description?: string;
        parameters?: { retry_after?: number };
      };
      if (!res.ok || body.ok !== true) {
        throw new TelegramApiError(res.status, body.description ?? res.statusText, body.parameters?.retry_after);
      }
      return body.result as T;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async sendMessage(chatId, text, opts = {}) {
      const payload: Record<string, unknown> = {
        chat_id: String(chatId),
        text: text.length > 4096 ? `${text.slice(0, 4090)}…` : text,
        parse_mode: "HTML",
        link_preview_options: { is_disabled: opts.disablePreview ?? true },
      };
      if (opts.buttons?.length) payload.reply_markup = { inline_keyboard: opts.buttons };
      await call("sendMessage", payload);
    },
    async sendPhoto(chatId, photoUrl, caption, opts = {}) {
      const payload: Record<string, unknown> = {
        chat_id: String(chatId),
        photo: photoUrl,
        caption: caption.length > 1024 ? `${caption.slice(0, 1018)}…` : caption,
        parse_mode: "HTML",
      };
      if (opts.buttons?.length) payload.reply_markup = { inline_keyboard: opts.buttons };
      await call("sendPhoto", payload);
    },
    async getChatMemberStatus(chatId, userId) {
      const member = await call<{ status: ChatMemberStatus; is_member?: boolean }>("getChatMember", {
        chat_id: chatId,
        user_id: String(userId),
      });
      // Telegram can restrict permissions while the user remains a member.
      return member.status === "restricted" && member.is_member === true ? "member" : member.status;
    },
  };
}

export function isMemberStatus(s: ChatMemberStatus | string): boolean {
  return s === "creator" || s === "administrator" || s === "member";
}
