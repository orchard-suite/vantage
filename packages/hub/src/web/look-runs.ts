/** The Runs tab and a run's page (runs-page.ts): lanes over a day or a week, releases as ticks, and one run whole. */
export const RUNS_CSS = `
.runs-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 12px}
.runs-bar .sp{flex:1}
.runs-bar .when{font-weight:590}
.runs-box{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);padding:14px 16px;margin:0 0 14px}
.runs-box h2{margin:0 0 10px;font-size:var(--fs-s);font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.runs-axis,.run-lane{display:grid;grid-template-columns:minmax(120px,200px) minmax(0,1fr);gap:0 12px;align-items:center}
.runs-axis .ticks{position:relative;height:18px;font-size:var(--fs-xs);color:var(--muted)}
.runs-axis .ticks span{position:absolute;top:0;transform:translateX(-50%);white-space:nowrap}
.runs-axis .ticks span:first-child{transform:none}
.run-lane{min-height:44px;padding:4px 6px;margin:2px -6px;border-radius:var(--r-s);color:inherit;text-decoration:none}
.run-lane:hover{background:var(--hover)}
.run-lane[aria-current=page]{background:var(--accent-soft)}
.run-lane .n{min-width:0}
.run-lane .n b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.run-lane .n small{display:block;color:var(--muted);font-size:var(--fs-xs);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.run-track{position:relative;height:24px;border-left:1px dashed var(--line2);background:linear-gradient(var(--line),var(--line)) 0 50%/100% 1px no-repeat}
.run-track .rbar{position:absolute;top:3px;height:18px;min-width:6px;padding:0 5px;border-radius:var(--r-xs);border-left:3px solid var(--accent);background:var(--accent-soft);color:var(--accent-ink);font-size:var(--fs-xs);line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.run-track .rbar.c2{border-left-color:var(--art-blue)}
.run-track .rbar.c3{border-left-color:var(--art-coral)}
.run-track .rbar.c4{border-left-color:var(--art-amber)}
.run-track .rel{position:absolute;top:0;width:2px;height:24px;margin-left:-1px;border-radius:var(--r-xs);background:var(--ok-ink)}
.runs-note{margin:8px 0 0;color:var(--muted);font-size:var(--fs-s)}
.runs-empty{margin:0;color:var(--muted)}
.run-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px 10px}
.run-head h2{margin:0;font-size:var(--fs-xl);font-weight:650;letter-spacing:0;text-transform:none;color:var(--ink)}
.run-head .sp{flex:1}
.run-who{margin:4px 0 0;color:var(--muted);font-size:var(--fs-s)}
.run-handout{margin:10px 0 0;padding:10px 12px;border-radius:var(--r-m);background:var(--sunken)}
.run-handout p{margin:4px 0 0;white-space:pre-wrap}
.run-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:12px 0}
.run-tiles div{padding:8px 10px;border-radius:var(--r-m);background:var(--sunken)}
.run-tiles b{display:block;font-size:var(--fs-l)}
.run-tiles span{color:var(--muted);font-size:var(--fs-xs)}
.run-items{width:100%;border-collapse:collapse}
.run-items th,.run-items td{padding:6px 6px 6px 0;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
.run-items th{color:var(--muted);font-size:var(--fs-xs);font-weight:510}
.run-items td:first-child{white-space:nowrap}
.run-sec{margin:14px 0 6px;font-size:var(--fs-xs);font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.run-feed{list-style:none;margin:0;padding:0}
.run-feed li{display:grid;grid-template-columns:96px minmax(0,1fr);gap:8px;padding:4px 0;border-bottom:1px solid var(--line)}
.run-feed time{color:var(--muted);font-size:var(--fs-s)}
@media (max-width:560px){.runs-axis,.run-lane{grid-template-columns:84px minmax(0,1fr)}.runs-axis .ticks span:nth-child(even){display:none}.run-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.run-feed li{grid-template-columns:64px minmax(0,1fr)}.run-items .hide-s{display:none}}
`;
