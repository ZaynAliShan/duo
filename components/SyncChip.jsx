"use client";
import { useEffect, useState } from "react";
import { useSync } from "./DuoProvider";
import { savedLabel } from "@/lib/page-cache";

/** The little status beside the page title (on Today: in the sky, by the date). Usually nothing at all:
 *  - "✦ catching up" — a remembered copy has been on screen for over a second and the live one hasn't landed yet;
 *  - "offline · last saved 2:14 pm" — the numbers couldn't be refreshed; it stays until they can, so an old balance
 *    is never mistaken for today's. With no signal at all it says "offline" at once. */
export default function SyncChip({ where = "pane" }) {
  const sync = useSync();
  const list = Object.values(sync);
  const failed = list.filter((x) => x.error), stale = list.some((x) => x.stale);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!stale) { setSlow(false); return; }
    const t = setTimeout(() => setSlow(true), 1000); return () => clearTimeout(t);
  }, [stale]);
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const f = () => setOnline(navigator.onLine); f();
    addEventListener("online", f); addEventListener("offline", f);
    return () => { removeEventListener("online", f); removeEventListener("offline", f); };
  }, []);

  // no signal at all (the phone knows): say so at once — the client would otherwise retry for ~7 s before giving up
  const dark = failed.length ? failed : !online && stale ? list : null;
  if (dark) {
    const at = Math.min(...dark.map((x) => x.at || Date.now()));
    return (
      <span className={"sync-chip off in-" + where} role="status">
        <b>{online ? "couldn't update" : "offline"}</b> <small><span className="sep">· </span>last saved {savedLabel(at)}</small>
      </span>
    );
  }
  if (stale && slow) return <span className={"sync-chip in-" + where} role="status"><i aria-hidden="true">✦</i> catching up</span>;
  return null;
}
