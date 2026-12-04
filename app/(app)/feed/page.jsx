"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDuo, useLive, LoadError } from "@/components/DuoProvider";
import FeedPost from "@/components/FeedPost";
import EntryEditSheet from "@/components/EntryEditSheet";
import { fetchFeed } from "@/lib/queries/feed";
import { copy } from "@/lib/copy";
import { fmt, relTime } from "@/lib/format";

const PAGE = 100;

export default function FeedPage() {
  const { supabase, couple } = useDuo();
  const [limit, setLimit] = useState(PAGE);
  const [data, refresh, error] = useLive(["entries", "hearts"], () => (couple ? fetchFeed(supabase, couple.id, { limit }) : { entries: [], heartsBy: {}, hasMore: false }), [limit]);
  const [editing, setEditing] = useState(null);
  const seen = useRef(new Set()); const [fresh, setFresh] = useState(null);
  const grew = useRef(false);
  useEffect(() => {
    if (!data) return;
    const ids = data.entries.map((e) => e.id);
    // a "load more" adds many unseen ids at once — that's paging, not a fresh post; don't scroll
    if (seen.current.size && !grew.current) { const n = ids.find((id) => !seen.current.has(id)); if (n) { setFresh(n); setTimeout(() => document.getElementById("e-" + n)?.scrollIntoView({ block: "center", behavior: "smooth" }), 50); } }
    grew.current = false;
    ids.forEach((id) => seen.current.add(id));
  }, [data]);
  // what a statement added shows as ONE card, where its newest entry would be
  const posts = useMemo(() => {
    if (!data) return [];
    const out = [], groups = {};
    for (const e of data.entries) {
      if (e.source !== "statement" || !e.statement_id) { out.push({ e }); continue; }
      if (!groups[e.statement_id]) { groups[e.statement_id] = { group: true, id: "st-" + e.statement_id, entries: [] }; out.push(groups[e.statement_id]); }
      groups[e.statement_id].entries.push(e);
    }
    return out;
  }, [data]);
  return (
    <>
      <h2 className="pane-title">Our feed 📸</h2>
      <p className="pane-sub">Both of you, live — every rupee and every moment, newest first.</p>
      <LoadError error={error} onRetry={refresh} what="the feed" />
      <div className="ig-wrap">
        {!data ? null : !data.entries.length ? <div className="scrap-empty">{copy.feedEmpty}</div>
          : posts.map((p) => p.group ? <StatementPost key={p.id} group={p} /> : <FeedPost key={p.e.id} entry={p.e} hearts={data.heartsBy[p.e.id] || []} fresh={p.e.id === fresh} onEdit={setEditing} />)}
        {data?.hasMore && <button className="ghost-btn" style={{ width: "100%" }} onClick={() => { grew.current = true; setLimit((l) => l + PAGE); }}>show older entries ↓</button>}
      </div>
      <EntryEditSheet entry={editing} onClose={() => setEditing(null)} />
    </>
  );
}

/** "🧾 23 expenses from Zain's Office Account statement" — tap to see them. */
function StatementPost({ group }) {
  const { nameOf, accountOf, categories } = useDuo();
  const [open, setOpen] = useState(false);
  const first = group.entries[0], acct = accountOf(first.account_id);
  const total = group.entries.reduce((s, e) => s + Number(e.amount || 0), 0);
  const cat = (id) => categories.find((c) => c.id === id);
  return (
    <div className="ig-post st-post">
      <button type="button" className="st-post-h" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="e" aria-hidden="true">🧾</span>
        <span className="t">{group.entries.length} {group.entries.length === 1 ? "expense" : "expenses"} from {nameOf(first.user_id)}'s {acct?.name || "bank"} statement<small>{open ? "tap to fold" : "tap to see them"}</small></span>
        <span className="a">{fmt(total)}</span>
      </button>
      {open && <div className="st-post-b">{group.entries.map((e) => (
        <div key={e.id} className="st-post-r"><span>{cat(e.category_id)?.emoji || "🧾"} {e.note || cat(e.category_id)?.name || "expense"}<small>{relTime(e.happened_at)}</small></span><b>{fmt(e.amount)}</b></div>
      ))}</div>}
    </div>
  );
}
