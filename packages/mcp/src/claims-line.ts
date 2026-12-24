/**
 * What is claimed in a program's work, for the session hook (VAN-5023). A
 * session that shapes or plans in a program's repository reads, before
 * anything else, each held open item of the program's kinds, who holds
 * it, and the records it follows, so it never designs against a direction
 * another session already set. One bounded read, keyed on live claims.
 */

/** At most this many items are named; the rest are counted, with the read that lists them. */
export const CLAIMS_MAX = 10;

export interface ClaimRow {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly workspace: string;
  readonly holders: readonly string[];
  readonly columns?: { readonly decision?: string };
}

/** The query that names a kind's claimed open items. */
export const claimedQuery = (kinds: readonly string[]): string => `kind: ${kinds.join(',')} state: open -holder: none`;

/** The whole read the hub runs for the hook: the claimed open items, newest first, with the records each follows. */
export const claimsRead = (kinds: readonly string[]): string => `${claimedQuery(kinds)} sort: updated columns: decision limit: ${CLAIMS_MAX}`;

/** The lines the hook says from that read: none when nothing is claimed or no kind is named. */
export function claimsLines(hub: string, kinds: readonly string[], found: { readonly rows: readonly ClaimRow[]; readonly total: number }): string[] {
  const { rows, total } = found;
  if (kinds.length === 0 || rows.length === 0) return [];
  const query = claimedQuery(kinds);
  const base = hub.replace(/\/+$/, '');
  const out = [`In flight in ${kinds.join(', ')}: ${total} claimed. Read each one's records before you shape, plan, or build near it.`];
  for (const r of rows) {
    const records = r.columns?.decision && r.columns.decision !== 'none' ? `; follows ${r.columns.decision}` : '';
    out.push(`- ${r.key} ${r.state}, held by ${r.holders.join(', ')}: ${r.title}${records} ${base}/w/${r.workspace}/work/${r.key}`);
  }
  if (total > rows.length) out.push(`- and ${total - rows.length} more: vantage_outline "?${query}"`);
  return out;
}
