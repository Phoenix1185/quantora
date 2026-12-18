import { describe, expect, it } from "vitest";
import { createTelegramApi, isMemberStatus } from "../src/telegram/api";

function memberResponse(status: string, is_member?: boolean): typeof fetch {
  return async () => new Response(JSON.stringify({ ok: true, result: { status, is_member } }), { status: 200 });
}

describe("Telegram membership verification", () => {
  it("accepts a restricted user who is still a member", async () => {
    const api = createTelegramApi("test", memberResponse("restricted", true));
    expect(isMemberStatus(await api.getChatMemberStatus("@channel", 42))).toBe(true);
  });
  it("does not accept a restricted user who is no longer a member", async () => {
    const api = createTelegramApi("test", memberResponse("restricted", false));
    expect(isMemberStatus(await api.getChatMemberStatus("@channel", 42))).toBe(false);
  });
  it("does not accept a departed member", async () => {
    const api = createTelegramApi("test", memberResponse("left"));
    expect(isMemberStatus(await api.getChatMemberStatus("@channel", 42))).toBe(false);
  });
});
