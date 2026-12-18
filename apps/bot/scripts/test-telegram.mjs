#!/usr/bin/env node
/**
 * Minimal test Telegram Bot API server for local development and CI.
 *
 *   TEST_PORT=8099 TEST_UPDATES_FILE=/tmp/updates.json TEST_LOG=/tmp/tg-out.jsonl \
 *   node apps/bot/scripts/test-telegram.mjs
 *
 * Then run the bot with TELEGRAM_API_ROOT=http://127.0.0.1:8099.
 * Every outbound call is appended to TEST_LOG as one JSON line.
 * `getUpdates` serves the updates in TEST_UPDATES_FILE (an array of Update objects)
 * once each, in order, respecting the `offset` parameter.
 */
import http from "node:http";
import { readFileSync, appendFileSync, writeFileSync } from "node:fs";

const PORT = Number(process.env.TEST_PORT ?? 8099);
const UPDATES_FILE = process.env.TEST_UPDATES_FILE ?? "/tmp/test-updates.json";
const LOG = process.env.TEST_LOG ?? "/tmp/test-telegram.jsonl";
writeFileSync(LOG, "");

let served = 0;
const me = { id: 7000001, is_bot: true, first_name: "QUANTORA", username: "aiquantora_bot", can_join_groups: true, can_read_all_group_messages: false, supports_inline_queries: false };

function json(res, code, body) {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => resolve(b));
  });
}

const server = http.createServer(async (req, res) => {
  const m = req.url.match(/^\/bot([^/]+)\/(\w+)/);
  if (!m) return json(res, 404, { ok: false, description: "Not Found" });
  const [, token, method] = m;
  const raw = await readBody(req);
  let body = {};
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    body = { raw };
  }
  const record = { method, at: new Date().toISOString(), body };
  appendFileSync(LOG, JSON.stringify(record) + "\n");

  if (method === "getMe") return json(res, 200, { ok: true, result: me });
  if (method === "getUpdates") {
    const offset = Number(body.offset ?? 0);
    let updates = [];
    try {
      updates = JSON.parse(readFileSync(UPDATES_FILE, "utf8"));
    } catch {
      updates = [];
    }
    const pending = updates.filter((u) => u.update_id >= offset);
    if (!pending.length) {
      await new Promise((r) => setTimeout(r, 1000));
      return json(res, 200, { ok: true, result: [] });
    }
    const next = pending[0];
    served++;
    return json(res, 200, { ok: true, result: [next] });
  }
  if (method === "getChatMember") {
    return json(res, 200, { ok: true, result: { status: "member", user: { id: 1, is_bot: false, first_name: "x" } } });
  }
  if (method === "sendMessage" || method === "sendPhoto" || method === "copyMessage") {
    return json(res, 200, { ok: true, result: { message_id: served + 1000, date: Math.floor(Date.now() / 1000), chat: { id: body.chat_id, type: "private" }, text: body.text ?? body.caption } });
  }
  return json(res, 200, { ok: true, result: true });
});

server.listen(PORT, () => console.log(`test telegram api on http://127.0.0.1:${PORT} (log: ${LOG})`));
