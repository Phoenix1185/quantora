import { randomBytes } from "node:crypto";
import { loadEnvFile, isProduction } from "./env";
import { prisma } from "./db";
import { hashPassword, passwordProblem } from "./auth";
import { DEFAULT_CONFIG, CONFIG_KEY, ensureSystemCampaigns, getConfig } from "./settings";
import { postLedger } from "./ledger";
import { MINT_SYSTEM_KEY } from "./ledger";
import { Prisma } from "./db";

loadEnvFile();

async function main() {
  // system mint account (idempotent; postLedger also creates it lazily)
  await prisma.$executeRaw(
    Prisma.sql`INSERT INTO "Account" (id, kind, "systemKey", balance, "createdAt", "updatedAt") VALUES (${randomBytes(16).toString("hex")}, 'MINT'::"AccountKind", ${MINT_SYSTEM_KEY}, 0, now(), now()) ON CONFLICT ("systemKey") DO NOTHING`
  );
  void postLedger;

  const existingCfg = await prisma.appSetting.findUnique({ where: { key: CONFIG_KEY } });
  if (!existingCfg) await prisma.appSetting.create({ data: { key: CONFIG_KEY, value: DEFAULT_CONFIG as unknown as object } });
  await getConfig();
  await ensureSystemCampaigns(null);

  // first admin
  const email = (process.env.ADMIN_INITIAL_EMAIL ?? "admin@quantora.local").trim().toLowerCase();
  let password = process.env.ADMIN_INITIAL_PASSWORD ?? "";
  if (!password) {
    if (isProduction()) throw new Error("ADMIN_INITIAL_PASSWORD must be set when seeding in production.");
    password = `${randomBytes(9).toString("base64url")}a1`;
  }
  if (isProduction() && passwordProblem(password)) throw new Error(`ADMIN_INITIAL_PASSWORD is too weak: ${passwordProblem(password)}`);
  let createdAdmin = false;
  const admin = await prisma.adminUser.findUnique({ where: { email } });
  if (!admin) {
    await prisma.adminUser.create({ data: { email, name: "Super Admin", role: "SUPER_ADMIN", passwordHash: await hashPassword(password) } });
    createdAdmin = true;
  }

  // sample tasks (non-production only, or explicitly requested)
  const seedSamples = !isProduction() || process.env.SEED_SAMPLE_TASKS === "true";
  let createdTasks = 0;
  if (seedSamples && (await prisma.task.count()) === 0) {
    const note = "Sample task. Edit or replace it in Admin > Tasks before launch.";
    const tasks = [
      { title: "Join the QUANTORA announcement channel", description: "Join the official QUANTORA announcement channel. Membership is checked automatically before you enter the Mini App.", instructions: "Open the channel, join it, then return and verify your membership.", category: "TELEGRAM", verification: "AUTO_CHANNEL", chatId: process.env.SEED_CHANNEL_ID ?? "@aiagentquantora", chatLabel: "@aiagentquantora", destinationUrl: "https://t.me/aiagentquantora", reward: 30n, isCompulsory: true, sortOrder: 0 },
      { title: "Follow QUANTORA on X", description: "Follow our X account and upload a screenshot of your profile.", instructions: note, category: "SOCIAL", verification: "PROOF", destinationUrl: "https://example.com/quantora-x", reward: 20n, isCompulsory: false, sortOrder: 1 },
      { title: "Visit our website", description: "Open the site and stay for 15 seconds.", instructions: note, category: "WEBSITE", verification: "VISIT_LINK", destinationUrl: "https://example.com", reward: 10n, isCompulsory: false, sortOrder: 2 },
      { title: "Subscribe on YouTube", description: "Subscribe to our channel, then submit your channel handle.", instructions: note, category: "SOCIAL", verification: "MANUAL", destinationUrl: "https://example.com/youtube", reward: 25n, isCompulsory: false, sortOrder: 3 },
      { title: "Complete a quick survey", description: "Tell us which features you want next. Write your survey ID or username as proof.", instructions: note, category: "CUSTOM", verification: "MANUAL", destinationUrl: "https://example.com/survey", reward: 15n, isCompulsory: false, sortOrder: 4 },
    ];
    for (const t of tasks) {
      await prisma.task.create({ data: { ...t, category: t.category as never, verification: t.verification as never, totalSlots: null, perUserLimit: 1, isActive: true, createdById: admin?.id ?? null } });
      createdTasks++;
    }
  }

  // sample promo code
  let promoCreated = false;
  if (seedSamples && !(await prisma.giftCampaign.findUnique({ where: { code: "QUANTORA50" } }))) {
    await prisma.giftCampaign.create({ data: { title: "Launch promo", description: "Sample promo code for testing. Disable it before launch.", kind: "PROMO", reward: 50n, code: "QUANTORA50", totalBudget: 50_000n, perUserLimit: 1, isActive: true } });
    promoCreated = true;
  }

  console.log("\nQUANTORA seed complete");
  console.log("  admin email:", email);
  if (createdAdmin) console.log("  admin password:", password, "(change it after first login)");
  else console.log("  admin account already existed; password unchanged");
  console.log("  sample tasks created:", createdTasks);
  console.log("  promo code QUANTORA50:", promoCreated ? "created" : "exists / skipped");
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
