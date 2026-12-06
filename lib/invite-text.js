/** The words that go with an invite (Zain, 7 Dec): who it's from, a warm line, the link and how long it works.
 *  `withLink` false for the phone's share sheet, which adds the link itself (in the text too, it showed twice). */
export function inviteMessage(name, link, { withLink = true } = {}) {
  const who = String(name || "").trim() || "Your person";
  const lines = [
    `💌 ${who} has invited you to join our Duo, a cozy little world just for the two of us: our days, our money, our plans and all the small moments in between.`,
    "",
    "Tap to join me 💛",
  ];
  if (withLink && link) lines.push(link, "", "(the link works for 48 hours)");
  return lines.join("\n");
}
