import { prisma, Prisma } from "@quantora/core";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Liveness probe for the load balancer. Never exposes counts or secrets. */
export async function GET() {
  let db = false;
  try {
    await prisma.$queryRaw(Prisma.sql`SELECT 1`);
    db = true;
  } catch {
    db = false;
  }
  return json({ status: db ? "ok" : "degraded", db, time: new Date().toISOString() }, { status: db ? 200 : 503 });
}
