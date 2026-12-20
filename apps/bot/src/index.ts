/**
 * QUANTORA Telegram bot.
 *
 * One process runs both:
 *  - the bot itself (long polling by default, or webhook mode when WEBHOOK_URL is set), and
 *  - a small worker that delivers the notification outbox, processes broadcasts,
 *    expires overdue submissions and alerts staff about new support tickets.
 *
 * The bot never asks users for private keys or seed phrases.
 */
import http from "node:http";
import path from "node:path";
import { existsSync } from "node:fs";
import { Bot, InputFile, webhookCallback, type Context } from "grammy";
import {
  BRAND,
  Prisma,
  adminTelegramIds,
  claimNextBroadcast,
  createTelegramApi,
  disconnectDb,
  expireOverdueSubmissions,
  formatPoints,
  getAppUrl,
  getBotToken,
  getOrCreateUser,
  getProfile,
  loadEnvFile,
  logger,
  normalizeReferralCode,
  prisma,
  processBroadcast,
  renderNotification,
  sendUserSupportMessage,
  takeTicketsToAlert,
  TelegramApiError,
  type OutboxKindName,
  type OutboxPayload,
  type InlineButton,
  type TelegramApi,
} from "@quantora/core";

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------
function loadEnv(): void {
  if (process.env.DATABASE_URL) return;
  const cwd = process.cwd();
  const candidates = [path.resolve(cwd, ".env"), path.resolve(cwd, "../../.env"), path.resolve(cwd, "../.env"), "/app/.env"];
  for (const f of candidates) {
    if (!existsSync(f)) continue;
    loadEnvFile(f);
    if (process.env.DATABASE_URL) return;
  }
}
loadEnv();

const log = logger;
const APP_URL = getAppUrl();
const API_ROOT = (process.env.TELEGRAM_API_ROOT ?? "https://api.telegram.org").replace(/\/+$/, "");
const TOKEN = getBotToken();
const DISCLAIMER = "QUANTORA tracks farm claims, verified task rewards and account activity.";

if (!TOKEN) {
  console.error(
    "[bot] BOT_TOKEN is not set. Add the token from @BotFather to .env (BOT_TOKEN=...) and restart. The web app works without the bot, but notifications, broadcasts and bot commands need it."
  );
  await disconnectDb();
  process.exit(1);
}

const bot = new Bot(TOKEN, {
  client: { apiRoot: API_ROOT },
  botInfo: undefined,
});
const api: TelegramApi = createTelegramApi(TOKEN, fetch, API_ROOT);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Telegram only accepts web_app buttons for https URLs (and not in groups). */
function webAppButton(text: string, url: string): InlineButton {
  return /^https:\/\//i.test(url) ? { text, web_app: { url } } : { text, url };
}

function fromCtx(ctx: Context) {
  const f = ctx.from!;
  return {
    telegramId: f.id,
    username: f.username ?? null,
    firstName: f.first_name ?? null,
    lastName: f.last_name ?? null,
    languageCode: f.language_code ?? "en",
  };
}

async function ensureUser(ctx: Context, ref?: string | null) {
  const { user } = await getOrCreateUser(fromCtx(ctx), { refCode: ref ?? null, via: "bot" });
  return user;
}

async function isAdmin(ctx: Context): Promise<boolean> {
  const ids = adminTelegramIds();
  return !!ctx.from && ids.some((id) => id === BigInt(ctx.from!.id));
}

const FAQ = [
  `<b>QUANTORA FAQ</b>`,
  ``,
  `<b>What is QUANT?</b>`,
  `QUANT is your account reward balance for farming, verified tasks, gifts and referrals.`,
  ``,
  `<b>How do I earn?</b>`,
  `• <b>Farm</b>: your agent accrues eligible balance over time. Claim from the Farm tab.`,
  `• <b>Tasks</b>: join channels, visit links or send proofs, get verified and rewarded.`,
  `• <b>Gifts</b>: daily gift and promo codes.`,
  `• <b>Friends</b>: invite people and follow qualifying activity in your account.`,
  ``,
  `<b>Need help?</b> Send /support followed by your question, or write any message to this chat.`,
].join("\n");

const HELP = [
  `<b>Commands</b>`,
  `/app — open the QUANTORA Mini App`,
  `/balance — your account balance`,
  `/invite — your referral link`,
  `/tasks — open the Tasks tab`,
  `/faq — frequently asked questions`,
  `/support &lt;message&gt; — contact the support team`,
  ``,
  `You can also just type a message to reach support.`,
].join("\n");

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------
bot.command("start", async (ctx) => {
  const payload = (ctx.match ?? "").trim();
  const ref = normalizeReferralCode(payload);
  const user = await ensureUser(ctx, ref);
  const name = user.firstName ?? "there";
  const text = [
    `👋 <b>Welcome, ${esc(name)}!</b>`,
    ``,
    `<b>${BRAND.name}</b> — ${esc(BRAND.tagline)}`,
    ``,
    `Tap the button below to open the app. Your agent is ready: farm daily, complete verified tasks, collect gifts and grow your circle.`,
    ``,
    `<i>${DISCLAIMER}</i>`,
  ].join("\n");
  const kb = { inline_keyboard: [[webAppButton("Open QUANTORA", APP_URL)], [{ text: "Balance", callback_data: "balance" }, { text: "Invite", callback_data: "invite" }, { text: "Help", callback_data: "help" }]] };
  const photo = `${APP_URL}/brand/banner.png`;
  try {
    if (/^https:\/\//i.test(APP_URL)) {
      await ctx.replyWithPhoto(photo, { caption: text, parse_mode: "HTML", reply_markup: kb });
    } else {
      await ctx.reply(text, { parse_mode: "HTML", reply_markup: kb, link_preview_options: { is_disabled: true } });
    }
  } catch {
    await ctx.reply(text, { parse_mode: "HTML", reply_markup: kb, link_preview_options: { is_disabled: true } });
  }
});

bot.command("app", async (ctx) => {
  await ensureUser(ctx);
  await ctx.reply("Open the QUANTORA Mini App:", { reply_markup: { inline_keyboard: [[webAppButton("Open QUANTORA", APP_URL)]] } });
});

bot.command("tasks", async (ctx) => {
  await ensureUser(ctx);
  await ctx.reply("Complete tasks and earn QUANT rewards:", { reply_markup: { inline_keyboard: [[webAppButton("Open Tasks", `${APP_URL}/?tab=tasks`)]] } });
});

async function balanceText(ctx: Context): Promise<string> {
  const user = await ensureUser(ctx);
  const p = await getProfile(user.id);
  return [
    `<b>Your QUANT balance</b>`,
    ``,
    `Main QUANT: <b>${formatPoints(p.balances.main)}</b>`,
    p.balances.frozen > 0n ? `Under review: <b>${formatPoints(p.balances.frozen)}</b>` : null,
    `Lifetime earned: ${formatPoints(p.lifetimeEarned)}`,
    ``,
    `<i>${DISCLAIMER}</i>`,
  ]
    .filter(Boolean)
    .join("\n");
}
async function inviteText(ctx: Context): Promise<string> {
  const user = await ensureUser(ctx);
  const p = await getProfile(user.id);
  return [
    `<b>Invite friends</b>`,
    ``,
    `Your code: <code>${p.referralCode}</code>`,
    `Your referral link: ${p.referralLink}`,
    ``,
    `You earn a bonus when a friend qualifies through an eligible farm claim or approved task. Bonuses are capped daily.`,
    ``,
    `<i>${DISCLAIMER}</i>`,
  ].join("\n");
}

bot.command("balance", async (ctx) => {
  await ctx.reply(await balanceText(ctx), { parse_mode: "HTML", link_preview_options: { is_disabled: true } });
});
bot.command("invite", async (ctx) => {
  await ctx.reply(await inviteText(ctx), { parse_mode: "HTML", reply_markup: { inline_keyboard: [[webAppButton("Open Friends", `${APP_URL}/?tab=friends`)]] } });
});
bot.command("faq", async (ctx) => {
  await ensureUser(ctx);
  await ctx.reply("Open QUANTORA FAQ and help:", { reply_markup: { inline_keyboard: [[webAppButton("Open FAQ", `${APP_URL}/?tab=account&info=legal`)]] } });
});
bot.command("help", async (ctx) => {
  await ensureUser(ctx);
  await ctx.reply(HELP, { parse_mode: "HTML" });
});

bot.on("callback_query:data", async (ctx) => {
  const data = ctx.callbackQuery.data;
  try {
    if (data === "balance") await ctx.answerCallbackQuery({ text: "Your balance is in the next message." });
    else await ctx.answerCallbackQuery();
    if (data === "balance") await ctx.reply(await balanceText(ctx), { parse_mode: "HTML", link_preview_options: { is_disabled: true } });
    else if (data === "invite") await ctx.reply(await inviteText(ctx), { parse_mode: "HTML", link_preview_options: { is_disabled: true } });
    else if (data === "help") await ctx.reply(HELP, { parse_mode: "HTML" });
  } catch (err) {
    log.error("callback_query failed", { err, data });
    await ctx.answerCallbackQuery({ text: "Something went wrong. Try again." }).catch(() => {});
  }
});

bot.command("support", async (ctx) => {
  const user = await ensureUser(ctx);
  const body = (ctx.match ?? "").trim();
  if (body.length < 3) {
    await ctx.reply("Send your message like this:\n<code>/support I cannot claim my points</code>\nOr just type your question as a normal message.", { parse_mode: "HTML" });
    return;
  }
  await sendUserSupportMessage(user.id, body.slice(0, 2000));
  await ctx.reply("✅ Your message has reached the support team. Replies arrive here and in the app.");
});

// Admin-only /stats
bot.command("stats", async (ctx) => {
  if (!(await isAdmin(ctx))) {
    await ctx.reply("This command is for staff only.");
    return;
  }
  const s = await (await import("@quantora/core")).admin.dashboardStats();
  await ctx.reply(
    [
      `<b>QUANTORA stats</b>`,
      ``,
      `Members: <b>${s.users.total}</b> (active 7d: ${s.users.active7d}, new 7d: ${s.users.new7d}, qualified: ${s.users.qualified})`,
      `Outstanding rewards: <b>${formatPoints(s.points.outstanding)}</b>`,
      `Claims today: ${s.claimsToday.count} (${formatPoints(s.claimsToday.total)} pts)`,
      `Pending reviews: ${s.tasks.pendingSubmissions} · open tickets: ${s.support.openTickets}`,
      `Outbox: ${s.outbox.pending} pending, ${s.outbox.failed} failed, ${s.outbox.dead} dead`,
    ].join("\n"),
    { parse_mode: "HTML", reply_markup: { inline_keyboard: [[webAppButton("Open control centre", `${APP_URL}/admin`)]] } }
  );
});

// Free text → support ticket
bot.on("message:text", async (ctx) => {
  const text = ctx.message.text.trim();
  if (text.startsWith("/")) return; // unknown command
  const user = await ensureUser(ctx);
  if (text.length < 3) {
    await ctx.reply("Please write a little more so the team can help.", { reply_markup: { inline_keyboard: [[webAppButton("Open QUANTORA", APP_URL)]] } });
    return;
  }
  await sendUserSupportMessage(user.id, text.slice(0, 2000));
  await ctx.reply("✅ Thanks! Your message was delivered to support. We reply here and in the app.", { reply_markup: { inline_keyboard: [[webAppButton("Open QUANTORA", APP_URL)]] } });
});

bot.catch((err) => {
  const e = err.error;
  if (e instanceof TelegramApiError && e.blocked) {
    log.info("bot update: user blocked the bot", { status: e.status });
    return;
  }
  log.error("bot update failed", { err: e });
});

// ---------------------------------------------------------------------------
// Worker: outbox delivery, broadcasts, housekeeping
// ---------------------------------------------------------------------------
interface OutboxRow {
  id: string;
  userId: string;
  kind: OutboxKindName;
  payload: OutboxPayload;
  attempts: number;
}

async function deliverOutbox(): Promise<void> {
  const rows = await prisma.$queryRaw<OutboxRow[]>(
    Prisma.sql`UPDATE "OutboxMessage" SET attempts = attempts + 1
      WHERE id IN (
        SELECT id FROM "OutboxMessage"
        WHERE status IN ('PENDING', 'FAILED') AND "availableAt" <= now() AND attempts < 5
        ORDER BY "createdAt" LIMIT 20
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, "userId", kind::text AS kind, payload, attempts`
  );
  if (!rows.length) return;
  const users = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, telegramId: true } });
  const tg = new Map(users.map((u) => [u.id, u.telegramId]));
  for (const row of rows) {
    const chatId = tg.get(row.userId);
    if (!chatId) {
      await prisma.outboxMessage.update({ where: { id: row.id }, data: { status: "DEAD", lastError: "user not found" } });
      continue;
    }
    try {
      const r = renderNotification(row.kind, row.payload, APP_URL);
      await api.sendMessage(chatId, r.text, { buttons: [[webAppButton(r.buttonText, r.buttonUrl)]], disablePreview: true });
      await prisma.outboxMessage.update({ where: { id: row.id }, data: { status: "SENT", sentAt: new Date(), lastError: null } });
    } catch (err) {
      const blocked = err instanceof TelegramApiError && err.blocked;
      const attempts = row.attempts;
      if (blocked || attempts >= 5) {
        await prisma.outboxMessage.update({ where: { id: row.id }, data: { status: blocked ? "DEAD" : "DEAD", lastError: err instanceof Error ? err.message.slice(0, 200) : "send failed" } });
      } else {
        const backoffSec = Math.min(600, 30 * 2 ** (attempts - 1));
        await prisma.outboxMessage.update({ where: { id: row.id }, data: { status: "FAILED", availableAt: new Date(Date.now() + backoffSec * 1000), lastError: err instanceof Error ? err.message.slice(0, 200) : "send failed" } });
      }
      if (err instanceof TelegramApiError && err.retryAfterSec) await sleep(Math.min(30_000, err.retryAfterSec * 1000));
    }
  }
}

async function runBroadcasts(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    const next = await claimNextBroadcast();
    if (!next) return;
    await processBroadcast(next.id, api, { batchSize: 20, onLog: (m) => log.info("broadcast", { m }) });
  }
}

async function alertStaff(): Promise<void> {
  const admins = adminTelegramIds();
  if (!admins.length) return;
  const tickets = await takeTicketsToAlert(3);
  for (const t of tickets) {
    const text = `<b>New support ticket</b>\n\n${esc(t.subject)}\nFrom: ${t.username ? "@" + esc(t.username) : "member"}\n\nReply in the control centre.`;
    for (const id of admins) {
      await api.sendMessage(id, text, { buttons: [[webAppButton("Open ticket", `${APP_URL}/admin/support?id=${encodeURIComponent(t.id)}`)]], disablePreview: true }).catch((e) => log.warn("staff alert failed", { err: e }));
    }
  }
}

let busy = false;
let ticking = false;
async function tick(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await deliverOutbox();
    await runBroadcasts();
  } catch (err) {
    log.error("worker tick failed", { err });
  } finally {
    busy = false;
  }
}
async function housekeeping(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    const n = await expireOverdueSubmissions();
    if (n) log.info("expired overdue submissions", { n });
    await alertStaff();
    // prune delivered outbox rows older than 30 days
    await prisma.outboxMessage.deleteMany({ where: { status: "SENT", sentAt: { lt: new Date(Date.now() - 30 * 86400_000) } } });
  } catch (err) {
    log.error("housekeeping failed", { err });
  } finally {
    ticking = false;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
const WORKER_MS = Number.parseInt(process.env.WORKER_INTERVAL_MS ?? "", 10) || 2000;
const HOUSEKEEPING_MS = 60_000;
let stopping = false;
let webhookServer: http.Server | null = null;

async function setProfile(): Promise<void> {
  try {
    const avatarCandidates = [
      path.resolve(process.cwd(), "packages/brand/assets/png/bot-avatar-512.png"),
      path.resolve(process.cwd(), "../../packages/brand/assets/png/bot-avatar-512.png"),
    ];
    const avatar = avatarCandidates.find((file) => existsSync(file));
    if (avatar) await bot.api.setMyProfilePhoto({ type: "static", photo: new InputFile(avatar) });
    await bot.api.setMyDescription(`${BRAND.name}: activate your personal AI agent, farm daily, complete verified tasks and manage your account from Telegram.`.slice(0, 512));
    await bot.api.setMyShortDescription(`${BRAND.name}: activate your personal AI agent and earn daily.`.slice(0, 120));
    await bot.api.setMyCommands([
      { command: "start", description: "Open QUANTORA" },
      { command: "app", description: "Open the Mini App" },
      { command: "balance", description: "My account balance" },
      { command: "invite", description: "My referral link" },
      { command: "tasks", description: "Open tasks" },
      { command: "faq", description: "Help and FAQ" },
      { command: "support", description: "Contact support" },
    ]);
  } catch (err) {
    log.warn("could not set bot profile (non-fatal)", { err });
  }
}

async function main(): Promise<void> {
  await prisma.$queryRaw(Prisma.sql`SELECT 1`);
  log.info("bot starting", { apiRoot: API_ROOT, appUrl: APP_URL });
  await setProfile();

  const worker = setInterval(() => void tick(), WORKER_MS);
  const house = setInterval(() => void housekeeping(), HOUSEKEEPING_MS);
  void housekeeping();

  const webhookUrl = process.env.WEBHOOK_URL?.trim();
  const secret = process.env.WEBHOOK_SECRET?.trim();
  if (webhookUrl) {
    if (!/^https:\/\//i.test(webhookUrl)) throw new Error("WEBHOOK_URL must be an https:// URL");
    if (!secret || secret.length < 16) throw new Error("WEBHOOK_SECRET must be set (16+ chars) in webhook mode");
    await bot.init();
    webhookServer = http.createServer(
      webhookCallback(bot, "http", { secretToken: secret, timeoutMilliseconds: 15_000 })
    );
    const port = Number.parseInt(process.env.BOT_PORT ?? "8081", 10);
    await new Promise<void>((resolve) => webhookServer!.listen(port, () => resolve()));
    await bot.api.setWebhook(webhookUrl, { secret_token: secret, allowed_updates: ["message", "callback_query"], drop_pending_updates: false });
    log.info("bot running in webhook mode", { port });
  } else {
    await bot.api.deleteWebhook({ drop_pending_updates: false }).catch(() => {});
    void bot.start({
      allowed_updates: ["message", "callback_query"],
      onStart: (info) => log.info("bot running in long-polling mode", { username: info.username }),
    });
  }

  const shutdown = async (sig: string) => {
    if (stopping) return;
    stopping = true;
    log.info("shutting down", { sig });
    clearInterval(worker);
    clearInterval(house);
    try {
      if (webhookServer) await new Promise<void>((r) => webhookServer!.close(() => r()));
      else await bot.stop();
    } catch (err) {
      log.warn("bot stop failed", { err });
    }
    await disconnectDb();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch(async (err) => {
  log.error("bot crashed", { err });
  await disconnectDb().catch(() => {});
  process.exit(1);
});
