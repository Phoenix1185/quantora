import { escapeHtml, safeHttpUrl } from "./utils";

/**
 * Converts the small markdown subset used by broadcast composers into Telegram
 * HTML. Everything is escaped first, so no raw HTML from admins can leak into
 * the message. Supported: **bold**, _italic_, `code`, ```pre```, ~~strike~~,
 * [text](url) and "- " bullets.
 */
export function markdownToTelegramHtml(input: string): string {
  const placeholders: string[] = [];
  const stash = (html: string): string => {
    const token = `\u0000Q${placeholders.length}\u0000`;
    placeholders.push(html);
    return token;
  };

  let src = String(input ?? "").slice(0, 4000);

  // fenced code blocks first
  src = src.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, (_m, _lang, code: string) => stash(`<pre>${escapeHtml(code.replace(/\n$/, ""))}</pre>`));
  // inline code
  src = src.replace(/`([^`\n]+)`/g, (_m, code: string) => stash(`<code>${escapeHtml(code)}</code>`));

  // escape everything else
  let out = escapeHtml(src);

  // links [text](url)
  out = out.replace(/\[([^\]\n]{1,120})\]\(([^)\s]{1,512})\)/g, (m, text: string, url: string) => {
    const raw = url.replace(/&amp;/g, "&");
    if (!safeHttpUrl(raw) && !/^tg:\/\/resolve\?domain=[a-zA-Z0-9_]{4,32}$/.test(raw)) return text;
    return `<a href="${url.replace(/"/g, "&quot;")}">${text}</a>`;
  });

  out = out
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/~~([^~\n]+)~~/g, "<s>$1</s>")
    .replace(/(^|[\s(>])_([^_\n]+)_(?=[\s.,!?)]|$)/g, "$1<i>$2</i>")
    .replace(/^[-*]\s+/gm, "• ");

  // restore stashed code, in order
  out = out.replace(/\u0000Q(\d+)\u0000/g, (_m, idx: string) => placeholders[Number(idx)] ?? "");
  return out.trim();
}

/** Strip markdown for plain-text previews (notifications, test sends). */
export function markdownToPlain(input: string): string {
  return String(input ?? "")
    .replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/~~([^~\n]+)~~/g, "$1")
    .replace(/(^|[\s(>])_([^_\n]+)_(?=[\s.,!?)]|$)/g, "$1$2")
    .replace(/^[-*]\s+/gm, "• ")
    .trim();
}
