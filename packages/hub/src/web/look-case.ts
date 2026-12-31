/** The case file an item and a record share (item-page.ts, record-view.ts): the body and its side column of cards, the timeline, and the bar of acts at the foot. */
export const CASE_CSS = `
.psub>span>a{display:inline-flex;align-items:center;min-height:24px}
.psub a.key{min-width:24px;justify-content:center}
.case{display:flex;flex-direction:column;gap:16px}
.cs-part{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0;color:var(--muted);font-size:var(--fs-s)}
.cs-part>a:not(.key){color:var(--muted);text-decoration:none;overflow-wrap:anywhere}
.cs-part>a:not(.key):hover{color:var(--ink);text-decoration:underline}
.cs-body{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:32px;align-items:start}
.cs-main{display:flex;flex-direction:column;gap:22px;min-width:0}
.cs-main>*{margin:0}
.cs-side{display:flex;flex-direction:column;gap:14px;min-width:0;position:sticky;top:calc(var(--topbar) + 64px)}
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
.cs-btns{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.cs-btns .dec-decline>form{display:flex;gap:6px;margin-top:6px}
.cs-btns>.alert{flex-basis:100%;margin:0}
.cs-btns .dec-suggested,.dec-row-rule .dec-suggested{flex-basis:100%;margin:0;font-size:var(--fs-s);line-height:1.5;overflow-wrap:anywhere}
.cs-btns .dec-decline>form .field{flex:1 1 auto;min-width:0}
@container main (max-width:960px){.cs-body{grid-template-columns:minmax(0,1fr)}.cs-side{position:static;order:-1}.rec-case .cs-side{order:0}}
@media (max-width:640px){.cs-paper{padding:16px}.cs-lead{font-size:19px}.cs-btns{width:100%}.cs-btns>*{flex:1 1 auto}}
`;
