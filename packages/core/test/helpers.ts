import { ensureFarmState } from "../src/farm";
import { prisma, Prisma } from "../src/db";
import { CONFIG_KEY, DEFAULT_CONFIG, ensureSystemCampaigns, invalidateConfigCache } from "../src/settings";
import { getOrCreateUser } from "../src/users";
import { resetRateLimits } from "../src/rateLimit";

export async function resetDb(): Promise<void> {
  const rows = await prisma.$queryRaw<{ tablename: string }[]>(
    Prisma.sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`
  );
  if (rows.length) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${rows.map((r) => `"${r.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  }
  await prisma.$executeRaw(
    Prisma.sql`INSERT INTO "Account" (id, kind, "systemKey", balance, "createdAt", "updatedAt") VALUES ('mint-test', 'MINT', 'mint', 0, now(), now()) ON CONFLICT ("systemKey") DO NOTHING`
  );
  await prisma.appSetting.create({ data: { key: CONFIG_KEY, value: DEFAULT_CONFIG as unknown as object } });
  invalidateConfigCache();
  await ensureSystemCampaigns(null);
  resetRateLimits();
}

export const adminActor = { id: "admin-1", label: "Test Admin", ip: "127.0.0.1" };

export async function makeUser(n: number, opts: { ref?: string | null; firstName?: string } = {}) {
  const res = await getOrCreateUser(
    { telegramId: 1_000_000n + BigInt(n), firstName: opts.firstName ?? `User${n}`, username: `user${n}`, isDemo: true },
    { refCode: opts.ref ?? null }
  );
  // Pin a deterministic 2 points/hour farm rate so tests don't depend on the global default.
  await ensureFarmState(res.user.id);
  await prisma.farmState.update({ where: { userId: res.user.id }, data: { rateMilliPerHour: 2000n } });
  return res.user;
}

export async function mainBalance(userId: string): Promise<bigint> {
  const a = await prisma.account.findUnique({ where: { userId_kind: { userId, kind: "MAIN" } } });
  return a?.balance ?? 0n;
}

export async function frozenBalance(userId: string): Promise<bigint> {
  const a = await prisma.account.findUnique({ where: { userId_kind: { userId, kind: "FROZEN" } } });
  return a?.balance ?? 0n;
}

export async function backdateFarm(userId: string, ms: number): Promise<void> {
  await prisma.farmState.update({ where: { userId }, data: { accruedAt: new Date(Date.now() - ms) } });
}

export const HOUR = 3_600_000;

export async function makeAdmin(role: "SUPER_ADMIN" | "TASK_MANAGER" = "SUPER_ADMIN") {
  return prisma.adminUser.create({
    data: { email: `admin-${role.toLowerCase()}@test.local`, name: "Admin", role, passwordHash: "$2b$12$C6UzMDM.H6dfI/f/IKcEeO1zGZ0h4kQ9n2n7nS2y5p1Lz7mQ0V7G2" },
  });
}
