"use client";
import { useId } from "react";

/** The Her cycle window: a curtained window on dotted wallpaper; outside, the season follows her phase.
 *  scene: period (winter) · follicular (spring) · ovulation (summer) · luteal (autumn) · late (autumn dusk,
 *  period due) · quiet (nothing to predict — a calm evening). Pure CSS/SVG; only transform/opacity animate,
 *  and everything holds still under "reduce motion" (cycle.css). The SVG is built from constants only. */
const SKY = {
  period: ["#4C5884", "#8794BC", "#C9D0E6"], follicular: ["#9CD1E2", "#D7EEF0", "#F8E5EC"], ovulation: ["#FFC36A", "#FFDDA0", "#FFF0D0"],
  luteal: ["#E5956A", "#F2BB8A", "#F8DCBD"], late: ["#9C6E86", "#D79A8A", "#F1C9A8"], quiet: ["#8A84B6", "#C2B7D8", "#EEDFE6"],
};
const HILLS = {
  period: ["#DCE3F1", "#F4F6FB"], follicular: ["#BCDCAC", "#9FCB8E"], ovulation: ["#D9CC7E", "#AFC56F"],
  luteal: ["#D7A06C", "#C38450"], late: ["#B98466", "#9E6B4F"], quiet: ["#B7C7A4", "#9DB58A"],
};
const SILL = { period: ["🕯", "☕", "🧣"], follicular: ["🌷", "☕", "🪴"], ovulation: ["🌻", "🍋", "🌻"], luteal: ["🎃", "🍵", "🧶"], late: ["🎃", "🍵", "🧶"], quiet: ["🪴", "☕", "📖"] };
const FALL = { period: "❄", follicular: "🌸", luteal: "🍂", late: "🍂" };
const LABEL = { period: "a snowy winter evening", follicular: "a spring morning with blossom", ovulation: "a bright summer day",
  luteal: "an autumn afternoon with falling leaves", late: "an autumn dusk", quiet: "a quiet evening" };

function scene(k, id) {
  const W = 212, H = 236, sky = SKY[k], hills = HILLS[k];
  const cloud = (x, y, s, o = 0.85) => `<g class="hcw-drift" opacity="${o}"><ellipse cx="${x}" cy="${y}" rx="${18 * s}" ry="${7 * s}" fill="#fff"/><ellipse cx="${x - 9 * s}" cy="${y - 4 * s}" rx="${9 * s}" ry="${7 * s}" fill="#fff"/><ellipse cx="${x + 6 * s}" cy="${y - 6 * s}" rx="${10 * s}" ry="${8 * s}" fill="#fff"/></g>`;
  const glow = (x, y, r, a) => `<circle cx="${x}" cy="${y}" r="${r * 2.6}" fill="url(#gl-${id})" opacity="${a}"/>`;
  const leafy = (cols, trunk) => `<rect x="-3.5" y="-4" width="7" height="34" rx="2" fill="${trunk}"/>` +
    [[-14, -12, 15], [12, -16, 16], [0, -28, 15], [16, 0, 10], [-16, 4, 10]].map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${cols[i % cols.length]}"/>`).join("");
  const stars = (pts) => pts.map(([x, y], i) => `<circle class="hcw-twk" style="animation-delay:-${i * 0.6}s" cx="${x}" cy="${y}" r="1.3" fill="#fff"/>`).join("");
  let orb = "", tree = "", extra = "";
  if (k === "period") {
    orb = glow(152, 58, 14, 0.5) + `<circle cx="152" cy="58" r="15" fill="#F7F0DA" mask="url(#cr-${id})"/>` + stars([[40, 40], [70, 70], [120, 30], [185, 92], [30, 96], [100, 52]]);
    tree = `<g transform="translate(52,150)"><path d="M0 -40 L-16 -6 L-7 -6 L-20 18 L20 18 L7 -6 L16 -6Z" fill="#46635C"/><path d="M0 -40 L-8 -23 L8 -23Z M-11 -6 L-15 2 L-4 -2Z M10 -5 L15 2 L4 -2Z" fill="#fff"/><rect x="-3" y="18" width="6" height="10" fill="#6A4A35"/></g>` +
      `<g transform="translate(160,170)" stroke="#7A5E50" stroke-width="3" stroke-linecap="round" fill="none"><path d="M0 26 V-14 M0 2 L-14 -12 M0 -6 L12 -20 M-14 -12 L-20 -16 M12 -20 L18 -22 M0 -14 L-4 -24"/><path d="M-16 -14 l-5 -1 M14 -21 l5 0" stroke="#fff" stroke-width="2.4"/></g>`;
  } else if (k === "follicular") {
    orb = glow(54, 60, 14, 0.8) + `<circle cx="54" cy="60" r="14" fill="#FFF4C8"/>` + cloud(140, 50, 1) + cloud(80, 92, 0.7, 0.7);
    tree = `<g transform="translate(160,160)">${leafy(["#F6C3D5"], "#8B6143")}${[[-10, -24], [6, -30], [18, -12], [-20, -6], [4, -10], [-6, -2]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#E98AAE"/>`).join("")}</g>`;
    extra = `<g class="hcw-flutter"><path d="M72 120 q5 -5 10 0 q5 -5 10 0" stroke="#4A3527" stroke-width="1.6" fill="none"/></g><g class="hcw-flutter" style="animation-delay:-2s"><path d="M100 104 q4 -4 8 0 q4 -4 8 0" stroke="#4A3527" stroke-width="1.4" fill="none"/></g>` +
      [[30, 206], [56, 214], [92, 210], [128, 218], [190, 210], [70, 226], [150, 228]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="2.6" fill="${i % 2 ? "#fff" : "#F3A9C2"}"/>`).join("");
  } else if (k === "ovulation") {
    orb = glow(106, 66, 24, 1) + `<circle cx="106" cy="66" r="22" fill="#FFF3C9"/><circle cx="106" cy="66" r="22" fill="none" stroke="#FFE08A" stroke-width="3"/>` + cloud(40, 110, 0.8, 0.9) + cloud(178, 96, 0.7, 0.8);
    tree = `<g transform="translate(164,160)">${leafy(["#9CC886", "#86B873"], "#7E5A3E")}</g>`;
    extra = [[28, 204], [48, 214], [70, 206], [96, 216], [120, 208]].map(([x, y]) => `<g transform="translate(${x},${y})"><line x1="0" y1="0" x2="0" y2="18" stroke="#6E8E4E" stroke-width="2"/><circle r="6" fill="#F5C33B"/><circle r="2.6" fill="#7A4E26"/></g>`).join("") +
      `<g class="hcw-flutter"><text x="60" y="140" font-size="14">🦋</text></g>`;
  } else if (k === "quiet") {
    orb = glow(150, 60, 13, 0.55) + `<circle cx="150" cy="60" r="13" fill="#F7F0DA"/>` + stars([[40, 44], [80, 30], [110, 70], [190, 100], [26, 100]]);
    tree = `<g transform="translate(160,160)">${leafy(["#8DAE7E", "#7A9E6C"], "#6E4A33")}</g>`;
  } else {
    orb = glow(58, 126, 18, 0.8) + `<circle cx="58" cy="126" r="18" fill="${k === "late" ? "#FFD2B0" : "#FFE0B5"}"/>` + cloud(150, 54, 0.9, 0.55);
    tree = `<g transform="translate(160,160)">${leafy(["#E58B45", "#D7682F", "#EDB15B"], "#6E4A33")}</g>`;
    extra = `<g transform="translate(40,212)"><circle r="8" fill="#E8843E"/><rect x="-1.5" y="-12" width="3" height="5" fill="#6E8E4E"/></g>`;
  }
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><defs>
    <linearGradient id="sk-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset=".55" stop-color="${sky[1]}"/><stop offset="1" stop-color="${sky[2]}"/></linearGradient>
    <radialGradient id="gl-${id}"><stop offset="0" stop-color="#FFF6D8" stop-opacity=".95"/><stop offset="1" stop-color="#FFF6D8" stop-opacity="0"/></radialGradient>
    <mask id="cr-${id}"><rect width="${W}" height="${H}" fill="#fff"/><circle cx="160" cy="54" r="15" fill="#000"/></mask></defs>
    <rect width="${W}" height="${H}" fill="url(#sk-${id})"/>${orb}
    <path d="M-10 ${H} V170 Q40 140 100 160 T230 150 V${H}Z" fill="${hills[0]}"/>${tree}
    <path d="M-10 ${H} V196 Q60 176 120 192 T230 186 V${H}Z" fill="${hills[1]}"/>${extra}</svg>`;
}

export default function CycleWindow({ scene: k = "quiet" }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const f = FALL[k];
  const n = k === "period" ? 18 : 6;
  return (
    <div className="hcw-wall" role="img" aria-label={`a window: ${LABEL[k]}`}>
      <div className="hcw-rod" /><div className="hcw-curtain l" /><div className="hcw-curtain r" /><div className="hcw-tie l" /><div className="hcw-tie r" />
      <div className="hcw-winbox">
        <div className="hcw-win">
          <div dangerouslySetInnerHTML={{ __html: scene(k, id) }} />
          {f && <div className="hcw-fx">{Array.from({ length: n }, (_, i) => (
            <span key={i} className={"hcw-fall" + (f === "❄" ? " snow" : "")} style={{ left: `${(i * 41) % 100}%`, animationDuration: `${6 + (i % 4) * 1.4}s`, animationDelay: `-${i * 0.85}s`, fontSize: f === "❄" ? 8 + (i % 3) * 3 : 13 }}>{f}</span>))}</div>}
          {k === "period" && <div className="hcw-frost" />}
          <div className="hcw-glass" /><div className="hcw-mull v" /><div className="hcw-mull h" />
        </div>
      </div>
      <div className="hcw-sill"><div className="hcw-items">{SILL[k].map((e, i) => <span key={i} className={e === "☕" || e === "🍵" ? "hcw-steam" : e === "🕯" ? "hcw-flame" : ""}>{e}</span>)}</div></div>
      <div className="hcw-wallfoot" />
    </div>
  );
}
