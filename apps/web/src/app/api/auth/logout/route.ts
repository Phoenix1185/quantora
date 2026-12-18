import { endUserSession, handle, json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async () => {
  await endUserSession();
  return json({ ok: true });
});
