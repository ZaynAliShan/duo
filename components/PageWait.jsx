"use client";
import { useEffect, useState } from "react";

/** The first visit on this device (nothing remembered yet): nothing for 0.3 s — a quick load just appears — then
 *  soft shapes breathe where the page will be (mockups/loading, option 2). Still under "reduce motion". */
export default function PageWait({ what = "this page", cards = 3 }) {
  const [show, setShow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setShow(true), 300); return () => clearTimeout(t); }, []);
  if (!show) return null;
  return (
    <div className="pw" aria-busy="true" aria-label={`opening ${what}`}>
      {Array.from({ length: cards }, (_, i) => (
        <div className="pw-card" key={i}>
          <i className="bl" style={{ width: "36%", height: 11 }} />
          <i className="bl" style={{ width: "58%", height: 26, marginTop: 12 }} />
          <i className="bl" style={{ width: "86%", height: 11, marginTop: 14 }} />
          <i className="bl" style={{ width: "62%", height: 11, marginTop: 8 }} />
        </div>
      ))}
    </div>
  );
}
