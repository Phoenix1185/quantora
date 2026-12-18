import { parseAudience, resolveAudience } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Returns how many members a segment selection would reach (used by the composer). */
export const GET = adminRoute("broadcasts.manage", async (_a, req) => {
  const p = new URL(req.url).searchParams;
  const segments = (p.get("segments") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const audience = parseAudience({ segments });
  if (!audience.segments.length) return json({ count: 0 });
  return json({ count: (await resolveAudience(audience)).length });
}, { limit: 30 });
