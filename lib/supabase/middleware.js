import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import { safeNext } from "@/lib/format";

const PUBLIC = [/^\/$/, /^\/login/, /^\/auth\//, /^\/join\//, /^\/api\//, /^\/manifest\.json$/, /^\/icons\//, /^\/sw\.js$/, /^\/swe-worker/, /^\/offline$/];
const isPublic = (p) => PUBLIC.some((re) => re.test(p));

export async function updateSession(request) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookieOptions: { name: "sb-duo-auth" },
      cookies: {
        getAll() { return request.cookies.getAll(); },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );

  // refreshes the session cookie if needed — do not remove. getClaims checks the token's signature right here (the
  // project signs with ES256 keys, fetched once) instead of asking the Auth server on every tab click (~0.1–0.3 s each,
  // 8 Dec). With a key it can't check locally it asks the server itself, as getUser did. The layout still runs getUser.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ? data.claims : null;
  const path = request.nextUrl.pathname;

  if (!user && !isPublic(path)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", safeNext(path + request.nextUrl.search)); // keep ?a=… so the link still works after signing in
    return NextResponse.redirect(url);
  }
  if (user && path.startsWith("/login")) {
    // already signed in: honour a safe `next` (the join flow sends /onboarding), never an external one
    // built as a URL, not set as a pathname: a `next` with ?query or #hash would otherwise be escaped into a 404
    return NextResponse.redirect(new URL(safeNext(request.nextUrl.searchParams.get("next")), request.url));
  }
  return response;
}
