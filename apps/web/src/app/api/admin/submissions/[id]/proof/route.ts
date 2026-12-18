import { readFile } from "node:fs/promises";
import { proofForSubmission } from "@quantora/core";
import { adminRoute } from "@/lib/adminGuard";
import { fail } from "@/lib/http";
import { resolveProofPath } from "@/lib/upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Streams a task proof image to staff only. Never public. */
export const GET = adminRoute<{ params: Promise<{ id: string }> }>("tasks.review", async (_a, _req, ctx) => {
  const { id } = await ctx.params;
  try {
    const sub = await proofForSubmission(id);
    const buf = await readFile(resolveProofPath(sub.proofPath!));
    return new Response(new Uint8Array(buf), {
      headers: {
        "content-type": sub.proofMime ?? "application/octet-stream",
        "content-length": String(buf.length),
        "cache-control": "no-store, private",
        "content-disposition": `inline; filename="proof-${id.slice(0, 8)}"`,
      },
    });
  } catch (err) {
    return fail(err);
  }
}, { limit: 120 });
