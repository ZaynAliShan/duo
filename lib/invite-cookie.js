"use client";
/** The invite code rides along in a cookie from /join/[code] through login to onboarding. */
export function readCookie(name) {
  if (typeof document === "undefined") return undefined;
  return document.cookie.split("; ").find((c) => c.startsWith(name + "="))?.split("=")[1];
}
export const readInvite = () => { const v = readCookie("duo_invite"); return v ? decodeURIComponent(v) : ""; };
export const clearInviteCookie = () => { document.cookie = "duo_invite=; path=/; max-age=0"; };

/** What the "join with a code" box keeps from whatever was typed or pasted: the code itself, or the code out of a
 *  whole invite link — or the whole WhatsApp message with the link in it ("Zain invited you to Duo 💛 … /join/ABC…").
 *  Only the letters codes are made of (gen_invite_code: A–Z without I and O, 2–9), upper-case, at most `len` (Zain, 6 Dec). */
export function inviteCodeFrom(text, len = 10) {
  const s = String(text ?? "");
  const m = s.match(/\/join\/([^/?#\s]+)/i);
  // no link: a message with the code in it as its own word ("my code is ABC234DEF5") → that word
  const word = !m && /\s/.test(s.trim()) ? s.toUpperCase().match(new RegExp(`(?:^|[^A-Z0-9])([A-HJ-NP-Z2-9]{${len}})(?![A-Z0-9])`)) : null;
  let raw = m ? m[1] : word ? word[1] : s;
  try { raw = decodeURIComponent(raw); } catch {}
  return raw.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, "").slice(0, len); // the codes' own letters: no I, O, 0 or 1
}
