/** The case file an item and a record share (item-page.ts, record-view.ts): the header chips, the body and its side column of cards, the timeline, and the bar of acts at the foot. */
export const CASE_CSS = `
.psub>span>a{display:inline-flex;align-items:center;min-height:24px}
.psub a.key{min-width:24px;justify-content:center}
.case{display:flex;flex-direction:column;gap:16px;max-width:1240px}
.cs-part{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0;color:var(--muted);font-size:var(--fs-s)}
.cs-part>a:not(.key){color:var(--muted);text-decoration:none;overflow-wrap:anywhere}
.cs-part>a:not(.key):hover{color:var(--ink);text-decoration:underline}
.cs-chips{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:0;border:0}
.cs-statebtn{display:inline-flex;align-items:center;gap:0;position:relative}
.cs-statebtn>.ring{position:absolute;left:9px;top:50%;margin-top:-6px;pointer-events:none;z-index:1}
.cs-statebtn .selbtn{padding-left:28px;font-weight:var(--w-medium)}
.cs-state{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border:1px solid var(--line);border-radius:var(--r-s);font:var(--w-medium) var(--fs-s) var(--font)}
.cs-chip{display:inline-flex;align-items:center;height:28px;padding:0 10px;border:1px solid var(--line);border-radius:var(--r-pill);font-size:var(--fs-s);color:var(--ink2)}
.cs-chips .item-more{margin-left:0}
.cs-chips form.cs-note{flex:1 1 100%;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.cs-chips form.cs-note[hidden]{display:none}
.cs-chips form.cs-note .field{flex:1 1 260px;height:30px}
.cs-chips .work-error{flex:1 1 100%;margin:0}
.cs-body{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:32px;align-items:start}
.cs-main{display:flex;flex-direction:column;gap:22px;min-width:0}
.cs-main>*{margin:0}
.cs-side{display:flex;flex-direction:column;gap:14px;min-width:0;position:sticky;top:64px}
.cs-card{display:flex;flex-direction:column;gap:8px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);min-width:0}
.cs-card>h2{display:flex;align-items:center;gap:6px;margin:0;font:var(--w-medium) var(--fs-s)/1.4 var(--font);color:var(--muted)}
.cs-card>h2>span{color:var(--faint);font-weight:400}
.cs-card>h3{margin:6px 0 0;font:var(--w-medium) var(--fs-s)/1.4 var(--font);color:var(--muted)}
.cs-card>p{margin:0;line-height:1.5;font-size:var(--fs-m)}
.cs-card>p a{color:var(--accent-ink)}
.cs-props{gap:4px}
.cs-group>summary{list-style:none;display:flex;align-items:center;gap:6px;min-height:32px;cursor:pointer;font-size:var(--fs-s);color:var(--ink2)}
.cs-group>summary::-webkit-details-marker{display:none}
.cs-group>summary>svg{color:var(--muted);transform:rotate(-90deg)}
.cs-group[open]>summary>svg{transform:none}
.cs-group>summary>span{color:var(--muted)}
.cs-group>dl.rec-props{padding:2px 0 10px;border:0;border-radius:0}
.cs-props dd .who-line+.who-line{margin-left:4px}
.cs-props dd>a:not(.key){color:var(--ink);text-decoration:none;overflow-wrap:anywhere}
.cs-props dd>a:not(.key):hover{text-decoration:underline}
.cs-faces{display:inline-flex;gap:2px}
.cs-rel{display:grid;grid-template-columns:16px auto minmax(0,1fr);gap:4px 8px;align-items:start;padding:6px 0;border-top:1px solid var(--line);font-size:var(--fs-s)}
.cs-rel:first-of-type{border-top:0}
.cs-rel>.seal,.cs-rel>.ring,.cs-rel>.rl-ico{margin-top:3px}
.cs-rel>.key{line-height:20px}
.cs-relt{display:flex;flex-direction:column;min-width:0}
.cs-relt a{color:var(--ink);text-decoration:none;line-height:20px;overflow-wrap:anywhere}
.cs-relt a:hover{text-decoration:underline}
.cs-relt span{color:var(--muted)}
.cs-line{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);line-height:1.45}
.cs-line.add{background:var(--ok-bg);color:var(--ok-ink)}
.cs-binds{color:var(--muted);font-size:var(--fs-s)!important}
.cs-paper{padding:24px 28px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.cs-paper>h2:first-child,.cs-lead+h2{margin-top:8px}
.cs-lead{margin:0 0 8px;font-size:22px;line-height:1.4;color:var(--ink)}
.cs-alts{margin-top:20px;border-top:1px solid var(--line);padding-top:12px}
.cs-alts>summary{list-style:none;display:flex;align-items:center;gap:8px;min-height:32px;cursor:pointer;font-size:var(--fs-m)}
.cs-alts>summary::-webkit-details-marker{display:none}
.cs-alts>summary>svg{color:var(--muted);transform:rotate(-90deg)}
.cs-alts[open]>summary>svg{transform:none}
.cs-alts>summary>span{color:var(--muted)}
.case.has-acts{padding-bottom:84px}
.cs-acts{position:sticky;bottom:0;z-index:5;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 -4px;padding:12px 16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow2)}
.cs-acts>p{flex:1 1 280px;margin:0;color:var(--ink2);font-size:var(--fs-m)}
.cs-acts>.rec-rev{flex:1 1 100%}
.cs-btns{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.cs-btns .dec-decline>form{display:flex;gap:6px;margin-top:6px}
.cs-btns .work-error{flex-basis:100%;margin:0}
.tl{display:flex;flex-direction:column;gap:10px}
.tl-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.tl-head h2{display:flex;align-items:baseline;gap:8px;margin:0;font:var(--w-strong) var(--fs-l) var(--font);color:var(--ink)}
.tl-head .ct{color:var(--muted);font-weight:400}
.tl-older{margin:0;color:var(--muted);font-size:var(--fs-s)}
.tl>.item-say{margin:10px 0 4px}
.tl-fold details>summary{list-style:none;cursor:pointer}
.tl-fold details>summary::-webkit-details-marker{display:none}
.tl-fold details>summary .tl-what::after{content:' ▸';color:var(--muted)}
.tl-fold details[open]>summary .tl-what::after{content:' ▾'}
.tl-steps{list-style:none;margin:6px 0 0;padding:0;display:grid;gap:4px;color:var(--muted);font-size:var(--fs-s)}
.tl-steps li{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:baseline}
.tl-steps small{display:inline-flex;flex-wrap:wrap;gap:4px;align-items:center}
.tl-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;position:relative}
.tl-list>li{display:grid;grid-template-columns:20px minmax(0,1fr);gap:10px;padding:10px 0;position:relative}
.tl-list>li:not(:last-child)::before{content:"";position:absolute;left:9.5px;top:34px;bottom:-4px;width:1px;background:var(--line)}
.tl-list>li>.avatar,.tl-list>li>.ag-face{margin-top:1px}
.tl-proof{width:20px;height:20px;border-radius:var(--r-pill);display:grid;place-items:center;background:var(--ok-bg);color:var(--ok-ink);box-shadow:inset 0 0 0 1px var(--ok-line)}
.tl-b{display:flex;flex-direction:column;gap:6px;min-width:0}
.tl-h{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;margin:0;font-size:var(--fs-m);line-height:20px}
.tl-h b{font-weight:var(--w-medium)}
.tl-for,.tl-h time{color:var(--muted);font-size:var(--fs-s)}
.tl-ed{color:var(--muted);font-size:var(--fs-s);font-style:italic}
.tl-fix summary{cursor:pointer;color:var(--muted);font-size:var(--fs-s)}
.tl-fix[open] summary{margin-bottom:8px}
.tl-fix .work-note{margin:0 0 8px}
.tl-what{color:var(--ink2);overflow-wrap:anywhere}
.tl-tag{padding:0 6px;border-radius:var(--r-xs);font:var(--fs-xs)/18px var(--font);background:var(--sunken);color:var(--muted);box-shadow:inset 0 0 0 1px var(--line)}
.tl-tag.agent{background:var(--accent-soft);color:var(--accent-ink);box-shadow:none}
.tl-tag.proof{background:var(--ok-bg);color:var(--ok-ink);box-shadow:none}
.tl-ch{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:4px 16px;margin:0;font-size:var(--fs-s)}
.tl-ch dt{color:var(--muted)}
.tl-ch dd{margin:0;display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0;overflow-wrap:anywhere}
.tl-ch s{color:var(--muted)}
.tl-ch svg{color:var(--faint);flex:none}
.tl-text{padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel);font-size:var(--fs-m);line-height:1.55}
.tl-text p{margin:0 0 6px}.tl-text p:last-child{margin:0}
.tl-pf{display:flex;flex-wrap:wrap;gap:6px;margin:0}
.tl-pf code{font:var(--fs-s) var(--mono);padding:1px 6px;border-radius:var(--r-xs);background:var(--sunken)}
.cs-files h2{margin:0 0 6px;font:var(--w-strong) var(--fs-l) var(--font)}
@container main (max-width:960px){.cs-body{grid-template-columns:minmax(0,1fr)}.cs-side{position:static;order:-1}.rec-case .cs-side{order:0}}
@media (max-width:640px){.cs-paper{padding:16px}.cs-lead{font-size:19px}.cs-acts{margin:0 -8px;border-radius:var(--r-m)}.cs-btns{width:100%}.cs-btns>*{flex:1 1 auto}.cs-chip,.cs-state,.cs-statebtn .selbtn{min-height:36px}}
`;
