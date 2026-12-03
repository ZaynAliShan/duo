/** Every row of a query, fetched in pages. The API hands back at most 1,000 rows per request, so a page that
 *  adds things up (Spending) must keep asking until a short page comes back — otherwise a busy year would
 *  quietly lose its oldest or newest entries. `build` returns a fresh, fully ordered query each time. */
export async function fetchAll(build, size = 1000) {
  const out = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await build().range(from, from + size - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < size) return out;
  }
}
