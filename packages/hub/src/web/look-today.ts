/**
 * Today's look (VAN-5044 point 1, VAN-5045): a written brief. The date in
 * small capitals, one sentence in the display serif whose numbers are
 * links, then sections each under a serif heading. The asks and the
 * questions for Sprout run the full width; programs and goals sit beside
 * agents and upkeep on a wide screen, and stack on a narrow one.
 */
export const TODAY_CSS = `
.td-page{display:flex;flex-direction:column;gap:34px;width:100%;max-width:1040px;margin:0 auto;padding:8px 0 48px}
.td-brief{display:flex;flex-direction:column;gap:14px;padding-bottom:26px;border-bottom:1px solid var(--line2)}
.td-top{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.td-date{margin:0;font:var(--w-medium) var(--fs-xs)/1.4 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--muted)}
.td-line{margin:0;max-width:16em;font:400 clamp(34px,5.2cqi,58px)/1.06 var(--display);letter-spacing:-.015em;color:var(--ink);text-wrap:balance}
.td-line a{color:inherit;text-decoration:underline;text-decoration-thickness:1px;text-decoration-color:var(--line2);text-underline-offset:6px}
.td-line a:hover{text-decoration-color:var(--ink)}
.td-line a[href="#goals"]{color:var(--accent-ink);text-decoration-color:var(--accent)}
.td-sec{min-width:0}
.td-sh{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;margin:0 0 10px;padding-bottom:10px;border-bottom:1px solid var(--line)}
.td-sn{font:400 var(--fs-2xl)/1.1 var(--display);color:var(--ink)}
.td-sc{font:400 var(--fs-xs)/1 var(--mono);color:var(--faint)}
.td-ss{font-size:var(--fs-s);color:var(--muted)}
.td-more{display:inline-flex;align-items:center;gap:3px;margin-left:auto;font-size:var(--fs-s);color:var(--muted);text-decoration:none}
.td-more:hover{color:var(--ink)}
.td-asks,.td-progs,.td-goals,.td-runs,.td-shipped{list-style:none;margin:0;padding:0}
.td-ask{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:start;gap:4px 12px;padding:14px 0;border-bottom:1px solid var(--line)}
.td-ask>svg{margin-top:3px}
.td-ab{display:flex;flex-direction:column;gap:4px;min-width:0}
.td-at{font:var(--w-medium) var(--fs-l)/1.35 var(--font);color:var(--ink);text-decoration:none;overflow-wrap:anywhere}
.td-at:hover{text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--line2)}
.td-answer{grid-column:2/-1;min-width:0;max-width:760px}
.td-acts{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px}
.td-askbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px 14px;border-radius:var(--r-l);box-shadow:inset 0 0 0 1px var(--line);background:var(--panel);color:var(--muted)}
.td-q{padding:6px 11px;border:0;border-radius:var(--r-pill);background:var(--sunken);color:var(--ink2);font:var(--fs-s)/1.3 var(--font);text-align:left;cursor:pointer}
.td-q:hover{background:var(--hover);color:var(--ink)}
.td-pair{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:34px 44px;align-items:start}
.td-col{display:flex;flex-direction:column;gap:34px;min-width:0}
.td-progs li{display:flex;flex-direction:column;gap:8px;padding:12px 0;border-bottom:1px solid var(--line)}
.td-ps{margin:0;font-size:var(--fs-m);line-height:1.5;color:var(--ink2)}
.td-ps a{font:400 var(--fs-xl)/1.2 var(--display);color:var(--ink);text-decoration:none}
.td-ps a:hover{text-decoration:underline;text-underline-offset:3px}
.td-grade{font-weight:var(--w-medium)}
.td-grade.ok{color:var(--ok-ink)}
.td-grade.warn{color:var(--warn-ink)}
.td-grade.bad{color:var(--bad-ink)}
.td-split{display:flex;flex-direction:column;gap:6px}
.td-bar{display:flex;gap:2px;height:6px;border-radius:var(--r-pill);overflow:hidden;background:var(--sunken)}
.td-bar i{display:block;min-width:3px}
.td-done{background:var(--ok-ink)}
.td-doing{background:var(--warn-ink)}
.td-todo{background:var(--line2)}
.td-parked{background:var(--faint)}
.td-key{font-size:var(--fs-xs);color:var(--muted);font-variant-numeric:tabular-nums}
.td-none{font-size:var(--fs-s);color:var(--faint)}
.td-goals li{display:grid;grid-template-columns:minmax(0,1fr) minmax(90px,38%) 3.2em 4.4em;align-items:center;gap:10px;padding:6px 0}
.td-goals a{font-size:var(--fs-m);color:var(--ink2);text-decoration:none;overflow-wrap:anywhere}
.td-goals a:hover{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
.td-gbar{position:relative;height:6px;border-radius:var(--r-pill);background:var(--sunken)}
.td-gbar i{position:absolute;inset:0 auto 0 0;border-radius:var(--r-pill);background:var(--ok-ink)}
.td-goals li.behind .td-gbar i{background:var(--warn-ink)}
.td-gbar b{position:absolute;top:-4px;bottom:-4px;width:1px;background:var(--ink2)}
.td-gp{font:400 var(--fs-l)/1 var(--display);color:var(--ink2);text-align:right;font-variant-numeric:lining-nums}
.td-goals li.behind .td-gp{color:var(--warn-ink)}
.td-behind{font:var(--w-medium) var(--fs-xs)/1 var(--font);color:var(--warn-ink)}
.td-runs li{display:grid;grid-template-columns:auto auto minmax(0,1fr) auto;align-items:baseline;gap:4px 8px;padding:9px 0;border-bottom:1px solid var(--line);font-size:var(--fs-s)}
.td-rs{font:var(--w-medium) var(--fs-xs)/1 var(--font);color:var(--muted)}
.td-rs.working{color:var(--accent-ink)}
.td-rs.finished{color:var(--ok-ink)}
.td-rs.failed{color:var(--bad-ink)}
.td-runs li[data-state=failed]>a{color:var(--bad-ink)}
.td-runs a{font-weight:var(--w-medium);color:var(--ink);text-decoration:none}
.td-runs a:hover{text-decoration:underline;text-underline-offset:3px}
.td-rt{color:var(--muted);overflow-wrap:anywhere}
.td-note{margin:8px 0 0;font-size:var(--fs-s);color:var(--muted)}
.td-note a{color:var(--ink2)}
.td-sec .ib-batches{margin:2px 0 0}
.td-shipped{columns:3 240px;column-gap:28px}
.td-shipped li{display:flex;align-items:baseline;gap:8px;break-inside:avoid;padding:7px 0;border-bottom:1px solid var(--line);font-size:var(--fs-s)}
.td-shipped li>svg{flex:none;color:var(--ok-ink);align-self:center}
.td-shipped li>a:last-child{color:var(--ink2);text-decoration:none;overflow-wrap:anywhere}
.td-shipped li>a:last-child:hover{color:var(--ink);text-decoration:underline}
.td-arrange{position:relative;font-size:var(--fs-s);color:var(--muted)}
.td-arrange summary{display:inline-flex;align-items:center;gap:5px;min-height:28px;cursor:pointer;list-style:none}
.td-arrange summary::-webkit-details-marker{display:none}
.td-arrange summary:hover{color:var(--ink)}
.td-arrange ol{position:absolute;right:0;top:100%;z-index:5;min-width:240px;margin:6px 0 0;padding:6px;list-style:none;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow3)}
.td-arrange li{display:flex;align-items:center;gap:2px;padding:2px 4px}
.td-arrange label{flex:1;display:flex;align-items:center;gap:8px;min-height:30px;color:var(--ink)}
.td-arrange li[data-shown=false] label{color:var(--faint)}
.td-up{transform:rotate(180deg)}
@container main (max-width:899px){
.td-pair{grid-template-columns:minmax(0,1fr)}
}
@container main (max-width:599px){
.td-page{gap:28px}
.td-ask{grid-template-columns:auto minmax(0,1fr)}
.td-acts{grid-column:2;justify-content:flex-start}
.td-answer{grid-column:1/-1}
.td-acts .btn,.td-q,.td-arrange summary{min-height:44px}
.td-more,.td-runs a,.td-shipped li>a,.td-goals a{display:inline-flex;align-items:center;min-height:24px}
.td-at{padding:3px 0}
.td-goals li{grid-template-columns:minmax(0,1fr) 3.2em;row-gap:4px}
.td-gbar{grid-column:1/-1;grid-row:2}
.td-behind{grid-column:1;grid-row:3}
.td-runs li{grid-template-columns:auto minmax(0,1fr) auto}
.td-rt{grid-column:2/-1}
}
`;
