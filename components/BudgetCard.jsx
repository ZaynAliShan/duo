"use client";
import { fmt } from "@/lib/format";
import { WALLET_COLORS } from "./MoneySheets";

/** A card on Budget that looks like a card (../docs/plans/plan-budgeting.md §0): its owner picks a design and a network on the
 *  Wallet; nothing here names a bank. The wordmark is the card's label (the part before " · "), the small line is
 *  the card's own name, and where a real card has its number this shows the month's money to plan in raised
 *  digits. Cash is a banknote. No card numbers anywhere. */
export const DESIGNS = [
  { id: "plain", name: "your colour" },
  { id: "teal", name: "teal" },
  { id: "blue", name: "deep blue" },
  { id: "silver", name: "silver & red" },
];
export const NETWORKS = [{ id: null, name: "none" }, { id: "visa", name: "Visa" }, { id: "mastercard", name: "Mastercard" }];

const Chip = ({ silver }) => (
  <svg className="bc-chip" viewBox="0 0 42 32" aria-hidden="true">
    <rect x="1" y="1" width="40" height="30" rx="6" fill={silver ? "#D9DCDF" : "#E3C57A"} stroke="rgba(0,0,0,.25)" />
    <rect x="1" y="1" width="40" height="30" rx="6" fill={silver ? "url(#bcSilver)" : "url(#bcGold)"} />
    <path d="M1 11h12M1 21h12M29 11h12M29 21h12M13 1v30M29 1v30M13 16h16" stroke={silver ? "rgba(60,60,60,.4)" : "rgba(90,60,20,.45)"} fill="none" />
  </svg>
);
const Nfc = () => (
  <svg className="bc-nfc" viewBox="0 0 20 22" aria-hidden="true" fill="none" strokeWidth="2" strokeLinecap="round">
    <path d="M5 6c2 3 2 7 0 10" /><path d="M9.5 3.5c3.2 4.5 3.2 10.5 0 15" /><path d="M14 1c4.4 6 4.4 14 0 20" />
  </svg>
);
function Network({ id }) {
  if (id === "mastercard") return <span className="bc-mc" aria-label="Mastercard"><i /><i /></span>;
  if (id === "visa") return <span className="bc-visa" aria-label="Visa"><b>VISA</b></span>;
  return null;
}
/** one set of gradients for every chip on the page */
export function CardDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <linearGradient id="bcGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F6DE9C" /><stop offset="1" stopColor="#C9A04A" /></linearGradient>
        <linearGradient id="bcSilver" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F1F1F1" /><stop offset="1" stopColor="#9EA3A8" /></linearGradient>
      </defs>
    </svg>
  );
}

export const wordmarkOf = (a) => (a.kind === "cash" ? "Cash" : (a.label || "").split(" · ")[0].trim() || a.name);
export const cardTitle = (a, ownerName) => (a.kind === "cash" ? `${ownerName}'s cash` : a.label ? `${a.name} · ${wordmarkOf(a)}` : a.name);

/** The face only (the button around it is the page's). `total` is the month's money to plan (null = not set). */
export default function CardFace({ a, total, ownerName, index = 0 }) {
  const plan = total == null ? "no plan yet" : `${fmt(total)} to plan`;
  if (a.kind === "cash") {
    const c = a.color || ["#B39058", "#C9729A"][index % 2];
    return (
      <div className="bc-face bc-cash" style={{ "--c1": c }}>
        <div className="bc-top"><span className="bc-bank">{ownerName}'s cash</span><span className="bc-plan">{plan}</span></div>
        <div className="bc-note"><span className="bc-seal" aria-hidden="true">💵</span><span className="bc-big">CASH</span></div>
        <div className="bc-emb bc-hold">{(ownerName || "").toUpperCase()}</div>
        <span className="bc-rs" aria-hidden="true">Rs</span>
      </div>
    );
  }
  const design = a.design || "plain", wm = wordmarkOf(a);
  const color = a.color || WALLET_COLORS[index % WALLET_COLORS.length];
  return (
    <div className={"bc-face bc-" + design} style={{ "--c1": color }}>
      {design === "silver" && <><span className="bc-rb1" /><span className="bc-rb2" /></>}
      <div className="bc-wm">{wm}</div>
      <div className="bc-top bc-slim"><span className="bc-plan">{plan}</span></div>
      <span className="bc-sub">{a.name.toLowerCase()}</span>
      {design !== "blue" && <span className="bc-tri" />}
      <Chip silver={design === "teal"} /><Nfc />
      <div className="bc-emb bc-num">{total == null ? "SET A PLAN" : Math.round(total).toLocaleString("en-PK")}{total != null && <small>TO PLAN</small>}</div>
      <div className="bc-emb bc-hold">{(ownerName || "").toUpperCase()}</div>
      <Network id={a.network} />
    </div>
  );
}
