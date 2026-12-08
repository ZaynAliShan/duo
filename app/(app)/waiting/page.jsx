"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useDuo } from "@/components/DuoProvider";
import { copy } from "@/lib/copy";
import { inviteMessage } from "@/lib/invite-text";
import { signOutClean } from "@/lib/session";
import { navStart } from "@/components/NavProgress";
import { readInvite, clearInviteCookie, inviteCodeFrom } from "@/lib/invite-cookie";

export default function Waiting() {
  const { supabase, me, partner, couple, toast, reload } = useDuo();
  const router = useRouter();
  const [code, setCode] = useState(null);
  const [qr, setQr] = useState(null);
  const [busy, setBusy] = useState(false);
  const base = typeof window !== "undefined" ? (process.env.NEXT_PUBLIC_APP_URL || window.location.origin) : "";
  const link = code ? `${base}/join/${code}` : "";

  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!couple?.id) return;
    (async () => {
      setFailed(false);
      const { data, error } = await supabase.from("invites").select("code, expires_at").eq("couple_id", couple.id).is("used_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1);
      // a failed look-up must not make a new code: that would stop the link already sent on WhatsApp working
      if (error) { setFailed(true); return; }
      if (data?.[0]) setCode(data[0].code);
      else { const { data: c, error: e2 } = await supabase.rpc("create_invite"); if (c) setCode(c); else if (e2) setFailed(true); }
    })();
  }, [couple?.id, tries]);
  useEffect(() => { if (link) QRCode.toDataURL(link, { width: 180, margin: 1, color: { dark: "#4A3527", light: "#FFFFFF" } }).then(setQr); }, [link]);
  useEffect(() => { if (partner) router.replace("/today"); }, [partner]);

  async function share() {
    // the link goes in `url` only: most apps add it after the text, so in the text too it showed twice
    const text = inviteMessage(me?.display_name, link, { withLink: false });
    if (navigator.share) { try { await navigator.share({ title: "Duo 💛", text, url: link }); } catch {} }
    else copyInvite();
  }
  async function copyInvite() {
    // the whole warm message with the link in it, ready to paste on WhatsApp
    try { await navigator.clipboard.writeText(inviteMessage(me?.display_name, link)); toast("invite copied — paste it to them on WhatsApp 💛"); } catch { toast(link); }
  }
  async function fresh() {
    setBusy(true);
    const { data, error } = await supabase.rpc("create_invite");
    setBusy(false);
    if (data) { setCode(data); toast("fresh code — the old one stopped working 💛"); } else if (error) toast(error.message);
  }
  /* both pressed "Start a Duo" (decision 15): join theirs instead. join_instead() leaves this one-person Duo and joins
     theirs in one go on the server — if their code doesn't work, nothing changes here. An invite link opened while
     waiting (the cookie from /join/<code>) opens this with its code in. */
  const [other, setOther] = useState(null); // null = closed; else the code typed so far
  const [kept, setKept] = useState(null); // what was logged here while waiting: it doesn't come along
  const [armed, setArmed] = useState(false);
  useEffect(() => { const inv = readInvite(); if (inv) setOther(inviteCodeFrom(inv)); }, []);
  useEffect(() => {
    if (other === null || !couple?.id) return;
    setKept(null);
    (async () => {
      // everything this one-person Duo holds goes with it (every table cascades from couples) — count it all, so the
      // warning is never skipped: her cycle history, a card and its balance, check-ins, marks… (Reviewer 5). The Cash
      // every Duo starts with isn't "logged". If a count fails, -1: the warning still comes, without a number.
      const q = (t) => supabase.from(t).select("couple_id", { count: "exact", head: true }).eq("couple_id", couple.id); // (budget_months has no id)
      const n = await Promise.all([...["entries", "goals", "goal_contributions", "notes", "bucket_items", "calendar_marks", "checkins", "answers", "cycles", "cycle_logs", "office_expenses", "income", "account_moves", "statements", "budget_months"].map(q),
        q("accounts").or("kind.neq.cash,tracked.eq.true")]);
      setKept(n.some((r) => r.error) ? -1 : n.reduce((s, r) => s + (r.count || 0), 0));
    })();
  }, [other === null, couple?.id]);
  async function joinTheirs(e) {
    e.preventDefault();
    if ((other || "").length < 6) return;
    if (kept && !armed) { setArmed(true); return; }
    setBusy(true);
    const { error } = await supabase.rpc("join_instead", { p_code: other });
    setArmed(false); clearInviteCookie();
    // both pasted each other's code in the same moment: join_instead locks both Duos in a fixed order, so the second
    // waits and comes back linked too (7 Dec). Should the database still ever stop one of the two, that one tries again
    if (error) { setBusy(false); toast(/deadlock/i.test(error.message) ? "they were joining you at the same moment — try once more 💛" : error.message.replace(/^.*?: /, "")); return; }
    // "You're linked! 🎉" and the confetti come from the provider's reload (it saw this person alone), not twice
    navStart(); await reload(); // "linking…" stays until Today is here (8 Dec)
    router.replace("/today");
  }
  async function signOut() { await signOutClean(supabase); router.replace("/login"); router.refresh(); }

  return (
    <div className="center-page">
      <div className="paper">
        <div className="we">💛</div>
        <h1>{copy.waitingTitle}</h1>
        <p>Send this to them on WhatsApp. When they tap it and sign in, you're linked — confetti on both phones. You can start logging while you wait.</p>
        <div className="big-code">{code || "······"}</div>
        {failed && !code && <div className="kind-msg" role="alert">couldn't get your code just now — <button className="link-btn" onClick={() => setTries((n) => n + 1)}>try again</button></div>}
        <div className="tiny" style={{ marginTop: 0 }}>the code lasts 48 hours · one use · "new code" cancels the old one</div>
        {qr && <img className="qr" src={qr} alt="QR code for the invite link" width={180} height={180} />}
        <div className="row" style={{ marginTop: 14 }}>
          <button className="save-btn" onClick={share} disabled={!code}>Share the invite 💌</button>
        </div>
        <button className="ghost-btn" onClick={copyInvite} disabled={!code}>copy invite</button>
        <button className="ghost-btn" onClick={() => { navStart(); router.push("/today"); }}>start logging meanwhile →</button>
        <div className="tiny">
          <button className="link-btn" onClick={fresh} disabled={busy}>new code</button> ·
          <button className="link-btn" onClick={signOut}>sign out</button>
        </div>
        {other === null ? (
          <div className="tiny"><button className="link-btn" onClick={() => setOther("")}>they started a Duo too? join theirs instead</button></div>
        ) : (
          <form className="wait-join" onSubmit={joinTheirs}>
            <p>Paste their code — or the whole link they sent. You'll join their Duo, and this one closes.</p>
            <input className="note-input code-input" placeholder="ABC234DEF5" aria-label="their invite code or link" value={other}
              onChange={(e) => { setOther(inviteCodeFrom(e.target.value)); setArmed(false); }} />
            {armed && <div className="kind-msg" role="alert">{kept < 0 ? "Anything you logged here while waiting won't come along — it's deleted with this Duo." : <>The {kept === 1 ? "1 thing" : `${kept} things`} you logged here while waiting won't come along — {kept === 1 ? "it's" : "they're"} deleted with this Duo.</>} Tap again to join theirs.</div>}
            <button className="ghost-btn" disabled={busy || kept === null || other.length < 6}>{busy ? "linking…" : armed ? "yes, join theirs 💛" : "join theirs 💛"}</button>
            <button type="button" className="link-btn" onClick={() => { setOther(null); setArmed(false); clearInviteCookie(); }}>never mind</button>
          </form>
        )}
      </div>
    </div>
  );
}
