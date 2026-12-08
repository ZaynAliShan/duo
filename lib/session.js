"use client";
import { clearQueue } from "./offline-queue";
import { forgetAll } from "./page-cache";

/** Sign out and leave nothing of this person behind on the device: the offline queue (would replay under
 *  the next account), the remembered login email, an invite picked up from a link (it would link the next account
 *  that signs up here), and any pages the service worker cached. The welcome tour's "seen" is kept, per person
 *  (`duo-nux-v2:<id>` — decision 16: it doesn't come back after signing out and in); the old shared key goes. So does
 *  the tab bar this device last showed — also kept per person now (`duo-tabs-v1:<id>`), for the "moved under More" note. */
export async function signOutClean(supabase) {
  try { await supabase.auth.signOut(); } catch {}
  await clearQueue();
  await forgetAll(); // the pages this device remembered ("last time, then fresh")
  try { localStorage.removeItem("duo-login-email"); localStorage.removeItem("duo-nux-v2"); localStorage.removeItem("duo-tabs-v1"); } catch {}
  try { document.cookie = "duo_invite=; path=/; max-age=0"; } catch {}
  // a statement review left midway holds bank lines: it doesn't outlive the session
  try { Object.keys(localStorage).filter((k) => k.startsWith("duo-statement-")).forEach((k) => localStorage.removeItem(k)); } catch {}
  // what the service worker cached goes too — but not its precache: that holds only the app's own build files and
  // the /offline page (nothing private), and is refilled only on the next deploy (without it "🌙 no signal" never shows)
  try { if (window.caches) { const ks = await caches.keys(); await Promise.all(ks.filter((k) => !k.includes("precache")).map((k) => caches.delete(k))); } } catch {}
}
