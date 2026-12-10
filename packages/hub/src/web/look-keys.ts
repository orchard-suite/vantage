/** The Keys and secrets room's own parts: the default end with its preview, and each credential as a row with its end. */
export const KEYS_CSS = `
.ky .vtabs-at{margin:4px 0 14px}
.ky-policy{border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);padding:14px 16px;display:flex;flex-direction:column;gap:10px}
.ky-policy.warn{box-shadow:var(--shadow),inset 3px 0 0 var(--warn-ink)}
.ky-policy p{margin:0;font-size:var(--fs-m)}
.ky-policy p .warn{color:var(--warn-ink)}
.ky-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:var(--fs-s)}
.ky-row .field{width:auto;min-width:140px}
.ky-check{display:inline-flex;gap:6px;align-items:center;color:var(--ink2)}
.ky-plan{border:1px solid var(--line2);border-radius:var(--r-m);background:var(--accent-soft);padding:12px 14px;display:flex;flex-direction:column;gap:8px;font-size:var(--fs-s)}
.ky-plan ul{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px}
.ky-acts{display:flex;flex-wrap:wrap;gap:8px}
.ky-list{list-style:none;margin:0;padding:0;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);overflow:hidden}
.ky-token,.ky-secret{display:grid;gap:12px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--line)}
.ky-token{grid-template-columns:minmax(180px,1.2fr) minmax(180px,1.3fr) 120px minmax(200px,1fr) auto}
.ky-secret{grid-template-columns:minmax(180px,1fr) minmax(200px,1.6fr) auto}
.ky-token:last-child,.ky-secret:last-child{border-bottom:0}
.ky-who{display:flex;flex-direction:column;min-width:0}
.ky-who b{font-size:var(--fs-m);overflow-wrap:anywhere}
.ky-who small,.ky-facts small,.ky-seen{color:var(--muted);font-size:var(--fs-xs);overflow-wrap:anywhere}
.ky-facts{display:flex;flex-direction:column;gap:2px;min-width:0}
.ky-facts small.warn{color:var(--warn-ink)}
.ky-end{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.ky-model{display:flex;flex-wrap:wrap;gap:10px;align-items:center;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);padding:12px 16px;font-size:var(--fs-s);color:var(--ink2)}
.ky-faults{margin:0;padding:10px 14px 10px 30px;border-radius:var(--r-m);background:var(--bad-bg);color:var(--bad-ink);font-size:var(--fs-s)}
@container main (max-width:900px){
  .ky-token,.ky-secret{grid-template-columns:minmax(0,1fr) auto}
  .ky-token .ky-facts,.ky-token .ky-seen,.ky-token .ky-end,.ky-secret .ky-facts{grid-column:1 / -1}
}
`;
