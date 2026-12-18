import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { badRequest, sha256Hex, type ProofFile } from "@quantora/core";

const ALLOWED: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

export const MAX_PROOF_BYTES = 5 * 1024 * 1024;

export function uploadDir(): string {
  return path.resolve(process.env.UPLOAD_DIR || "./var/uploads");
}

/** Detect the real image type from magic bytes; never trust the browser's MIME. */
function sniff(buf: Buffer): string | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (buf.length >= 6 && buf.subarray(0, 4).toString("ascii") === "GIF8") return "image/gif";
  return null;
}

export async function saveProof(file: File): Promise<ProofFile> {
  if (file.size <= 0) throw badRequest("The proof image is empty.", "invalid_proof_size");
  if (file.size > MAX_PROOF_BYTES) throw badRequest("Proof must be smaller than 5 MB.", "invalid_proof_size");
  const buf = Buffer.from(await file.arrayBuffer());
  const mime = sniff(buf);
  if (!mime || !ALLOWED[mime]) throw badRequest("Proof must be a PNG, JPEG, WEBP or GIF image.", "invalid_proof_type");
  const hash = sha256Hex(buf);
  const ext = ALLOWED[mime];
  const dir = path.join(uploadDir(), "proofs");
  await mkdir(dir, { recursive: true });
  const name = `${hash}.${ext}`;
  await writeFile(path.join(dir, name), buf, { flag: "wx" }).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== "EEXIST") throw err;
  });
  return { path: `proofs/${name}`, mime, size: buf.length, hash };
}

/** Resolve a stored proof path safely (no traversal, must stay inside uploads). */
export function resolveProofPath(stored: string): string {
  const root = uploadDir();
  const full = path.resolve(root, stored);
  if (!full.startsWith(root + path.sep)) throw badRequest("Invalid proof path.");
  return full;
}
