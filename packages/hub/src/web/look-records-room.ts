/** The Records and standards room's own parts: a finding's row with its owner and acts, the form it opens, an edition's problems, and how a kind reads against its base. */
export const RECORDS_ROOM_CSS = `
.rr-finds{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:var(--r-l);overflow:hidden}
.rr-find{display:grid;grid-template-columns:84px minmax(0,1fr) minmax(120px,auto) auto;gap:4px 12px;align-items:center;padding:10px 14px;box-shadow:0 0 0 .5px var(--line)}
.rr-what{display:flex;flex-direction:column;gap:2px;min-width:0}
.rr-meta{color:var(--muted);font-size:var(--fs-s)}
.rr-owner{font-size:var(--fs-s);color:var(--ink2)}
.rr-acts{display:flex;gap:6px;justify-content:flex-end}
.rr-form{grid-column:2 / -1;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 0 2px}
.rr-form .field{flex:1 1 220px}
.rr-problems{margin:6px 0 0;padding-left:18px;color:var(--warn-ink);font-size:var(--fs-s)}
.rr-same{color:var(--muted)}
.rr-differs{color:var(--warn-ink)}
@media (max-width:720px){.rr-find{grid-template-columns:72px minmax(0,1fr)}.rr-owner,.rr-acts{grid-column:2}.rr-acts{justify-content:flex-start}}
`;
