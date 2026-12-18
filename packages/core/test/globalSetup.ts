import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://quantora:quantora@localhost:5432/quantora_test";

export default function setup() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  execSync("npx prisma migrate deploy --schema prisma/schema.prisma", {
    cwd: root,
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
  });
}
