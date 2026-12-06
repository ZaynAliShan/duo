"use client";
import { useEffect, useRef, useState } from "react";

/** A number that counts up from 0 when it first shows, and from where it was when it changes. `f` formats it.
 *  Still under "reduce motion". Used on Goals (the ring, the jars) and Accounts (the totals, the front card). */
export default function CountUp({ n, f = (x) => Math.round(x), ms = 1100, delay = 0 }) {
  const [v, setV] = useState(0);
  const at = useRef(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { at.current = n; setV(n); return; }
    const a = at.current; let raf, t0;
    const step = (t) => {
      t0 ??= t;
      const k = Math.min(1, Math.max(0, (t - t0 - delay) / ms)), x = a + (n - a) * (1 - Math.pow(1 - k, 3));
      at.current = x; setV(x);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  return <>{f(v)}</>;
}
