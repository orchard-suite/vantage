/**
 * Today's look (VAN-5044 point 1, VAN-5045): a written brief. The date in
 * small capitals, one sentence in the display serif whose numbers are
 * links, then sections each under a serif heading. The asks and the
 * questions for Sprout run the full width; programs and goals sit beside
 * agents and upkeep on a wide screen, and stack on a narrow one. Your day
 * (VAN-5052) tells the day in chapters: a time column, then serif prose,
 * with a card for each conversation and lists that open in place.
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
.td-arrows{display:inline-flex;gap:2px;margin-left:auto}
.td-arrow{display:inline-grid;place-items:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--r-pill);background:none;color:var(--muted);cursor:pointer}
.td-arrow:hover:not(:disabled){background:var(--hover);color:var(--ink)}
.td-arrow:disabled{color:var(--line2);cursor:default}
.td-story{margin-top:2px}
.td-ch{display:grid;grid-template-columns:118px minmax(0,1fr);gap:22px;padding:20px 0;border-bottom:1px solid var(--line)}
.td-story>.td-ch:last-of-type{border-bottom:0}
.td-when{padding-top:5px;font:400 var(--fs-s)/1.5 var(--mono);color:var(--muted)}
.td-when b{display:block;margin-bottom:2px;font:var(--w-medium) var(--fs-xs)/1.4 var(--font);text-transform:uppercase;letter-spacing:var(--caps-track);color:var(--faint)}
.td-ch.talk .td-when b{color:var(--ink2)}
.td-p{max-width:36em;margin:0;font:400 23px/1.42 var(--display);font-variant-numeric:lining-nums;color:var(--ink2);text-wrap:pretty}
.td-p strong{font-weight:400;color:var(--ink)}
.td-quiet{color:var(--muted)}
.td-op{color:var(--ink);text-decoration:underline;text-decoration-thickness:1px;text-decoration-color:var(--line2);text-underline-offset:5px;cursor:pointer}
.td-op:hover{text-decoration-color:var(--ink)}
.td-op:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:var(--r-xs)}
.td-op[aria-expanded=true]{text-decoration-color:var(--accent)}
.td-dk{margin:0 1px;padding:1px 6px;border-radius:var(--r-xs);background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line2);font:500 .62em/1.4 var(--mono);color:var(--ink2);vertical-align:.18em}
.td-mtg{display:flex;flex-direction:column;gap:6px;margin-top:12px}
.td-p+.td-mtg{margin-top:14px}
.td-m{position:relative;display:grid;grid-template-columns:52px minmax(0,1fr) auto;align-items:center;gap:12px;padding:8px 12px;border-radius:var(--r-m);background:var(--panel);box-shadow:var(--shadow),inset 0 0 0 1px var(--line)}
.td-mt{font:400 var(--fs-s)/1.2 var(--mono);color:var(--faint)}
.td-mn{min-width:0;font:var(--w-medium) var(--fs-l)/1.35 var(--font);color:var(--ink);overflow-wrap:break-word;text-wrap:pretty}
.td-mn>a{color:inherit;text-decoration:none}
.td-mn>a::after{content:'';position:absolute;inset:0;border-radius:var(--r-m)}
.td-tx{position:relative;z-index:1}
.td-mn>a:hover{text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--line2)}
.td-mn small{display:block;font:400 var(--fs-s)/1.35 var(--font);color:var(--muted)}
.td-mtm{display:none}
.td-just{display:inline-flex;align-items:center;height:20px;margin-left:8px;padding:0 8px;border-radius:var(--r-pill);background:var(--accent-soft);color:var(--accent-ink);font:var(--w-medium) var(--fs-xs)/1 var(--font);vertical-align:middle}
.td-tx{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border:0;border-radius:var(--r-pill);font:var(--w-medium) var(--fs-s)/1 var(--font);white-space:nowrap}
.td-tx.ready{background:var(--ok-bg);color:var(--ok-ink);box-shadow:inset 0 0 0 1px var(--ok-line);cursor:pointer}
.td-tx.ready:hover{box-shadow:inset 0 0 0 1px var(--ok-ink)}
.td-tx.waiting{background:var(--panel);color:var(--ink2);box-shadow:inset 0 0 0 1px var(--line2)}
.td-tx.none{padding:0;color:var(--faint);font-weight:400}
.td-during{margin:10px 0 0;font-size:var(--fs-m);color:var(--muted)}
.td-during .td-op{color:var(--ink2);text-underline-offset:3px}
.td-fold{display:grid;grid-template-rows:0fr;transition:grid-template-rows var(--d-3) var(--ease)}
.td-fold.open{grid-template-rows:1fr}
.td-fold>div{overflow:hidden}
.td-fold ul{list-style:none;margin:12px 0 0;padding:4px 0 4px 14px;border-left:2px solid var(--accent-soft)}
.td-fold li{display:grid;grid-template-columns:44px minmax(0,1fr);gap:8px;padding:3px 0;font-size:var(--fs-m)}
.td-ft{font:400 var(--fs-s)/1.5 var(--mono);color:var(--faint)}
.td-fl{min-width:0;overflow-wrap:anywhere;color:var(--ink2)}
.td-fl a{color:inherit;text-decoration:none}
.td-fl a:hover{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
.td-by{color:var(--muted)}
.td-now{display:grid;grid-template-columns:118px minmax(0,1fr);gap:22px;align-items:center;padding:18px 0}
.td-now span{font:400 var(--fs-s)/1 var(--mono);color:var(--accent-ink)}
.td-now i{height:2px;border-radius:var(--r-pill);background:linear-gradient(90deg,var(--accent),var(--accent) 30%,transparent)}
.td-reader{width:min(720px,calc(100vw - 32px));max-height:min(80vh,860px);padding:0;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel);color:var(--ink);box-shadow:var(--shadow3)}
.td-reader::backdrop{background:var(--scrim)}
.td-rd{display:flex;flex-direction:column;max-height:inherit}
.td-rh{display:flex;align-items:flex-start;gap:12px;padding:18px 20px 14px;border-bottom:1px solid var(--line)}
.td-rh>div{flex:1;min-width:0}
.td-rk{margin:0 0 4px;font:var(--w-medium) var(--fs-xs)/1.4 var(--font);text-transform:uppercase;letter-spacing:var(--caps-track);color:var(--faint)}
.td-rh h3{margin:0;font:400 var(--fs-2xl)/1.15 var(--display);overflow-wrap:anywhere}
.td-open{display:inline-flex;align-items:center;gap:5px;min-height:30px;padding:0 10px;border-radius:var(--r-pill);box-shadow:inset 0 0 0 1px var(--line2);font-size:var(--fs-s);color:var(--ink2);text-decoration:none;white-space:nowrap}
.td-open:hover{color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink2)}
.td-x{display:inline-grid;place-items:center;width:30px;height:30px;padding:0;border:0;border-radius:var(--r-pill);background:none;color:var(--muted);cursor:pointer}
.td-x:hover{background:var(--hover);color:var(--ink)}
.td-rb{overflow:auto;padding:6px 20px 20px}
.td-lines{list-style:none;margin:0;padding:0}
.td-lines li{display:grid;grid-template-columns:64px minmax(0,1fr);gap:12px;padding:9px 0;border-bottom:1px solid var(--line);font-size:var(--fs-m);line-height:1.5;color:var(--ink2)}
.td-lines li:last-child{border-bottom:0}
.td-lt{font:400 var(--fs-s)/1.7 var(--mono);color:var(--faint)}
.td-lines b{display:block;font-weight:var(--w-medium);color:var(--ink)}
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
.td-ch,.td-now{grid-template-columns:minmax(0,1fr);gap:6px}
.td-when{display:flex;gap:8px;align-items:baseline;padding-top:0;font-size:12px}
.td-when b{display:inline;margin:0;font-size:12px}
.td-p{font-size:20px}
.td-m{grid-template-columns:minmax(0,1fr);gap:8px;padding:10px 12px}
.td-mt{display:none}
.td-mtm{display:inline}
.td-just{display:flex;width:fit-content;margin:5px 0 3px;font-size:12px}
.td-tx{justify-self:start;height:36px}
.td-tx.none{height:auto}
.td-tx.ready::after{content:'';position:absolute;inset:-4px}
.td-open,.td-arrow,.td-x{min-height:44px}
.td-arrow,.td-x{width:44px}
.td-op{padding:6px 0;line-height:inherit}
.td-day .td-ss{order:3;flex-basis:100%}
.td-rh{flex-wrap:wrap}
.td-rh>div{flex-basis:calc(100% - 56px)}
.td-open{order:3}
.td-mn>a{display:inline-block;padding:2px 0}
.td-ft,.td-dk{font-size:12px}
.td-lines li{grid-template-columns:minmax(0,1fr);gap:2px}
}
`;
