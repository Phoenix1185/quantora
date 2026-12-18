// Must run before any module imports the Prisma client.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://quantora:quantora@localhost:5432/quantora_test";
process.env.JWT_SECRET = "test-secret-test-secret-test-secret-0123456789";
process.env.APP_URL = "http://localhost:3000";
process.env.BOT_TOKEN = "123456:TEST-TOKEN-quantora";
process.env.NODE_ENV = "test";
