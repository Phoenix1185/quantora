import { badRequest, createUsdtWithdrawal, getUsdtBalance, listUsdtWithdrawals } from "@quantora/core";
import { json, readJson, userRoute } from "@/lib/http";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
export const GET = userRoute(async (userId) => json({ balance: await getUsdtBalance(userId), items: await listUsdtWithdrawals({ userId }) }), { limit: 60 });
export const POST = userRoute(async (userId, req) => { const b = (await readJson(req)) as Record<string, unknown>; if (typeof b.amount !== "string" && typeof b.amount !== "number" || typeof b.destination !== "string" || typeof b.network !== "string" || typeof b.idempotencyKey !== "string") throw badRequest("amount, destination, network and idempotencyKey are required."); return json(await createUsdtWithdrawal({ userId, amount: b.amount as string | number, destination: b.destination, network: b.network, idempotencyKey: b.idempotencyKey }), { status: 201 }); }, { limit: 10, windowMs: 60_000 });
