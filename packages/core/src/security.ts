import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "./db";
import { badRequest, unauthorized } from "./errors";
import { getJwtSecret } from "./env";
import { hashPassword, passwordProblem, verifyPassword } from "./auth";
import { writeAudit } from "./audit";

const STEP = 30;
const key = () => createHash("sha256").update(getJwtSecret()).digest();
const b32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32(bytes: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { out += b32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits) out += b32[(value << (5 - bits)) & 31];
  return out;
}
function decode32(s: string): Buffer {
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of s.replace(/=+$/, "").toUpperCase()) { const n = b32.indexOf(ch); if (n < 0) throw new Error("Invalid TOTP secret"); value = (value << 5) | n; bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function encrypt(secret: string): string { const iv = randomBytes(12); const c = createCipheriv("aes-256-gcm", key(), iv); const body = Buffer.concat([c.update(secret, "utf8"), c.final()]); return `${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${body.toString("base64url")}`; }
function decrypt(value: string): string { const [iv, tag, body] = value.split("."); const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url")); d.setAuthTag(Buffer.from(tag, "base64url")); return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8"); }
function totp(secret: string, counter: number): string { const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter)); const mac = createHmac("sha1", decode32(secret)).update(msg).digest(); const o = mac[mac.length - 1] & 15; return String((mac.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0"); }
function validCode(secret: string, code: string): boolean { if (!/^\d{6}$/.test(code)) return false; const now = Math.floor(Date.now() / 1000 / STEP); return [-1, 0, 1].some((n) => { const a = Buffer.from(totp(secret, now + n)); const b = Buffer.from(code); return a.length === b.length && timingSafeEqual(a, b); }); }
function recoveryHash(code: string): string { return createHash("sha256").update(code).digest("hex"); }

export async function beginTotp(adminId: string, email: string) { const secret = base32(randomBytes(20)); const codes = Array.from({ length: 8 }, () => base32(randomBytes(8)).slice(0, 10)); await prisma.adminUser.update({ where: { id: adminId }, data: { totpSecretEncrypted: encrypt(secret), totpEnabled: false, recoveryCodesHash: codes.map(recoveryHash) } }); return { secret, otpauth: `otpauth://totp/QUANTORA:${encodeURIComponent(email)}?secret=${secret}&issuer=QUANTORA`, recoveryCodes: codes }; }
export async function enableTotp(adminId: string, code: string) { const a = await prisma.adminUser.findUniqueOrThrow({ where: { id: adminId }, select: { totpSecretEncrypted: true } }); if (!a.totpSecretEncrypted || !validCode(decrypt(a.totpSecretEncrypted), code)) throw unauthorized("The authenticator code is invalid.", "invalid_2fa"); await prisma.adminUser.update({ where: { id: adminId }, data: { totpEnabled: true } }); await writeAudit(prisma, { actorType: "ADMIN", actorAdminId: adminId, actorId: adminId, action: "security.totp.enabled", entityType: "AdminUser", entityId: adminId }); }
export async function verifySecondFactor(adminId: string, code: string): Promise<boolean> { const a = await prisma.adminUser.findUniqueOrThrow({ where: { id: adminId }, select: { totpEnabled: true, totpSecretEncrypted: true, recoveryCodesHash: true } }); if (!a.totpEnabled || !a.totpSecretEncrypted) return false; if (validCode(decrypt(a.totpSecretEncrypted), code)) return true; const hashes = Array.isArray(a.recoveryCodesHash) ? a.recoveryCodesHash.map(String) : []; const h = recoveryHash(code); if (!hashes.includes(h)) return false; await prisma.adminUser.update({ where: { id: adminId }, data: { recoveryCodesHash: hashes.filter((x) => x !== h) } }); return true; }
export async function changeAdminPassword(adminId: string, current: string, next: string, code: string) { const p = passwordProblem(next); if (p) throw badRequest(p); const a = await prisma.adminUser.findUniqueOrThrow({ where: { id: adminId } }); if (!(await verifyPassword(current, a.passwordHash))) throw unauthorized("Current password is incorrect."); if (!(await verifySecondFactor(adminId, code))) throw unauthorized("Verify 2FA or use a recovery code before changing your password.", "second_factor_required"); await prisma.$transaction([prisma.adminUser.update({ where: { id: adminId }, data: { passwordHash: await hashPassword(next), passwordChangedAt: new Date() } }), prisma.adminSession.updateMany({ where: { adminId, revokedAt: null }, data: { revokedAt: new Date() } })]); await writeAudit(prisma, { actorType: "ADMIN", actorAdminId: adminId, actorId: adminId, action: "security.password.changed", entityType: "AdminUser", entityId: adminId }); }
