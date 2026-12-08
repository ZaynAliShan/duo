"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

/** A thin line across the top while the next page is on its way — on every page, the public ones too
 *  (Zain, 8 Dec: "I clicked and nothing happened, then oh, it's happening"). It starts on a click on any link to
 *  another page of Duo, or when code calls navStart() before router.push/replace; it ends when the address changes.
 *  It only shows after 120 ms, so a tab that opens at once never flickers. */
let kick = null;
export function navStart() { kick?.(); }

const SHOW_AFTER = 120, GIVE_UP = 15000;

export default function NavProgress() {
  const pathname = usePathname();
  const [state, setState] = useState("idle"); // idle · wait (started, not shown yet) · run · done
  const timers = useRef([]);
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  const later = (fn, ms) => timers.current.push(setTimeout(fn, ms));

  useEffect(() => {
    kick = () => {
      clear(); setState("wait");
      later(() => setState((s) => (s === "wait" ? "run" : s)), SHOW_AFTER);
      later(() => setState("idle"), GIVE_UP); // a navigation that never lands (same page, offline) doesn't leave it running
    };
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest?.("a[href]");
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // same page, or a #hash on it
      kick();
    };
    document.addEventListener("click", onClick, true);
    return () => { document.removeEventListener("click", onClick, true); kick = null; clear(); };
  }, []);

  // the new page is here
  useEffect(() => {
    setState((s) => {
      if (s === "idle") return s;
      clear();
      if (s === "wait") return "idle"; // fast enough: never shown
      later(() => setState("idle"), 320);
      return "done";
    });
  }, [pathname]);

  if (state === "idle" || state === "wait") return null;
  return <div className={"nav-progress" + (state === "done" ? " done" : "")} role="progressbar" aria-label="opening the page" aria-busy={state === "run"} />;
}
