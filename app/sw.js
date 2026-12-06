import { defaultCache } from "@serwist/next/worker";
import { Serwist } from "serwist";

// the build's own list (its URLs carry content hashes) — read once: the build tool replaces exactly one mention
const manifest = self.__SW_MANIFEST || [];
// the "no signal" page must be in the precache, or the fallback below has nothing to serve. Its revision follows the
// build (a short hash of the manifest), so a new deploy fetches the new page with the new build's scripts.
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

const serwist = new Serwist({
  precacheEntries: [...manifest, { url: "/offline", revision: hash(JSON.stringify(manifest)) }],
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: defaultCache,
  fallbacks: { entries: [{ url: "/offline", matcher({ request }) { return request.destination === "document"; } }] },
});

serwist.addEventListeners();
