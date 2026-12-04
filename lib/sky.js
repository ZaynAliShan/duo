/** Today's sky: which part of the day it is, what the sky looks like then, and the one thing to do next.
 *  Pure — the page draws from this, and the tests check it. */

/** The hour (0–23) in the couple's timezone. */
export function hourIn(tz, now = new Date()) {
  try { return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz || "Asia/Karachi", hour: "numeric", hour12: false }).format(now)) % 24; }
  catch { return now.getHours(); }
}

/** morning 5–11 · day 12–16 · evening 17–20 · night 21–4 */
export function skyOf(hour) {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "day";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}

export const GREETINGS = {
  morning: "Good morning, you two ☀️", day: "Good afternoon, you two 🌤", evening: "Good evening, you two 💛", night: "Goodnight, you two 🌙",
};

/** Sky top → horizon, the sun or moon and where it sits, the three hills back to front, and the ink for words on the sky. */
export const SKIES = {
  morning: { a: "#FFD3AE", b: "#FFEBC6", c: "#FFF6E6", sun: "#FFC46B", sx: "20%", sy: "56%", hills: ["#D5E6C8", "#B7D2AB", "#8DB383"], ink: "#4A3527", tree: "#6E9966", night: false },
  day: { a: "#97CDE0", b: "#CBE7EC", c: "#F1F7EC", sun: "#FFD97A", sx: "76%", sy: "24%", hills: ["#CFE3C4", "#A9C6A0", "#7FA477"], ink: "#2F4450", tree: "#5E8A55", night: false },
  evening: { a: "#F0957F", b: "#FFC489", c: "#FFE7BA", sun: "#FFF1C4", sx: "83%", sy: "60%", hills: ["#DDB88F", "#BC9370", "#916D52"], ink: "#4A2A1F", tree: "#6E9966", night: false },
  night: { a: "#221B33", b: "#372C49", c: "#56425E", sun: "#FFF1D6", sx: "80%", sy: "30%", hills: ["#4A4660", "#3A3550", "#2A2540"], ink: "#F4E7D6", tree: "#3E5A47", night: true },
};

/** How many bright "streak" stars to draw: one per day, at most seven; they only show in the evening and at night. */
export const streakStars = (streak, tod) => (tod === "evening" || tod === "night" ? Math.max(0, Math.min(7, streak | 0)) : 0);

/** The one thing to do next, for this person, right now. First match wins:
 *  no partner yet → invite · your check-in is missing → add it (and say so when theirs is waiting behind it) ·
 *  today's question is unanswered → answer · a card of yours is due a balance check → open the wallet · else you're caught up → ping.
 *  → { kind, title, sub, button }   kind: invite | checkin | question | wallet | ping */
export function nextThing({ hasPartner, partnerName = "your person", myCheckin, theirCheckinPosted, question, myAnswer, theirAnswer, dueCard }) {
  if (!hasPartner) return { kind: "invite", title: "Solo mode for now", sub: "everything you log is waiting for them 💛", button: "invite →" };
  if (!myCheckin) return theirCheckinPosted
    ? { kind: "checkin", title: `${partnerName} checked in today`, sub: "add yours to see it", button: "add my today" }
    : { kind: "checkin", title: "How's your today?", sub: "a photo, a mood, or one line", button: "add my today" };
  if (question && !myAnswer) return theirAnswer
    ? { kind: "question", title: `${partnerName} answered today's question`, sub: "answer it to see what they said", button: "answer" }
    : { kind: "question", title: "Today's question is waiting", sub: "it shows when you've both answered", button: "answer" };
  if (dueCard) return { kind: "wallet", title: `${dueCard}: balance check time`, sub: "type what the bank says — it takes a minute", button: "open the wallet" };
  return { kind: "ping", title: "You're all caught up", sub: theirCheckinPosted ? "nothing is waiting for you 💛" : `${partnerName} hasn't checked in yet`, button: "send a 💛 ping" };
}

/** "today 🎉" · "tomorrow" · "in 5 days" */
export const inDays = (n) => (n === 0 ? "today 🎉" : n === 1 ? "tomorrow" : `in ${n} days`);
