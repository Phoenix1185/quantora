import type { Db } from "./db";
import { BRAND } from "./generated/brand";
import { escapeHtml, formatPoints } from "./utils";

export type OutboxKindName =
  | "WELCOME"
  | "FARM"
  | "TASK_APPROVED"
  | "TASK_REJECTED"
  | "TASK_SUBMITTED"
  | "GIFT"
  | "REFERRAL"
  | "SECURITY"
  | "SUPPORT_REPLY"
  | "SYSTEM";

export interface OutboxPayload {
  title?: string;
  body?: string;
  points?: string | number | bigint;
  taskTitle?: string;
  reason?: string;
  referrerName?: string;
  referredName?: string;
  from?: string;
  balance?: string | number | bigint;
  level?: number;
  tab?: string;
}

export interface EnqueueArgs {
  userId: string;
  kind: OutboxKindName;
  payload: OutboxPayload;
  dedupeKey?: string;
  availableAt?: Date;
}

export async function enqueueNotification(db: Db, args: EnqueueArgs): Promise<void> {
  await db.outboxMessage.createMany({
    data: [
      {
        userId: args.userId,
        kind: args.kind,
        payload: args.payload as unknown as object,
        dedupeKey: args.dedupeKey ?? null,
        availableAt: args.availableAt ?? new Date(),
      },
    ],
    skipDuplicates: true,
  });
}

export function botHandle(): string {
  return process.env.BOT_USERNAME?.replace(/^@/, "") || BRAND.handle;
}

export function botUrl(startParam?: string): string {
  return `https://t.me/${botHandle()}${startParam ? `?start=${encodeURIComponent(startParam)}` : ""}`;
}

export interface RenderedMessage {
  text: string;
  buttonText: string;
  buttonUrl: string;
}

const TAB_PATH: Record<string, string> = {
  farm: "farm",
  tasks: "tasks",
  friends: "friends",
  gifts: "gifts",
  account: "account",
  trade: "trade",
};

function appLink(appUrl: string, tab?: string): string {
  const base = appUrl.replace(/\/+$/, "");
  return tab && TAB_PATH[tab] ? `${base}/?tab=${TAB_PATH[tab]}` : base;
}

const DISCLAIMER = "QUANT is the account reward balance for farm claims, verified tasks, gifts and referrals.";

/** Renders a notification into Telegram HTML plus an Open App button. */
export function renderNotification(kind: OutboxKindName, payload: OutboxPayload, appUrl: string): RenderedMessage {
  // Notification payloads persist ledger values as decimal strings because
  // JSON columns cannot safely store bigint. Those strings are raw
  // milli-QUANT units, not major-unit configuration values.
  const rawPoints = (value: string | number | bigint): bigint => typeof value === "bigint" ? value : BigInt(String(value));
  const pts = payload.points !== undefined ? formatPoints(rawPoints(payload.points)) : null;
  const balance = payload.balance !== undefined ? formatPoints(rawPoints(payload.balance)) : null;
  const title = payload.title ? escapeHtml(payload.title) : "";
  const body = payload.body ? escapeHtml(payload.body) : "";
  const name = BRAND.name;
  let text = "";
  let tab = "account";
  let buttonText = "Open QUANTORA";

  switch (kind) {
    case "WELCOME":
      text = `<b>Welcome to ${name}</b>\n\nYour account is ready. ${pts ? "A welcome reward was added to your account. It cannot be withdrawn." : "Your account is ready to use."}\n\nStart earning rewards, complete tasks and invite friends.\n\n<i>${DISCLAIMER}</i>`;
      tab = "gifts";
      break;
    case "FARM":
      text = `<b>Farm claim confirmed</b>\n\nYou claimed <b>+${pts ?? "0"}</b> QUANT.${balance !== null ? `\nBalance: <b>${balance}</b> QUANT` : ""}\n\nKeep it growing.`;
      tab = "farm";
      buttonText = "Open Farm";
      break;
    case "TASK_APPROVED":
      text = `<b>Task approved</b>\n\n${payload.taskTitle ? `"${escapeHtml(payload.taskTitle)}"\n` : ""}${pts ? `You earned <b>+${pts}</b> QUANT.` : "Your reward was credited."}\n\n<i>${DISCLAIMER}</i>`;
      tab = "tasks";
      buttonText = "Open Tasks";
      break;
    case "TASK_REJECTED":
      text = `<b>Submission reviewed</b>\n\n${payload.taskTitle ? `"${escapeHtml(payload.taskTitle)}"\n` : ""}${payload.reason ? `Reason: ${escapeHtml(payload.reason)}\n` : ""}\nYou can review the details and try again in Tasks.`;
      tab = "tasks";
      buttonText = "Open Tasks";
      break;
    case "TASK_SUBMITTED":
      text = `<b>Submission received</b>\n\n${payload.taskTitle ? `"${escapeHtml(payload.taskTitle)}"\n` : ""}We'll review it shortly. You'll get a message when it's decided.`;
      tab = "tasks";
      break;
    case "GIFT":
      text = `<b>${title || "Gift claimed"}</b>\n\n${pts ? `You received <b>+${pts}</b> QUANT.` : ""}\n\n<i>${DISCLAIMER}</i>`;
      tab = "gifts";
      buttonText = "Open Gifts";
      break;
    case "REFERRAL":
      text = `<b>Referral activity</b>\n\n${payload.referredName ? `${escapeHtml(payload.referredName)} completed a qualifying action.` : "Someone in your circle completed a qualifying action."}${pts ? `\nYou earned <b>+${pts}</b> QUANT.` : ""}\n\n<i>${DISCLAIMER}</i>`;
      tab = "friends";
      buttonText = "Open Friends";
      break;
    case "SECURITY":
      text = `<b>Account update</b>\n\n${body || "There was an update to your account."}`;
      tab = "account";
      break;
    case "SUPPORT_REPLY":
      text = `<b>Support</b>\n\n${body || "You have a new reply from support."}`;
      tab = "account";
      buttonText = "Open support";
      break;
    case "SYSTEM":
    default:
      text = `<b>${title || name}</b>\n\n${body || ""}`;
      tab = payload.tab && TAB_PATH[payload.tab] ? payload.tab : "account";
      break;
  }
  return { text: text.trim(), buttonText, buttonUrl: appLink(appUrl, tab) };
}
