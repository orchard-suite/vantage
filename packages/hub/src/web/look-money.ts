/** The Money room's own parts: the month's total with its four sources, the budget meters, and the runs with no cost. */
export const MONEY_CSS = `
.mn-total{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:16px 18px;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow)}
.mn-total>b{font:var(--w-strong) var(--fs-3xl)/1.1 var(--font);font-variant-numeric:tabular-nums}
.mn-total>p{margin:0;color:var(--muted);font-size:var(--fs-s)}
.mn-split{display:flex;width:100%;height:10px;border-radius:var(--r-2xs);overflow:hidden;background:var(--sunken)}
.mn-split i{display:block;height:100%}
.mn-s-agents{background:var(--path-violet)}
.mn-s-jobs{background:var(--path-amber)}
.mn-s-sprout{background:var(--path-teal)}
.mn-s-model{background:var(--path-blue)}
.mn-srcs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.mn-src{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:2px 8px;align-items:baseline;padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);color:var(--ink);text-decoration:none}
.mn-src:hover{background:var(--raise)}
.mn-src .mn-key{width:8px;height:8px;border-radius:var(--r-2xs);align-self:center}
.mn-src>span:last-of-type{font-variant-numeric:tabular-nums;font-weight:var(--w-strong)}
.mn-src small{grid-column:1/-1;color:var(--muted);font-size:var(--fs-xs);line-height:1.4}
.mn-groups{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 24px;padding:0 16px 12px}
.mn-group h3{margin:10px 0 2px;font-size:var(--fs-m);font-weight:var(--w-strong);display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
.mn-group h3 a{font-size:var(--fs-s);font-weight:400}
.mn-group>p{margin:0 0 6px;color:var(--muted);font-size:var(--fs-s)}
.mn-meters{list-style:none;margin:0;padding:0}
.mn-meters li{display:grid;grid-template-columns:minmax(0,1fr) minmax(80px,140px);gap:2px 12px;align-items:center;padding:8px 0;border-top:1px solid var(--line);font-size:var(--fs-s)}
.mn-meters li>span:first-child{overflow-wrap:anywhere}
.mn-meters small{display:block;color:var(--muted);font-size:var(--fs-s)}
.mn-meters .mn-used{grid-column:1/-1;color:var(--ink2);font-variant-numeric:tabular-nums}
.mn-bar{height:6px;border-radius:var(--r-pill);background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line);overflow:hidden}
.mn-bar i{display:block;height:100%;background:var(--ok-ink)}
.mn-meters li.warn .mn-bar i{background:var(--warn-ink)}
.mn-meters li.bad .mn-bar i{background:var(--bad-ink)}
.mn-meters li.bad .mn-used{color:var(--bad-ink)}
.mn-none{margin:0;padding:8px 0;border-top:1px solid var(--line);color:var(--muted);font-size:var(--fs-s)}
.mn-defects{list-style:none;margin:0;padding:0 16px 8px}
.mn-defects li{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:2px 12px;align-items:center;padding:10px 0;border-top:1px solid var(--line);font-size:var(--fs-s)}
.mn-defects li small{display:block;color:var(--muted);font-size:var(--fs-s)}
.mn-defects .hl-num{white-space:nowrap}
.mn-part{scroll-margin-top:72px}
@media (max-width:900px){.mn-srcs{grid-template-columns:repeat(2,minmax(0,1fr))}.mn-groups{grid-template-columns:1fr}}
@media (max-width:720px){.mn-defects li{grid-template-columns:auto minmax(0,1fr)}.mn-defects .hl-num{grid-column:2;text-align:left}}
`;
