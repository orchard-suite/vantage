/** The timesheet page (app/src/views/time.tsx): the week's grid by charge line, the suggestions, adding time, and a month's calendar. It reuses the Runs tab's bar and boxes. */
export const TIME_CSS = `
.ts>.phead{padding-bottom:0;border-bottom:0}
.ts .phead .pacts{gap:12px}
.ts-nav{display:inline-flex;gap:6px}
.ts-short{color:var(--warn-ink);font-weight:590}
.ts-box{padding:0;overflow:hidden}
.ts-scroll{overflow-x:auto}
.ts-grid{width:100%;border-collapse:collapse;font-size:var(--fs-s);font-variant-numeric:tabular-nums}
.ts-grid th,.ts-grid td{padding:7px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle;white-space:nowrap}
.ts-grid thead th{color:var(--muted);font-size:var(--fs-xs);font-weight:510;background:var(--sunken)}
.ts-grid th.n span{display:block;font-weight:510}
.ts-grid th.n b{display:block;color:var(--ink);font-size:var(--fs-s)}
.ts-grid th.today b{color:var(--accent-ink)}
.ts-grid .n{text-align:right;width:58px}
.ts-grid td small{display:block;color:var(--muted);font-size:var(--fs-xs)}
.ts-grid .short{background:var(--warn-bg)}
.ts-grid tfoot .short{color:var(--warn-ink)}
.ts-line td{background:var(--panel)}
.ts-line td.n{font-weight:590}
.ts-line .ts-p{white-space:normal;min-width:180px}
.ts-line .ts-p b{font-weight:590}
.ts-task,.ts-ids{display:block;font-weight:400;color:var(--muted);font-size:var(--fs-xs)}
.ts-pick{margin-left:6px;padding:1px 6px;border-radius:var(--r-pill);background:var(--warn-bg);color:var(--warn-ink);font-size:var(--fs-xs);font-weight:510}
.ts-entry td{color:var(--ink)}
.ts-entry .ts-name{padding-left:22px;white-space:normal}
.ts-t{color:var(--muted)}
.ts-t em{font-style:normal}
.ts-in{width:52px;height:28px;padding:0 6px;border:1px solid var(--line);border-radius:var(--r-s);background:var(--panel);color:var(--ink);font:inherit;text-align:right}
.ts-in:focus{outline:2px solid var(--accent);outline-offset:-1px;border-color:transparent}
.ts-grid .short .ts-in{background:var(--panel)}
.ts-sum td,.ts-exp td{font-weight:590}
.ts-exp td{color:var(--muted);font-weight:510;border-bottom:0}
.ts-plan{color:var(--muted)}
.ts-none{color:var(--muted);text-align:center;padding:18px}
.ts-bh{display:flex;align-items:center;justify-content:space-between;gap:8px}
.ts-bh h2{margin:0}
.ts-sug{list-style:none;margin:8px 0 0;padding:0}
.ts-sug li{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--line)}
.ts-sug li:last-child{border-bottom:0}
.ts-sd{width:150px;color:var(--muted);font-size:var(--fs-s)}
.ts-sug .ts-t{flex:1;min-width:120px;color:var(--ink)}
.ts-why{color:var(--muted);font-size:var(--fs-xs)}
.ts-add{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ts-add .field{width:160px}
.ts-add .ts-h{width:80px}
.ts-status .ts-st{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px}
.ts-status .ts-st b{font-weight:590}
.ts-reason,.ts-ref{color:var(--muted);font-size:var(--fs-s)}
.ts-status.st-rejected{border-color:var(--warn-line);background:var(--warn-bg)}
.ts-status.st-rejected .ts-reason{color:var(--warn-ink)}
.ts-status.st-approved,.ts-status.st-accepted{border-color:var(--ok-line)}
.ts-status.st-approved b,.ts-status.st-accepted b{color:var(--ok-ink)}
.ts-hist{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:4px 16px;color:var(--muted);font-size:var(--fs-xs)}
.ts-hist .st-rejected{color:var(--warn-ink)}
.ts-say{margin:10px 0 0;color:var(--warn-ink)}
.ts-pr{grid-template-columns:minmax(80px,180px) minmax(0,1fr) 64px}
.ts-pr .t i{background:var(--accent)}
.ts-cal{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}
.ts-cal-h{color:var(--muted);font-size:var(--fs-xs);text-align:center}
.ts-cal-d{display:flex;flex-direction:column;min-height:58px;padding:6px 8px;border-radius:var(--r-m);background:var(--sunken);color:var(--ink);text-decoration:none}
.ts-cal-d span{color:var(--muted);font-size:var(--fs-xs)}
.ts-cal-d b{font-size:var(--fs-m);font-variant-numeric:tabular-nums}
.ts-cal-d small{color:var(--warn-ink);font-size:var(--fs-xs)}
.ts-cal-d.short{background:var(--warn-bg)}
.ts-cal-d.today{outline:2px solid var(--accent);outline-offset:-2px}
.ts-cal-d:hover{background:var(--accent-soft)}
@container main (max-width:720px){.ts-grid td:first-child,.ts-grid th:first-child{position:sticky;left:0;z-index:1;background:var(--panel);min-width:132px;max-width:132px;box-shadow:1px 0 0 var(--line)}.ts-grid thead th:first-child{background:var(--sunken)}.ts-entry .ts-name{padding-left:10px}.ts-sd{width:auto}.ts-add .field{width:100%}.ts-cal-d{min-height:44px;padding:4px}}
@media (max-width:640px){.ts .psub:not(.whole)>span:first-child{display:none}.ts .psub:not(.whole)>span:nth-child(2)::before{content:none}.ts-status .ts-bh{flex-wrap:nowrap}.ts-status .ts-st{flex-wrap:nowrap;min-width:0;white-space:nowrap}.ts-status .ts-reason{overflow:hidden;text-overflow:ellipsis}.ts-status .btn{flex:none}}
`;
