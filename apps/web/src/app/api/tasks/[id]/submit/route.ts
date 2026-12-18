import { submitTask } from "@quantora/core";
import { json, userRoute } from "@/lib/http";
import { saveProof } from "@/lib/upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Accepts multipart/form-data: accountIdentifier?, note?, proof? (image file). */
export const POST = userRoute<Ctx>(
  async (userId, req, ctx) => {
    const { id } = await ctx.params;
    const type = req.headers.get("content-type") ?? "";
    let accountIdentifier: string | null = null;
    let note: string | null = null;
    let proof = null as Awaited<ReturnType<typeof saveProof>> | null;
    if (type.includes("multipart/form-data")) {
      const form = await req.formData();
      const idField = form.get("accountIdentifier");
      const noteField = form.get("note");
      if (typeof idField === "string") accountIdentifier = idField;
      if (typeof noteField === "string") note = noteField;
      const file = form.get("proof");
      if (file instanceof File && file.size > 0) proof = await saveProof(file);
    }
    const result = await submitTask(userId, id, { accountIdentifier, note, proof });
    return json(result);
  },
  { limit: 20, windowMs: 60_000 }
);
