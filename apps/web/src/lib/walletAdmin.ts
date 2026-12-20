export async function walletAdmin<T>(path: string, actor: { id: string }, init: RequestInit = {}): Promise<T> {
  const base = process.env.WALLET_INTERNAL_URL ?? process.env.QUANTORA_WALLET_URL;
  const secret = process.env.WALLET_ADMIN_SECRET ?? process.env.ADMIN_CONFIG_SECRET;
  if (!base || !secret) throw new Error("Wallet admin integration is not configured");
  const response = await fetch(`${base.replace(/\/$/, "")}${path}`, {
    ...init,
    cache: "no-store",
    headers: { "content-type": "application/json", "x-admin-config-secret": secret, "x-admin-actor": actor.id, ...(init.headers ?? {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body?.error === "string" ? body.error : "Wallet service request failed");
  return body as T;
}
