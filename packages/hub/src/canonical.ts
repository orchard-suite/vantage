/**
 * JSON with every object's keys sorted: the same text for the same content,
 * whatever order the keys came in. Postgres stores jsonb keys in its own
 * order, so a value read back never stringifies like the one written.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));
}
