"use client";
import { useEffect } from "react";

/** The page the service worker shows for a page it has no copy of. It is the only page that reloads by itself when
 *  the signal is back (next.config.mjs: reloadOnOnline is off, so a half-typed sheet elsewhere is never lost). */
export default function Offline() {
  useEffect(() => {
    const back = () => location.reload();
    addEventListener("online", back); return () => removeEventListener("online", back);
  }, []);
  return (
    <div className="center-page"><div className="paper">
      <div className="we">🌙</div><h1>no signal</h1>
      <p>Duo will pick up where you left off the moment you're back online. Adds you made offline are queued and will send themselves.</p>
      <button className="ghost-btn" onClick={() => location.reload()}>try again</button>
    </div></div>
  );
}
