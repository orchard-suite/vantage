/** The look of a tool wherever a page names one: its app's logo, and how it did a day at a time. */
export const TOOLS_CSS = `
.tlogo{position:relative;display:inline-grid;place-items:center;flex:none;color:var(--muted)}
.tlogo img{display:block;width:100%;height:100%;object-fit:contain}
.tlogo.bad>:first-child{-webkit-mask:radial-gradient(circle 38% at 97% 91%,transparent 97%,black);mask:radial-gradient(circle 38% at 97% 91%,transparent 97%,black)}
.tlogo .tbad{position:absolute;right:-4px;bottom:-3px;width:56%;height:56%}
.tlogo .tbad circle{fill:var(--bad-fill)}
.tlogo .tbad path{fill:none;stroke:var(--panel);stroke-width:1.5;stroke-linecap:round}
.bars{display:block;flex:none}
.bars .hit{fill:transparent}
.bars .no{fill:var(--line2)}
.bars .ok{fill:var(--muted);opacity:.45}
.bars .bd{fill:var(--bad-fill)}
.bars g:hover .ok{opacity:.8}
.bars-tip{position:fixed;z-index:60;pointer-events:none;padding:4px 8px;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--panel);color:var(--ink);box-shadow:var(--shadow);font:400 12px/1.4 var(--font);white-space:nowrap}
.stand{display:block;font-size:13px}
.stand b{display:block;font-weight:590}
.stand b.wn{color:var(--warn-ink)}
.stand small{display:block;color:var(--muted);font-size:12px}
.op p.bars-key{display:flex;flex-wrap:wrap;gap:4px 14px;margin:0;padding-top:8px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
.bars-key span{display:inline-flex;align-items:center;gap:5px}
.bars-key i{width:9px;height:9px;border-radius:var(--r-2xs)}
.bars-key .won{background:var(--muted);opacity:.45}
.bars-key .lost{background:var(--bad-fill)}
/* a tool's own sheet, and a person's tools one by one */
.osheet .trendline{display:flex;flex-wrap:wrap;gap:8px 20px;align-items:center;margin:4px 0 14px}
/* each tool on a line: its name, its two weeks, and how it stands */
.trends{container-type:inline-size}
.trends .tw{display:grid;grid-template-columns:minmax(0,1fr) 182px minmax(0,190px);gap:8px 20px;align-items:center;width:100%;padding:11px 0;border:0;border-top:1px solid var(--line);background:none;color:inherit;text-align:left;font:inherit}
.trends .tw.hdx{padding:0 0 6px;border-top:0;font:510 12px/1.2 var(--font);color:var(--muted)}
.trends button.tw:hover{background:var(--hover)}
.trends .tw .nm{display:flex;align-items:center;gap:10px;min-width:0;font-weight:590;font-size:14px;overflow-wrap:anywhere}
.trends .tw .nm small{display:block;font-size:12px;font-weight:400;color:var(--muted)}
@container (max-width:519px){.trends .tw{grid-template-columns:minmax(0,1fr)}.trends .tw.hdx{display:none}}
`;
