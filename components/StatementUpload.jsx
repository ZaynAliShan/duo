"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Sheet from "./Sheet";
import { useDuo } from "./DuoProvider";
import { detectBank, BANKS } from "@/lib/statements/banks";

/** "＋ add a statement" for one card: choose the PDF, it's read here on this device (never uploaded or kept),
 *  then the review opens. Locked files ask for their password; files Duo can't read say so plainly. */
export const draftKey = (acctId) => `duo-statement-${acctId}`;
export function readDraft(acctId) { try { return JSON.parse(localStorage.getItem(draftKey(acctId)) || "null"); } catch { return null; } }
export function writeDraft(acctId, d) { try { if (d) localStorage.setItem(draftKey(acctId), JSON.stringify(d)); else localStorage.removeItem(draftKey(acctId)); } catch {} }

export default function StatementUpload({ acct, className = "link-btn", label = "＋ add a statement" }) {
  const router = useRouter();
  const { toast } = useDuo();
  const input = useRef();
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [need, setNeed] = useState(null);   // null · { password: true, wrong } · { problem: text }
  const [pw, setPw] = useState("");

  async function go(f, password) {
    setBusy(true);
    try {
      const { readPdf } = await import("@/lib/statements/pdf");
      const pages = await readPdf(f, password);
      const bank = detectBank(pages);
      if (!bank) { setNeed({ problem: `Duo can't read this one yet. It reads statements from ${BANKS.map((b) => b.name).join(", ")}. You can still type the closing balance with "the bank says…".` }); return; }
      const st = bank.read(pages);
      if (!st.lines.length || !st.check.addsUp) { setNeed({ problem: `Couldn't read this one — the numbers didn't add up, so Duo won't guess. Type the closing balance with "the bank says…" instead.` }); return; }
      writeDraft(acct.id, { fileName: f.name.slice(0, 80), bank: bank.id, bankName: bank.name, st, answers: {}, at: Date.now() });
      setNeed(null); setFile(null);
      router.push(`/accounts/statement?a=${acct.id}`);
    } catch (e) {
      if (e.code === "password") { setNeed({ password: true, wrong: e.wrong }); return; }
      setNeed({ problem: e.code === "empty" ? "There's no text in this file — it may be a scan or a photo. Download the statement from the bank's app or website as a PDF." : "This file doesn't open as a PDF." });
    } finally { setBusy(false); if (input.current) input.current.value = ""; }
  }

  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={() => input.current?.click()}>{busy ? "reading the statement…" : label}</button>
      <input ref={input} type="file" accept="application/pdf,.pdf" hidden aria-label={`a statement for ${acct.name}`}
        onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 20e6) { e.target.value = ""; toast("that file is too big for a statement"); return; } setFile(f); setPw(""); go(f); }} />
      <Sheet open={!!need} onClose={() => { setNeed(null); setFile(null); }} className="money-sheet">
        {need?.password ? (
          <div className="st-ask-pw">
            <div className="ms-title">this statement is locked 🔒</div>
            <p className="tiny" style={{ textAlign: "center", margin: "6px 0 12px" }}>{need.wrong ? "That password didn't open it. Try again?" : "Type the password the bank gave you. It's only used to open the file on this phone."}</p>
            <input className="note-input" type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === "Enter" && pw && go(file, pw)} aria-label="the statement's password" />
            <div className="sheet-foot"><button className="save-btn" disabled={!pw || busy} onClick={() => go(file, pw)}>{busy ? "opening…" : "Open it 💛"}</button></div>
          </div>
        ) : need?.problem ? (
          <div>
            <div className="ms-title">this statement can't be added</div>
            <p className="st-problem">{need.problem}</p>
            <div className="sheet-foot"><button className="save-btn" onClick={() => setNeed(null)}>OK</button></div>
          </div>
        ) : null}
      </Sheet>
    </>
  );
}
