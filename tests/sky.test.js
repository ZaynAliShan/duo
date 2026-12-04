import { describe, it, expect } from "vitest";
import { skyOf, hourIn, streakStars, nextThing, inDays, SKIES, GREETINGS } from "../lib/sky.js";

describe("the sky follows the day", () => {
  it("splits the day into four parts", () => {
    expect([4, 5, 11, 12, 16, 17, 20, 21, 23, 0].map(skyOf)).toEqual(["night", "morning", "morning", "day", "day", "evening", "evening", "night", "night", "night"]);
    for (const k of ["morning", "day", "evening", "night"]) { expect(SKIES[k].hills).toHaveLength(3); expect(GREETINGS[k]).toMatch(/you two/); }
  });
  it("reads the hour in the couple's timezone", () => {
    const noonUtc = new Date("2026-12-04T12:00:00Z");
    expect(hourIn("Asia/Karachi", noonUtc)).toBe(17);
    expect(hourIn("America/New_York", noonUtc)).toBe(7);
    expect(hourIn("Asia/Karachi", new Date("2026-12-04T19:30:00Z"))).toBe(0); // past midnight, not 24
  });
  it("draws one star per streak day, at most seven, only when it's dark enough", () => {
    expect(streakStars(2, "evening")).toBe(2);
    expect(streakStars(30, "night")).toBe(7);
    expect(streakStars(5, "day")).toBe(0);
    expect(streakStars(0, "night")).toBe(0);
  });
});

describe("the one thing to do next", () => {
  const base = { hasPartner: true, partnerName: "Sam", question: { id: 1 } };
  it("walks down the list: invite, check in, answer, balance check, caught up", () => {
    expect(nextThing({ hasPartner: false }).kind).toBe("invite");
    expect(nextThing({ ...base, theirCheckinPosted: true })).toMatchObject({ kind: "checkin", title: "Sam checked in today" });
    expect(nextThing({ ...base })).toMatchObject({ kind: "checkin", title: "How's your today?" });
    expect(nextThing({ ...base, myCheckin: {} })).toMatchObject({ kind: "question", title: "Today's question is waiting" });
    expect(nextThing({ ...base, myCheckin: {}, theirAnswer: true }).title).toBe("Sam answered today's question");
    expect(nextThing({ ...base, myCheckin: {}, myAnswer: {}, dueCard: "Made-up Card" })).toMatchObject({ kind: "wallet", title: "Made-up Card: balance check time" });
    expect(nextThing({ ...base, myCheckin: {}, myAnswer: {} })).toMatchObject({ kind: "ping", sub: "Sam hasn't checked in yet" });
    expect(nextThing({ ...base, myCheckin: {}, myAnswer: {}, theirCheckinPosted: true }).sub).toBe("nothing is waiting for you 💛");
  });
  it("skips the question when there isn't one today", () => {
    expect(nextThing({ hasPartner: true, myCheckin: {}, question: null }).kind).toBe("ping");
  });
  it("never names a pronoun", () => {
    const all = [{ hasPartner: false }, base, { ...base, theirCheckinPosted: true }, { ...base, myCheckin: {} }, { ...base, myCheckin: {}, theirAnswer: true }, { ...base, myCheckin: {}, myAnswer: {} }].map(nextThing);
    for (const n of all) expect(`${n.title} ${n.sub} ${n.button}`).not.toMatch(/\b(his|her|hers|he|she)\b/i);
  });
  it("says when a date is", () => { expect([0, 1, 5].map(inDays)).toEqual(["today 🎉", "tomorrow", "in 5 days"]); });
});
