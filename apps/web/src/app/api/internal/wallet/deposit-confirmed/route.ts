import crypto from "node:crypto";
import { recordConfirmedUsdtDeposit, requireRealMoneyEnabled, requireUser } from "@quantora/core";
import { handle, json } from "@/lib/http";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  eventId: z.string().min(8),
  addressReference: z.string().min(1),
  userReference: z.string().min(1),
  asset: z.literal("USDT"),
  network: z.literal("BEP20"),
  amountAtomic: z.string().regex(/^\d+$/),
  transactionHash: z.string().min(8),
  confirmations: z.number().int().nonnegative(),
  observedAt: z.string().datetime(),
});

function atomicToUsdt(value: string): string {
  const digits = value.replace(/^0+/, "") || "0";
  const padded = digits.padStart(19, "0");
  const whole = padded.slice(0, -18).replace(/^0+/, "") || "0";
  const fraction = padded.slice(-18).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

function validSignature(secret: string, timestamp: string, requestId: string, body: string, signature: string): boolean {
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > Number(process.env.REQUEST_MAX_SKEW_SECONDS ?? 300)) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.${requestId}.${body}`).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(signature, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const POST = handle(async (req) => {
  const body = await req.text();
  const secret = process.env.WALLET_WEBHOOK_SECRET ?? process.env.INTERNAL_SHARED_SECRET ?? "";
  const timestamp = req.headers.get("x-request-timestamp") ?? "";
  const requestId = req.headers.get("x-request-id") ?? "";
  const signature = req.headers.get("x-request-signature") ?? "";
  if (!secret || !timestamp || !requestId || !validSignature(secret, timestamp, requestId, body, signature)) {
    return new Response(JSON.stringify({ error: "Invalid or stale wallet signature" }), { status: 401, headers: { "content-type": "application/json" } });
  }
  requireRealMoneyEnabled();
  const input = schema.parse(JSON.parse(body));
  const user = await requireUser(input.userReference);
  const result = await recordConfirmedUsdtDeposit({ userId: user.id, network: input.network, txHash: input.transactionHash, amount: atomicToUsdt(input.amountAtomic), confirmations: input.confirmations, confirmedAt: new Date(input.observedAt) });
  return json({ accepted: true, eventId: input.eventId, duplicate: !result.created, depositId: result.deposit.id });
});
