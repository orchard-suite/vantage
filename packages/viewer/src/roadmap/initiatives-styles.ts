/**
 * The Initiatives look and the order sheet (VAN-3180, VAN-5063). They read
 * only the shared tokens. A line's parts are chips joined by a short rule,
 * each marked by how it stands; the legend is the same chips. A band's
 * lines share one grid, so they start and end together; a phone stacks
 * each line.
 */
export const IN_CSS = `
.in{padding:4px 24px 72px;min-width:0}
.in-legend{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 18px;padding:12px 0 2px}
.in-marks{display:flex;flex-wrap:wrap;gap:6px}
.in-marks .in-stop{cursor:default}
.in-group{display:inline-flex;align-items:center;gap:2px;padding:2px;border:1px solid var(--line2);border-radius:var(--r-m);font-size:var(--fs-xs)}
.in-group-l{padding:0 8px;color:var(--muted)}
.in-group-b{height:24px;padding:0 10px;border:0;border-radius:var(--r-s);background:none;color:var(--ink2);font:inherit;cursor:pointer}
.in-group-b[aria-pressed=true]{background:var(--sunken);color:var(--ink);font-weight:620}
.in-group-b:focus-visible{outline:2px solid var(--accent);outline-offset:1px}

.in-prog{margin-top:26px}
.in-prog-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px;padding-bottom:10px;border-bottom:1px solid var(--line2)}
.in-prog-head h2{margin:0;font-size:var(--fs-l);font-weight:680;letter-spacing:-.01em}
.in-prog-name{color:var(--ink);text-decoration:none}a.in-prog-name:hover{text-decoration:underline}
.in-prog-sub{color:var(--muted);font-size:var(--fs-s)}
.in-rows{display:grid;grid-template-columns:28px minmax(220px,320px) minmax(0,1fr) auto;column-gap:16px;margin:0;padding:0;list-style:none}
.in-row{grid-column:1/-1;display:grid;grid-template-columns:subgrid;align-items:center;padding:14px 8px 14px 0;border-bottom:1px solid var(--line)}
.in-row:hover{background:var(--hover)}
.in-row.open{background:var(--accent-soft)}
.in-num{align-self:start;padding-top:2px;font:590 var(--fs-s) var(--mono);color:var(--faint);text-align:right}
.in-row.ok .in-num{color:var(--ok-ink)}
.in-name{min-width:0}
.in-title{display:block;max-width:100%;padding:0;border:0;background:none;color:var(--ink);font:inherit;font-size:var(--fs-m);font-weight:620;line-height:1.3;text-align:left;cursor:pointer}
.in-title:hover{text-decoration:underline}
.in-title:focus-visible,.in-stop:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:var(--r-s)}
.in-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin-top:4px;font-size:var(--fs-xs)}
.in-from{color:var(--ink2);font-weight:620}
.in-meta a.rm-key{text-decoration:none}.in-meta a.rm-key:hover{color:var(--accent-ink)}
.in-standing{display:inline-flex;align-items:center;gap:6px;font-weight:620;color:var(--muted)}
.in-standing i{width:8px;height:8px;border-radius:var(--r-pill);background:var(--faint)}
.in-standing.ok{color:var(--ok-ink)}.in-standing.ok i{background:var(--ok-ink)}
.in-standing.warn{color:var(--warn-ink)}.in-standing.warn i{background:var(--warn-ink)}
.in-standing.bad{color:var(--bad-ink)}.in-standing.bad i{background:var(--bad-ink)}
.in-count{color:var(--ink2)}
.in-waits{margin:5px 0 0;color:var(--bad-ink);font-size:var(--fs-xs);line-height:1.4}

.in-track{min-width:0;padding:4px 0}
.in-stops{display:flex;flex-wrap:wrap;align-items:center;row-gap:6px}
.in-link{flex:none;width:12px;height:1px;background:var(--line2)}
.in-stop{display:inline-flex;align-items:center;max-width:24ch;min-height:24px;padding:2px 9px;border:1px solid var(--line2);border-radius:var(--r-pill);background:var(--panel);color:var(--ink2);font:inherit;font-size:var(--fs-xs);line-height:1.3;text-align:left;text-decoration:none;overflow-wrap:anywhere;cursor:pointer}
button.in-stop:not(:disabled):hover,a.in-stop:hover{border-color:var(--ink);color:var(--ink)}
button.in-stop:disabled{cursor:default}
.in-stop.done{border-color:transparent;background:var(--ok-bg);color:var(--ok-ink)}
.in-stop.in-live{border-color:var(--accent);background:var(--accent-soft);color:var(--accent-ink);font-weight:620}
.in-stop.in-first{border-color:var(--ink);color:var(--ink);font-weight:620}
.in-stop.in-paused{border-color:var(--warn-ink);background:var(--warn-bg);color:var(--warn-ink)}
.in-stop.in-blocked{border-style:dashed;border-color:var(--bad-ink);background:var(--bad-bg);color:var(--bad-ink)}
.in-more{padding:0 8px;color:var(--muted);font-size:var(--fs-xs);white-space:nowrap}

.in-end{display:flex;flex-direction:column;align-items:flex-end;gap:6px;min-width:120px}
.in-left{color:var(--ink2);font-size:var(--fs-s);white-space:nowrap}
.in-left small{color:var(--muted);font-size:var(--fs-xs)}
.in-end .sc-act{text-decoration:none;white-space:nowrap}

.in-open{grid-column:2/-1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px;margin-top:14px}
.in-col h3{margin:0 0 6px;color:var(--muted);font-size:var(--fs-xs);font-weight:650;letter-spacing:.06em;text-transform:uppercase}
.in-col ol,.in-col ul{margin:0;padding:0;list-style:none}
.in-col li{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:5px 0;border-top:1px solid var(--line);font-size:var(--fs-s);line-height:1.35}
.in-entry{min-width:0;color:var(--ink);text-decoration:none}a.in-entry:hover{text-decoration:underline}
.in-quiet{color:var(--muted)}
.in-shipped{max-height:420px;overflow:auto}
.in-earlier{padding:0;border:0;background:none;color:var(--accent-ink);font:inherit;font-weight:590;cursor:pointer}
.in-earlier:hover{text-decoration:underline}
.in-loose{margin:10px 0 0 44px;color:var(--muted);font-size:var(--fs-s)}
.in-none{margin:28px 0 0;color:var(--muted);font-size:var(--fs-s)}

.rm-sheet.in-start{gap:14px}
.rm-sheet .rm-start{align-self:flex-start;height:32px;padding:0 16px;font-size:var(--fs-s)}
.in-eyebrow{color:var(--accent-ink);font-size:var(--fs-xs);font-weight:650;letter-spacing:.06em;text-transform:uppercase}
.in-says{margin:0;color:var(--ink2);line-height:1.5}
.rm-sheet .in-seq{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:0;counter-reset:in}
.rm-sheet .in-seq li{display:flex;align-items:baseline;gap:10px;padding:7px 0;border-top:1px solid var(--line);counter-increment:in}
.rm-sheet .in-seq li::before{content:counter(in);min-width:18px;color:var(--faint);font:590 var(--fs-xs) var(--mono);text-align:right}
.rm-sheet .in-seq li.live .in-seq-name{color:var(--accent-ink)}
.in-seq-name{flex:1;min-width:0;line-height:1.35}
.rm-sheet .in-pick{margin:0 0 12px;padding:0;list-style:none}
.rm-sheet .in-pick button{display:flex;align-items:baseline;gap:10px;width:100%;padding:8px 0;border:0;border-top:1px solid var(--line);background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.rm-sheet .in-pick button:hover .in-seq-name,.rm-sheet .in-pick button:focus-visible .in-seq-name{color:var(--accent-ink)}
.in-note{margin:0;color:var(--muted);font-size:var(--fs-s)}
.in-foot{display:flex;flex-direction:column;align-items:flex-start;gap:10px;margin-top:4px}
.in-foot .sc-act{height:34px;padding:0 16px;font-size:var(--fs-s)}
.in-status{margin:0;color:var(--ink2);font-size:var(--fs-s);line-height:1.45}.in-status.bad{color:var(--bad-ink)}

@media (max-width: 900px){
  .in{padding:4px 14px 72px}
  .in-title{display:flex;align-items:center;min-height:44px}
  .in-meta a.rm-key,a.in-entry{display:inline-flex;align-items:center;min-height:24px}
  .in-stop{min-height:32px}
  .in-rows{grid-template-columns:24px minmax(0,1fr);column-gap:10px}
  .in-row{row-gap:8px;padding:12px 8px 12px 0}
  .in-track,.in-end{grid-column:2}
  .in-end{flex-direction:row;justify-content:space-between;align-items:center}
  .in-open{grid-template-columns:minmax(0,1fr);gap:14px}
  .in-col li{flex-wrap:wrap}
  .in-loose{margin-left:34px}
}
`;
