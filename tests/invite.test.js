import { describe, it, expect } from "vitest";
import { inviteCodeFrom } from "../lib/invite-cookie.js";

describe("join with a code: what the box keeps (decision 11, 6 Dec)", () => {
  it("a typed code, tidied", () => {
    expect(inviteCodeFrom("abc234def5")).toBe("ABC234DEF5");
    expect(inviteCodeFrom(" ABC-234 DEF5 ")).toBe("ABC234DEF5");
    expect(inviteCodeFrom("ABC234DEF5XYZ")).toBe("ABC234DEF5"); // never longer than a code
    expect(inviteCodeFrom("")).toBe("");
    expect(inviteCodeFrom(null)).toBe("");
  });
  it("a whole invite link gives its code, not the first letters of the address", () => {
    expect(inviteCodeFrom("https://the-duo.vercel.app/join/ABC234DEF5")).toBe("ABC234DEF5");
    expect(inviteCodeFrom("http://localhost:3000/join/abc234def5/")).toBe("ABC234DEF5");
    expect(inviteCodeFrom("https://the-duo.vercel.app/join/ABC234DEF5?utm=wa#x")).toBe("ABC234DEF5");
    expect(inviteCodeFrom("the-duo.vercel.app/join/ABC234DEF5")).toBe("ABC234DEF5");
  });
  it("the whole WhatsApp message the invite is shared as", () => {
    expect(inviteCodeFrom("Zain invited you to Duo 💛 — a little world for two. https://the-duo.vercel.app/join/ABC234DEF5")).toBe("ABC234DEF5");
    expect(inviteCodeFrom("my code is ABC234DEF5 💛")).toBe("ABC234DEF5");
    expect(inviteCodeFrom("sending the invitation code: ABC234DEF5")).toBe("ABC234DEF5"); // "INVITATION" has an I and an O: never a code
  });
});
