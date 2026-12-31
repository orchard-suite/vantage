/** A space's records list (records-page.ts), its standard (standard-page.ts), and one exception (exception-page.ts). */
export const RECORDS_CSS = `
.records,.standard,.exception{display:flex;flex-direction:column;gap:18px}
.rc-bar .sp{flex:1 1 auto}
.rc-find{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 8px;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--panel);color:var(--muted);min-width:180px}
.rc-find input{height:24px;border:0;background:none;outline:none;font:var(--fs-s) var(--font);color:var(--ink);width:100%;min-width:0}
.rc-list{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.rc-list:empty{display:none}
.rc-waits{background:var(--accent-soft);border-bottom:1px solid var(--line)}
.rc-waits h2,.rc-group>summary{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;margin:0;padding:10px 16px;font:var(--w-medium) var(--fs-s)/1.4 var(--font);color:var(--ink)}
.rc-waits h2 .ct,.rc-group .ct,.sd-area .ct{color:var(--muted);font-weight:400}
.rc-dot{width:7px;height:7px;border-radius:var(--r-pill);background:var(--accent);flex:none}
.rc-dot.bad{background:var(--bad-ink)}
.rc-group{border-top:1px solid var(--line)}
.rc-waits+.rc-group,.rc-group:first-child{border-top:0}
.rc-group>summary,.sd-area>summary{list-style:none;cursor:pointer;background:var(--sunken)}
.rc-group>summary::-webkit-details-marker,.sd-area>summary::-webkit-details-marker{display:none}
.rc-group .tw,.sd-area .tw{display:inline-grid;place-items:center;color:var(--muted);transform:rotate(-90deg)}
.rc-group[open] .tw,.sd-area[open] .tw{transform:none}
.sd-area>.sd-domain{margin:0;padding:10px 16px;color:var(--muted);font-size:var(--fs-s);border-bottom:1px solid var(--line)}
.sd-area>h3{margin:0;padding:10px 16px;font-size:var(--fs-m);background:var(--sunken)}
.sd-reach{margin:4px 0 0;color:var(--muted);font-size:var(--fs-s)}
.lib-tree>li{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 10px}
.gov-home{margin:8px 0 0;font-size:var(--fs-m);color:var(--muted)}
.rc-digit{display:inline-grid;place-items:center;min-width:18px;height:18px;padding:0 4px;border:1px solid var(--line2);border-radius:var(--r-xs);font:var(--fs-xs) var(--mono);color:var(--muted)}
.rc-row{display:grid;grid-template-columns:16px auto minmax(0,1fr) auto minmax(0,160px);gap:4px 12px;align-items:start;padding:12px 16px;border-top:1px solid var(--line)}
.rc-waits .rc-row{border-top:1px solid color-mix(in srgb,var(--line) 60%,transparent)}
.rc-row>.seal{margin-top:3px}
.rc-row>.key{line-height:20px}
.rc-row.gone .rc-t a{color:var(--muted)}
.rc-t{display:flex;flex-direction:column;gap:3px;min-width:0}
.rc-t>a{color:var(--ink);font-weight:var(--w-medium);text-decoration:none;line-height:24px;overflow-wrap:anywhere}
.rc-t>a:hover{text-decoration:underline;text-underline-offset:2px}
.rc-t p{margin:0;color:var(--muted);font-size:var(--fs-s);line-height:1.45}
.rc-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:3px}
.rc-tag{display:inline-flex;align-items:center;gap:4px;color:var(--muted);font-size:var(--fs-s)}
.rc-clash .key{color:inherit}
.rc-row time{color:var(--muted);font-size:var(--fs-s);line-height:20px;white-space:nowrap}
.rc-who{display:inline-flex;align-items:center;gap:4px;min-width:0;color:var(--ink2);font-size:var(--fs-s);line-height:20px}
.rc-who>span:last-child{margin-left:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rc-more{padding:10px 16px 12px;border-top:1px solid var(--line)}
.rc-more[open]{padding:0}
.rc-more[open]>summary{display:none}
.rc-list .dec-row-rule{padding:0 16px 12px 44px}
@container main (max-width:760px){
.rc-row{grid-template-columns:16px minmax(0,1fr) auto}
.rc-row>.key{grid-column:2;grid-row:1}
.rc-row>.rc-t{grid-column:2/-1;grid-row:2}
.rc-row>time{grid-column:3;grid-row:1}
.rc-row>.rc-who{grid-column:2/-1;grid-row:3}
.rc-list .dec-row-rule{padding-left:16px}
.rc-find{flex:1 1 100%}
}
.bind{display:inline-grid;place-items:center;min-width:64px;height:22px;padding:0 8px;border-radius:var(--r-s);font:600 var(--fs-xs)/1 var(--mono);letter-spacing:.04em;flex:none}
.bind.must{background:var(--ink);color:var(--bg)}
.bind.should{border:1.5px solid var(--ink2);color:var(--ink)}
.bind.may{border:1.5px dashed var(--line2);color:var(--muted)}
.sd-body,.ex-body{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:24px;align-items:start}
.sd-body.alone{grid-template-columns:minmax(0,1fr)}
.sd-body.alone>.sd-main{display:none}
.sd-main,.ex-main{display:flex;flex-direction:column;gap:14px;min-width:0}
.sd-bar{display:flex}
.sd-band{display:flex;flex-direction:column;gap:10px;padding:14px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--sunken)}
.sd-band>header h2{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0;font:var(--w-strong) var(--fs-l)/1.3 var(--font)}
.sd-band>header h2 .ct{color:var(--muted);font-weight:400;font-size:var(--fs-s)}
.sd-band>header p{margin:4px 0 0;color:var(--muted);font-size:var(--fs-s);line-height:1.45}
.sd-by{color:var(--ink2);font-weight:var(--w-medium)}
.sd-area{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.sd-area>summary{display:flex;align-items:center;gap:8px;padding:10px 16px;font-size:var(--fs-l)}
.sd-area ol{list-style:none;margin:0;padding:0}
.sd-line,.ex-line{display:grid;grid-template-columns:20px auto minmax(0,1fr);gap:4px 12px;align-items:start;padding:12px 16px;border-top:1px solid var(--line)}
.ex-line{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.sd-n{color:var(--muted);font:var(--fs-s)/22px var(--mono);text-align:right}
.sd-t{display:flex;flex-direction:column;gap:4px;min-width:0}
.sd-t p{margin:0;line-height:22px;overflow-wrap:anywhere}
.sd-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;color:var(--muted);font-size:var(--fs-s)}
.sd-meta .pill{text-decoration:none;min-height:24px}
.rec-case .phead .psub>span:empty{display:none}
.rc-steps{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;margin:0 0 -6px;color:var(--muted);font-size:var(--fs-s)}
.rc-keys{display:inline-flex;align-items:center;gap:4px}
@media (max-width:640px){.rc-keys{display:none}}
.sd-compare{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.sd-compare h2{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:0;padding:10px 16px;background:var(--sunken);font:var(--w-medium) var(--fs-l)/1.4 var(--font)}
.sd-compare h2 .ct{color:var(--muted);font-weight:400;font-size:var(--fs-s)}
.sd-compare h2 .btn{margin-left:auto}
.sd-compare ol{list-style:none;margin:0;padding:0}
.sd-cmp{display:grid;grid-template-columns:72px minmax(0,1fr);gap:4px 12px;padding:12px 16px;border-top:1px solid var(--line)}
.sd-cmpw{font-size:var(--fs-s);font-weight:var(--w-medium);line-height:22px}
.sd-cmp.added .sd-cmpw{color:var(--ok-ink)}
.sd-cmp.removed .sd-cmpw{color:var(--bad-ink)}
.sd-cmp.changed .sd-cmpw{color:var(--warn-ink)}
.sd-cmp .sd-t p{display:flex;gap:10px;align-items:flex-start}
.sd-cmp.removed .sd-t p span,.sd-was span{text-decoration:line-through;color:var(--muted)}
.sd-side,.ex-side{display:flex;flex-direction:column;gap:14px;min-width:0}
.sd-card{display:flex;flex-direction:column;gap:8px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.sd-card.bad{border-color:var(--bad-line)}
.sd-card h2,.ex-side h2,.ex-main h2{display:flex;align-items:center;gap:6px;margin:0;font:var(--w-medium) var(--fs-s)/1.4 var(--font);color:var(--muted)}
.sd-card p{margin:0;line-height:1.5}
.sd-card .btn{align-self:flex-start}
.sd-who{display:flex;flex-direction:column;gap:2px}
.sd-who span{color:var(--muted);font-size:var(--fs-s)}
.sd-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.sd-list li{display:flex;gap:8px;align-items:flex-start;padding:8px 0;border-top:1px solid var(--line)}
.sd-list li:first-child{border-top:0}
.sd-list li>svg{margin-top:3px;color:var(--muted);flex:none}
.sd-list li div{display:flex;flex-direction:column;gap:2px;min-width:0}
.sd-list a{display:inline-flex;align-items:center;min-height:24px;color:var(--ink);text-decoration:none;font-weight:var(--w-medium)}
.sd-list a:hover{text-decoration:underline}
.sd-list a[aria-current=page]{color:var(--accent-ink)}
.sd-list span{color:var(--muted);font-size:var(--fs-s)}
.ex-main section{display:flex;flex-direction:column;gap:8px}
.ex-main section p{margin:0;line-height:1.6;max-width:760px}
.ex-side{padding-left:20px;border-left:1px solid var(--line)}
.ex-side section{display:flex;flex-direction:column;gap:8px}
.ex-term{display:flex;flex-direction:column;gap:6px}
.ex-track{height:4px;border-radius:var(--r-pill);background:var(--sunken);overflow:hidden}
.ex-track i{display:block;height:100%;background:var(--path-amber)}
.ex-ends{display:flex;justify-content:space-between;gap:8px;color:var(--muted);font-size:var(--fs-s)}
.ex-term p{margin:0;color:var(--ink2);font-size:var(--fs-s)}
.ex-props{display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px 16px;margin:0;font-size:var(--fs-s)}
.ex-props dt{color:var(--muted)}
.ex-props dd{margin:0;display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.ex-feed{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px;font-size:var(--fs-s)}
.ex-feed li{display:flex;flex-direction:column;gap:2px}
.ex-feed li>span:last-child{color:var(--muted)}
.ex-acts{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start;padding-top:14px;border-top:1px solid var(--line)}
.ex-acts details>summary{list-style:none}
.ex-acts details>summary::-webkit-details-marker{display:none}
.ex-acts form{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px}
.ex-acts form p{margin:0;color:var(--muted);font-size:var(--fs-s);flex:1 1 100%}
.ex-acts label{font-size:var(--fs-s);color:var(--muted)}
.ex-none{margin:0;color:var(--muted)}
@container main (max-width:900px){.sd-body,.ex-body{grid-template-columns:minmax(0,1fr)}.ex-side{padding-left:0;border-left:0;padding-top:14px;border-top:1px solid var(--line)}}
@container main (max-width:560px){.sd-line,.ex-line{grid-template-columns:auto minmax(0,1fr)}.sd-n{display:none}.bind{min-width:56px}}
@media (max-width:640px){.exception>.phead{grid-template-columns:minmax(0,1fr)}.exception>.phead>.ptile{display:none}.exception>.phead .psub:not(.whole) .pill{display:inline;padding:0;border:0;background:none;color:inherit;font:inherit}.exception>.phead .psub:not(.whole) .pill::before{content:none}.ex-acts .btn{min-height:44px}}
`;
