import path from "node:path";
import { existsSync } from "node:fs";
import { PrismaClient, Prisma } from "../generated/client";
import { loadEnvFile } from "./env";

// Dev convenience: when DATABASE_URL is not provided (e.g. Next.js run from apps/web),
// look for a .env file in the current directory or the repo root. In production the
// container environment always provides the variables, so this is a no-op.
if (!process.env.DATABASE_URL) {
  for (const dir of [process.cwd(), path.resolve(process.cwd(), "../.."), path.resolve(process.cwd(), "../../..")]) {
    const f = path.join(dir, ".env");
    if (existsSync(f)) {
      loadEnvFile(f);
      if (process.env.DATABASE_URL) break;
    }
  }
}

const globalForPrisma = globalThis as unknown as { __quantoraPrisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.__quantoraPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.__quantoraPrisma = prisma;

export type Tx = Prisma.TransactionClient;
export type Db = PrismaClient | Tx;
export { Prisma };

/** JSON-safe serialization: BigInt becomes a string, Date stays ISO. */
export function serializeForJson(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? v.toString() : v))
  );
}

export async function disconnectDb(): Promise<void> {
  await prisma.$disconnect();
}
