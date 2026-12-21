import { randomBytes } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { prisma } from "./db";
import { badRequest, conflict, forbidden, unauthorized } from "./errors";
import { createAdminSession, type AdminRole, type SessionMeta } from "./auth";
import { verifySecondFactor } from "./security";
import { writeAudit } from "./audit";

const REGISTRATION = "registration";
const AUTHENTICATION = "authentication";
const CHALLENGE_TTL_MS = 5 * 60_000;

type PasskeyResponse = RegistrationResponseJSON | AuthenticationResponseJSON;

function config(): { origin: string; rpID: string; rpName: string } {
  const origin = process.env.WEBAUTHN_ORIGIN?.trim();
  const rpID = process.env.WEBAUTHN_RP_ID?.trim();
  if (!origin || !rpID) throw badRequest("Passkey enrollment is not configured for this application.", "webauthn_not_configured");
  let parsed: URL;
  try { parsed = new URL(origin); } catch { throw badRequest("Passkey origin configuration is invalid.", "webauthn_bad_config"); }
  if (parsed.protocol !== "https:" || parsed.pathname !== "/" || parsed.search || parsed.hash || parsed.host !== rpID) {
    throw badRequest("Passkey origin and RP ID configuration is invalid.", "webauthn_bad_config");
  }
  return { origin, rpID, rpName: "QUANTORA Control Centre" };
}

function newChallenge(): string { return randomBytes(32).toString("base64url"); }

async function saveChallenge(kind: string, adminId: string | null, challenge: string): Promise<string> {
  await prisma.adminWebAuthnChallenge.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const row = await prisma.adminWebAuthnChallenge.create({ data: { challenge, kind, adminId, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) }, select: { id: true } });
  return row.id;
}

async function consumeChallenge(id: string, challenge: string, kind: string, adminId?: string): Promise<void> {
  const result = await prisma.adminWebAuthnChallenge.updateMany({
    where: { id, challenge, kind, usedAt: null, expiresAt: { gt: new Date() }, ...(adminId ? { adminId } : {}) },
    data: { usedAt: new Date() },
  });
  if (result.count !== 1) throw unauthorized("This passkey challenge has expired or was already used.", "webauthn_challenge_invalid");
}

export function passkeyConfigured(): boolean {
  try { config(); return true; } catch { return false; }
}

export async function beginPasskeyRegistration(adminId: string): Promise<{ challengeId: string; options: Awaited<ReturnType<typeof generateRegistrationOptions>> }> {
  const c = config();
  const admin = await prisma.adminUser.findUniqueOrThrow({ where: { id: adminId }, include: { passkeys: { select: { credentialId: true, transports: true } } } });
  const options = await generateRegistrationOptions({
    rpName: c.rpName,
    rpID: c.rpID,
    userName: admin.email,
    userDisplayName: admin.name,
    userID: Buffer.from(admin.id, "utf8"),
    challenge: newChallenge(),
    timeout: 60_000,
    attestationType: "none",
    excludeCredentials: admin.passkeys.map((p) => ({ id: p.credentialId, transports: (Array.isArray(p.transports) ? p.transports : undefined) as any })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
  });
  return { challengeId: await saveChallenge(REGISTRATION, admin.id, options.challenge), options };
}

export async function finishPasskeyRegistration(adminId: string, challengeId: string, response: PasskeyResponse, name: string, secondFactorCode: string, ip?: string | null): Promise<void> {
  if (!name.trim() || name.trim().length > 80) throw badRequest("Give this passkey a name up to 80 characters.");
  if (!secondFactorCode.trim() || !(await verifySecondFactor(adminId, secondFactorCode.trim()))) throw unauthorized("Verify 2FA or use a recovery code before registering a passkey.", "second_factor_required");
  const c = config();
  const challenge = await prisma.adminWebAuthnChallenge.findUnique({ where: { id: challengeId }, select: { challenge: true } });
  if (!challenge) throw unauthorized("Passkey challenge not found.", "webauthn_challenge_invalid");
  await consumeChallenge(challengeId, challenge.challenge, REGISTRATION, adminId);
  const verification = await verifyRegistrationResponse({ response: response as RegistrationResponseJSON, expectedChallenge: challenge.challenge, expectedOrigin: c.origin, expectedRPID: c.rpID, requireUserVerification: true });
  if (!verification.verified || !verification.registrationInfo.userVerified) throw unauthorized("Passkey registration could not be verified.", "webauthn_verification_failed");
  const info = verification.registrationInfo;
  try {
    await prisma.adminPasskey.create({ data: { adminId, credentialId: info.credential.id, publicKey: Buffer.from(info.credential.publicKey), counter: BigInt(info.credential.counter), transports: info.credential.transports ?? undefined, name: name.trim() } });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") throw conflict("That passkey is already registered.", "webauthn_duplicate");
    throw err;
  }
  await writeAudit(prisma, { actorType: "ADMIN", actorAdminId: adminId, actorId: adminId, action: "security.passkey.registered", entityType: "AdminPasskey", entityId: info.credential.id, ip: ip ?? null, after: { name: name.trim(), userVerified: true, deviceType: info.credentialDeviceType } });
}

export async function listAdminPasskeys(adminId: string) {
  return prisma.adminPasskey.findMany({ where: { adminId }, select: { id: true, name: true, createdAt: true, lastUsedAt: true, transports: true }, orderBy: { createdAt: "desc" } });
}

export async function removeAdminPasskey(adminId: string, id: string, secondFactorCode: string, ip?: string | null): Promise<void> {
  if (!secondFactorCode.trim() || !(await verifySecondFactor(adminId, secondFactorCode.trim()))) throw unauthorized("Verify 2FA or use a recovery code before removing a passkey.", "second_factor_required");
  const row = await prisma.adminPasskey.findFirst({ where: { id, adminId }, select: { id: true, name: true, credentialId: true } });
  if (!row) throw badRequest("Passkey not found.", "passkey_not_found");
  await prisma.adminPasskey.delete({ where: { id: row.id } });
  await writeAudit(prisma, { actorType: "ADMIN", actorAdminId: adminId, actorId: adminId, action: "security.passkey.removed", entityType: "AdminPasskey", entityId: row.id, ip: ip ?? null, before: { name: row.name, credentialId: row.credentialId } });
}

export async function beginPasskeyAuthentication(emailInput: string): Promise<{ challengeId: string; options: Awaited<ReturnType<typeof generateAuthenticationOptions>> }> {
  const c = config();
  const email = emailInput.trim().toLowerCase();
  const admin = await prisma.adminUser.findUnique({ where: { email }, include: { passkeys: { select: { credentialId: true, transports: true } } } });
  if (!admin || !admin.isActive || admin.passkeys.length === 0) throw unauthorized("No passkey is registered for this staff account.", "passkey_not_found");
  const options = await generateAuthenticationOptions({
    rpID: c.rpID,
    challenge: newChallenge(),
    timeout: 60_000,
    userVerification: "required",
    allowCredentials: admin.passkeys.map((p) => ({ id: p.credentialId, transports: (Array.isArray(p.transports) ? p.transports : undefined) as any })),
  });
  return { challengeId: await saveChallenge(AUTHENTICATION, admin.id, options.challenge), options };
}

export async function finishPasskeyAuthentication(challengeId: string, response: PasskeyResponse, meta: SessionMeta = {}): Promise<{ token: string; admin: { id: string; email: string; name: string; role: AdminRole } }> {
  const c = config();
  const challenge = await prisma.adminWebAuthnChallenge.findUnique({ where: { id: challengeId }, select: { challenge: true, adminId: true } });
  if (!challenge?.adminId) throw unauthorized("Passkey challenge not found.", "webauthn_challenge_invalid");
  await consumeChallenge(challengeId, challenge.challenge, AUTHENTICATION, challenge.adminId);
  const credentialId = String((response as { id?: unknown }).id ?? "");
  const credential = await prisma.adminPasskey.findUnique({ where: { credentialId }, include: { admin: true } });
  if (!credential || credential.adminId !== challenge.adminId || !credential.admin.isActive) throw unauthorized("Passkey authentication failed.", "webauthn_verification_failed");
  const verification = await verifyAuthenticationResponse({
    response: response as AuthenticationResponseJSON,
    expectedChallenge: challenge.challenge,
    expectedOrigin: c.origin,
    expectedRPID: c.rpID,
    requireUserVerification: true,
    credential: { id: credential.credentialId, publicKey: new Uint8Array(credential.publicKey), counter: Number(credential.counter), transports: (Array.isArray(credential.transports) ? credential.transports : undefined) as any },
  });
  if (!verification.verified || !verification.authenticationInfo.userVerified) throw unauthorized("Passkey authentication failed.", "webauthn_verification_failed");
  const currentCounter = Number(credential.counter);
  const nextCounter = verification.authenticationInfo.newCounter;
  if (currentCounter > 0 && nextCounter <= currentCounter) throw unauthorized("Passkey replay detected.", "webauthn_replay_detected");
  const updated = await prisma.adminPasskey.updateMany({ where: { id: credential.id, counter: credential.counter }, data: { counter: BigInt(nextCounter), lastUsedAt: new Date() } });
  if (updated.count !== 1) throw unauthorized("Passkey was used concurrently; try again.", "webauthn_replay_detected");
  const session = await createAdminSession(credential.adminId, meta);
  await prisma.adminUser.update({ where: { id: credential.adminId }, data: { lastLoginAt: new Date() } });
  await writeAudit(prisma, { actorType: "ADMIN", actorAdminId: credential.adminId, actorId: credential.adminId, actorLabel: credential.admin.email, action: "admin.login.passkey", entityType: "AdminUser", entityId: credential.adminId, ip: meta.ip ?? null, after: { credentialId: credential.id, userVerified: true } });
  return { token: session.token, admin: { id: credential.admin.id, email: credential.admin.email, name: credential.admin.name, role: credential.admin.role as AdminRole } };
}
