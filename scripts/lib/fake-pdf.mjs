/** A tiny PDF writer for tests: text placed at exact positions, in Helvetica — enough to build made-up statements
 *  in a bank's layout and push them through the real upload. pages = [[{ x, y, s, size? }]] */
export function makePdf(pages) {
  const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const objs = []; // index = object number - 1
  const add = (body) => { objs.push(body); return objs.length; };
  const catalog = add(null), tree = add(null), font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const kids = [];
  for (const items of pages) {
    const stream = items.map((i) => `BT /F1 ${i.size || 7} Tf 1 0 0 1 ${i.x} ${i.y} Tm (${esc(i.s)}) Tj ET`).join("\n");
    const content = add(`<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objs[tree - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n"; const offs = [];
  objs.forEach((b, i) => { offs.push(Buffer.byteLength(out, "latin1")); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** A made-up Faysal-style statement (invented names and numbers), January 2026. */
export function fakeFaysal({ holder = "SAM RIVERS" } = {}) {
  const t = (x, y, s) => ({ x, y, s });
  return makePdf([[
    t(242, 735, "Account Statement"), t(38, 714, "Statement Issuance Date:"), t(133, 714, "Feb 01, 2026"), t(384, 714, "Duration From:"), t(441, 714, "Jan 01, 2026"), t(496, 714, "To:"), t(510, 714, "Jan 31, 2026"),
    t(43, 689, "Title:"), t(107, 689, holder),
    t(61, 527, "Date"), t(189, 527, "Description"), t(335, 527, "Withdrawals"), t(423, 527, "Deposits"), t(505, 527, "Balance"),
    t(47, 504, "Jan 01, 2026"), t(107, 504, "Opening Balance"), t(530, 504, "100.00"),
    t(107, 482, "FUNDS RECEIVED FROM PAT LEE FAYSAL BANK A/C#"), t(47, 477, "Jan 02, 2026"), t(376, 477, "0.00"), t(439, 477, "5,000.00"), t(520, 477, "5,100.00"), t(107, 472, "*2390 VIA FAYSAL DIGITAL REF# 1"),
    t(107, 450, "DEBIT CARD PURCHASE AT GREEN LEAF CAFE, LAHORE,"), t(47, 445, "Jan 03, 2026"), t(362, 445, "1,200.00"), t(457, 445, "0.00"), t(520, 445, "3,900.00"), t(107, 440, "PAK REF # 2"),
    t(47, 420, "Jan 03, 2026"), t(107, 420, "ATM TRANSACTION FEE REF # 3"), t(368, 420, "20.00"), t(457, 420, "0.00"), t(520, 420, "3,880.00"),
    t(107, 398, "RAAST FUND TRANSFERRED TO " + holder), t(47, 393, "Jan 04, 2026"), t(358, 393, "800.00"), t(457, 393, "0.00"), t(520, 393, "3,080.00"), t(107, 388, "A/C# *4763 REF# 4"),
    t(47, 360, "Jan 05, 2026"), t(107, 360, "ATM CASH WITHDRAWAL"), t(362, 360, "1,000.00"), t(457, 360, "0.00"), t(520, 360, "2,080.00"),
    t(107, 330, "DEBIT CARD PURCHASE AT BLUE DOOR BOOKS, LAHORE,"), t(47, 325, "Jan 06, 2026"), t(362, 325, "480.00"), t(457, 325, "0.00"), t(520, 325, "1,600.00"),
    t(148, 50, "For further details, please visit your branch or call faysalbank"),
  ]]);
}
export const fakeOther = () => makePdf([[{ x: 60, y: 700, s: "Some Other Bank - monthly summary" }, { x: 60, y: 680, s: "nothing Duo knows how to read" }, { x: 60, y: 660, s: "line three" }, { x: 60, y: 640, s: "line four" }, { x: 60, y: 620, s: "line five" }, { x: 60, y: 600, s: "line six" }]]);
