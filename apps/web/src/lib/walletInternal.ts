import crypto from "node:crypto";

export async function walletInternal<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const base = process.env.WALLET_INTERNAL_URL ?? process.env.QUANTORA_WALLET_URL;
  const secret = process.env.WALLET_INTERNAL_SECRET ?? process.env.INTERNAL_SHARED_SECRET;
  if (!base || !secret) throw new Error("Wallet internal integration is not configured");
  const serialized = JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const requestId = crypto.randomUUID();
  const signature = crypto.createHmac("sha256", secret).update(`${timestamp}.${requestId}.${serialized}`).digest("hex");
  const response = await fetch(`${base.replace(/\/$/, "")}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-request-timestamp": timestamp,
      "x-request-id": requestId,
      "x-request-signature": signature,
    },
    body: serialized,
    cache: "no-store",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof result?.error === "string" ? result.error : "Wallet service request failed");
  return result as T;
}
