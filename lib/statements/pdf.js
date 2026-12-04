/** A statement PDF → positioned text, read on this device (the file is never uploaded or kept).
 *  Throws { code: 'password' } for a locked file (ask, then call again with the password) and
 *  { code: 'empty' } for a scan with no text in it. */
let lib = null;
async function pdfjs() {
  if (lib) return lib;
  lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (!lib.GlobalWorkerOptions.workerPort) {
    lib.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  }
  return lib;
}
export async function readPdf(file, password) {
  const L = await pdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  let doc;
  try {
    doc = await L.getDocument({ data, password: password || undefined, isEvalSupported: false, disableFontFace: true }).promise;
  } catch (e) {
    if (e?.name === "PasswordException") throw Object.assign(new Error(password ? "that password didn't open it" : "this file is locked"), { code: "password", wrong: !!password });
    throw Object.assign(new Error("this doesn't open as a PDF"), { code: "bad" });
  }
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    pages.push(tc.items.filter((i) => i.str && i.str.trim()).map((i) => ({ x: i.transform[4], y: i.transform[5], w: i.width, s: i.str })));
  }
  await doc.destroy();
  if (!pages.some((p) => p.length > 5)) throw Object.assign(new Error("there's no text in this file — it may be a scan"), { code: "empty" });
  return pages;
}
