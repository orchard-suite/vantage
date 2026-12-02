/** The Floor's pages (floor-routes.ts): the Floor, the agents list, an agent's page, a run, and the delegation editor. */
export const AGENTS_CSS = `
.fl-page{display:flex;flex-direction:column;gap:20px;min-width:0;max-width:1240px}
.fl-filters{display:flex;flex-wrap:wrap;gap:10px 24px;align-items:center}
.fl-fl{display:flex;align-items:center;gap:10px;min-width:0;max-width:100%}
.fl-fl>span{color:var(--muted);font-size:var(--fs-s)}
.fl-fl .vt-seg{overflow-x:auto}
.fl-group{display:flex;flex-direction:column;gap:14px;min-width:0}
.fl-h{margin:0;font-size:var(--fs-m);font-weight:var(--w-strong);color:var(--ink);display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.fl-h>span{font-weight:400;color:var(--muted);font-size:var(--fs-s)}
details.fl-group>summary{cursor:pointer;list-style:none}
details.fl-group>summary::-webkit-details-marker{display:none}
.fl-agent{display:flex;flex-direction:column;gap:10px;min-width:0}
.fl-agh{display:flex;align-items:center;gap:12px;color:inherit;text-decoration:none;min-width:0}
.fl-agh>span:not(.ag-face){display:flex;flex-direction:column;min-width:0}
.fl-agh b{font-weight:var(--w-medium)}
.fl-agh span span{color:var(--muted);font-size:var(--fs-s)}
.fl-agh:hover b{text-decoration:underline;text-underline-offset:2px}
.fl-note{margin:0;color:var(--muted);font-size:var(--fs-s);max-width:80ch}
.fl-note.bad{color:var(--bad-ink)}
.fl-empty{display:flex;flex-direction:column;align-items:flex-start;gap:12px;padding:20px;border:1px dashed var(--line2);border-radius:var(--r-l);color:var(--ink2);margin:0}
.fl-empty p{margin:0;max-width:70ch}
.fl-fin{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.fl-frow{display:grid;grid-template-columns:minmax(120px,180px) minmax(0,1fr) auto auto auto;gap:6px 14px;align-items:center;padding:10px 14px;border-top:1px solid var(--line);font-size:var(--fs-s)}
.fl-frow:first-child{border-top:0}
.fl-fwho{display:inline-flex;align-items:center;gap:8px;min-width:0}
.fl-fwho>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fl-ft{min-width:0;overflow-wrap:anywhere}
.fl-ft small{display:block;color:var(--muted)}
.fl-fw,.fl-fc,.ag-num{color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.ag-tablebox{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow-x:auto}
.ag-table,.rn-items{width:100%;border-collapse:collapse;font-size:var(--fs-s)}
.ag-table th,.rn-items th{padding:10px 14px;text-align:left;font-weight:var(--w-medium);color:var(--muted);border-bottom:1px solid var(--line);white-space:nowrap}
.ag-table td,.rn-items td{padding:10px 14px;border-top:1px solid var(--line);vertical-align:middle}
.ag-table tr:first-child td,.rn-items tr:first-child td{border-top:0}
.ag-who{display:flex;align-items:center;gap:10px;color:inherit;text-decoration:none;min-width:0}
.ag-who>span:not(.ag-face){display:flex;flex-direction:column;min-width:0}
.ag-who b{font-weight:var(--w-medium);white-space:nowrap}
.ag-who small{color:var(--muted);font-size:var(--fs-xs)}
.ag-who:hover b{text-decoration:underline;text-underline-offset:2px}
.ag-st{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;color:var(--ink2);font-size:var(--fs-s)}
.ag-dot{width:8px;height:8px;border-radius:var(--r-pill);flex:none;background:var(--faint)}
.ag-dot.working{background:var(--ok-ink)}
.ag-dot.stopped{background:transparent;box-shadow:inset 0 0 0 2px var(--warn-ink)}
.ag-cols{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:24px;align-items:start}
.ag-main,.ag-side{display:flex;flex-direction:column;gap:22px;min-width:0}
.ag-main>section,.ag-side>section{display:flex;flex-direction:column;gap:10px;min-width:0}
.ag-runs,.rn-steps,.ag-handed,.rn-proof{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.ag-run{display:grid;grid-template-columns:110px minmax(0,1fr) auto auto auto auto;gap:6px 12px;align-items:center;padding:8px 12px;border-top:1px solid var(--line);font-size:var(--fs-s)}
.ag-run:first-child,.rn-steps li:first-child,.ag-handed li:first-child,.rn-proof li:first-child{border-top:0}
.ag-run-st{font-size:var(--fs-xs);font-weight:var(--w-medium);color:var(--ok-ink);white-space:nowrap}
.ag-run-st.wait{color:var(--warn-ink)}
.ag-run-st.quiet{color:var(--muted)}
.ag-run-on{display:flex;gap:6px;align-items:baseline;min-width:0}
.ag-run-on>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.ag-run-on small{color:var(--muted);white-space:nowrap}
.ag-run-w{color:var(--muted);white-space:nowrap}
.ag-handed li,.rn-proof li{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;padding:8px 12px;border-top:1px solid var(--line);font-size:var(--fs-s)}
.ag-handed small{color:var(--muted)}
.ag-bars{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;align-items:end;height:110px}
.ag-bar{display:flex;flex-direction:column;align-items:center;gap:4px;justify-content:flex-end;height:100%;min-width:0}
.ag-bar i{display:block;width:100%;max-width:26px;border-radius:var(--r-xs);background:var(--line2)}
.ag-bar.today i{background:var(--accent)}
.ag-bar small{font-size:var(--fs-xs);color:var(--muted);white-space:nowrap}
.ag-bar span{font-size:var(--fs-xs);color:var(--muted)}
.ag-dg{display:flex;flex-direction:column;gap:6px;padding:12px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);font-size:var(--fs-s)}
.ag-dg.ended{background:var(--sunken)}
.ag-dg p{margin:0}
.ag-dg h4{margin:4px 0 0;font-size:var(--fs-xs);font-weight:var(--w-medium);color:var(--muted)}
.ag-dg .btn{align-self:flex-start}
.ag-acts{display:flex;flex-wrap:wrap;gap:6px}
.ag-act{padding:2px 8px;border-radius:var(--r-pill);font-size:var(--fs-xs);border:1px solid var(--line2);color:var(--ink2)}
.ag-act.alone{background:var(--ok-bg);border-color:var(--ok-line);color:var(--ok-ink)}
.ag-act.ask{background:var(--warn-bg);border-color:var(--warn-line);color:var(--warn-ink)}
.ag-act.never{background:var(--bad-bg);border-color:var(--bad-line);color:var(--bad-ink)}
.ag-id{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 16px;margin:0;font-size:var(--fs-s)}
.ag-id dt{color:var(--muted)}
.ag-id dd{margin:0;min-width:0;overflow-wrap:anywhere}
.ag-id dd>a{display:inline-flex;align-items:center;min-height:24px}
.rn-chips{display:flex;flex-wrap:wrap;gap:8px}
.rn-box{display:flex;flex-direction:column;gap:8px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.rn-box h2{margin:0;font-size:var(--fs-s);font-weight:var(--w-strong);display:flex;gap:8px;flex-wrap:wrap}
.rn-box h2 span{font-weight:400;color:var(--muted)}
.rn-box blockquote{margin:0;padding-left:12px;border-left:3px solid var(--accent);white-space:pre-wrap;color:var(--ink)}
.rn-box p{margin:0}
.rn-steps li{display:grid;grid-template-columns:24px minmax(0,1fr) auto;gap:10px;align-items:baseline;padding:8px 12px;border-top:1px solid var(--line);font-size:var(--fs-s)}
.rn-n{color:var(--muted);font-variant-numeric:tabular-nums;text-align:right}
.rn-what{min-width:0;overflow-wrap:anywhere}
.rn-steps time{color:var(--muted);white-space:nowrap}
.rn-title{overflow-wrap:anywhere}
.rn-filed,.rn-sum{margin:0;font-size:var(--fs-s)}
.rn-beside{display:flex;gap:8px;flex-wrap:wrap}
.dg-row-acts{display:inline-flex;gap:6px;grid-row:1/3;grid-column:2}
.dg-give{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
.dg-cols{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:24px;align-items:start}
.dg-main{display:flex;flex-direction:column;gap:22px;min-width:0}
.dg-sec{display:flex;flex-direction:column;gap:10px;min-width:0}
.dg-agent{display:flex;align-items:center;gap:10px}
.dg-agent>span:not(.ag-face){display:flex;flex-direction:column}
.dg-agent small{color:var(--muted);font-size:var(--fs-xs)}
.dg-fixed{margin:0}
.dg-reaches{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);margin:0;padding:6px;display:flex;flex-direction:column;max-height:380px;overflow-y:auto}
.dg-reach{display:flex;align-items:center;gap:10px;padding:8px 10px 8px calc(10px + var(--d) * 18px);border-radius:var(--r-s);cursor:pointer;font-size:var(--fs-s)}
.dg-reach:hover{background:var(--hover)}
.dg-reach:has(input:checked){background:var(--accent-soft)}
.dg-reach small{margin-left:auto;color:var(--muted);text-align:right;font-size:var(--fs-xs)}
.dg-or{margin:8px 10px 2px;color:var(--muted);font-size:var(--fs-xs)}
.dg-presets{display:flex;gap:8px;flex-wrap:wrap}
.dg-acts{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.dg-act{display:flex;align-items:center;justify-content:space-between;gap:8px 16px;padding:8px 12px;border-top:1px solid var(--line);flex-wrap:wrap}
.dg-act:first-child{border-top:0}
.dg-aw{display:flex;flex-direction:column;font-size:var(--fs-s);min-width:0}
.dg-lock{display:inline-flex;align-items:center;gap:4px;color:var(--warn-ink);font-size:var(--fs-xs)}
.dg-act [data-value=alone]:disabled{cursor:not-allowed;text-decoration:line-through}
.dg-terms{display:flex;gap:16px;flex-wrap:wrap}
.dg-terms label{display:flex;flex-direction:column;gap:6px;font-size:var(--fs-s);color:var(--muted)}
.dg-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.dg-bar .sp{flex:1}
.dg-bar .btn.stop:hover{background:var(--bad-bg);color:var(--bad-ink);border-color:var(--bad-line)}
.dg-side{position:sticky;top:16px;display:flex;flex-direction:column;gap:12px;padding:16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.dg-plain p{margin:0 0 8px;font-size:var(--fs-s);line-height:1.5}
.dg-diff{list-style:none;margin:0;padding:8px;border-radius:var(--r-m);background:var(--sunken);font:var(--fs-xs)/1.6 var(--mono)}
.dg-diff .del{color:var(--bad-ink)}
.dg-diff .add{color:var(--ok-ink)}
.dg-diff .same{color:var(--muted)}
@container main (max-width:980px){.ag-cols,.dg-cols{grid-template-columns:minmax(0,1fr)}.dg-side{position:static}}
@container main (max-width:720px){.fl-frow{grid-template-columns:minmax(0,1fr) auto}.fl-fwho{grid-column:1/-1}.fl-fw{grid-column:1}.ag-run{grid-template-columns:minmax(0,1fr) auto auto}.ag-run-st{grid-column:1/-1}.ag-run-on{grid-column:1/-1}
.ag-table thead{display:none}.ag-table,.ag-table tbody,.ag-table tr,.ag-table td{display:block}.ag-table tr{padding:10px 14px;border-top:1px solid var(--line)}.ag-table tr:first-child{border-top:0}.ag-table td{padding:3px 0;border:0}.ag-table td[data-label]{display:flex;gap:10px;align-items:center}.ag-table td[data-label]::before{content:attr(data-label);color:var(--muted);min-width:84px}}
@media (max-width:640px){.fl-fl{flex-direction:column;align-items:stretch;width:100%}.fl-filters{flex-direction:column;align-items:stretch}.dg-act .vt-seg{width:100%}}
`;
