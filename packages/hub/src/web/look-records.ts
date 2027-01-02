/** A space's records list (records-page.ts, in the frame look-record.ts sets), its standard (standard-page.ts), and one exception (exception-page.ts). */
export const RECORDS_CSS = `
.rf-page{display:grid;grid-template-columns:176px minmax(0,1fr);gap:0 56px;max-width:1148px;margin:0 auto}
.rf-h{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 16px;margin-bottom:28px;color:var(--muted);font-size:13px}
.rf-h h1{margin:0;font:400 34px/1.15 var(--display);letter-spacing:-.012em;color:var(--ink)}
.rf-h>.btn{margin-left:auto;align-self:center}
.rf-facets{position:sticky;top:calc(var(--topbar) + 16px);align-self:start;max-height:calc(100vh - var(--topbar) - 32px);overflow-y:auto;scrollbar-width:none;padding:4px 8px 0;margin:0 -8px;font:400 13px/1.35 var(--font)}
.rf-facets h2{margin:20px 0 6px;font:var(--w-medium) 12px var(--font);letter-spacing:0;color:var(--muted)}
.rf-facets>div:first-child h2{margin-top:0}
.rf-facets a{display:flex;justify-content:space-between;gap:8px;margin:0 -8px;padding:6px 8px;border-radius:var(--r-s);color:var(--ink2);text-decoration:none}
.rf-facets a:hover{color:var(--ink)}
.rf-facets a[aria-current]{background:var(--hover);color:var(--ink);font-weight:var(--w-medium)}
.rf-facets i{font-style:normal;color:var(--muted);font-variant-numeric:tabular-nums}
.rf-main{min-width:0}
.rf-find{display:flex;align-items:center;gap:10px;height:48px;padding:0 14px;border:1px solid var(--line2);border-radius:var(--r-ml);background:var(--raise);color:var(--muted)}
.rf-find:focus-within{border-color:var(--accent)}
.rf-find input{width:100%;min-width:0;height:46px;padding:0;border:0;outline:0;box-shadow:none;background:none;color:var(--ink);font:400 15px var(--font)}
.rf-menus{display:none}
.rf-says{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 14px;margin:12px 0 22px;color:var(--muted);font:400 13px/20px var(--font)}
.rf-says b{color:var(--ink);font-weight:var(--w-medium)}
.rf-says .selbtn{height:24px;padding:0 4px;border-color:transparent;background:none;box-shadow:none;color:var(--muted);font-size:13px}
.rf-says .selbtn:hover{color:var(--ink)}
.rf .rf-quiet{margin:-12px 0 18px;color:var(--muted);font-size:13px}
.rf-waits{margin:0 0 34px;padding:14px 0 18px;border-top:2px solid var(--warn-ink)}
.rf .rf-waits>h2{margin:0 0 4px;font:var(--w-strong) 14px/1.4 var(--font);letter-spacing:0;color:var(--warn-ink)}
.rf-waits .rf-e{border:0;padding:6px 0 0}
.rf-waits .rf-e+.rf-e{margin-top:14px}
.rf-g{display:flex;align-items:baseline;gap:10px;margin:38px 0 10px}
section:first-child>.rf-g{margin-top:0}
.rf-waits+section>.rf-g{margin-top:0}
.rf-g span{color:var(--muted);font-size:13px}
.rf-e{display:grid;grid-template-columns:72px minmax(0,1fr) 96px;gap:2px 16px;padding:14px 0;border-top:1px solid var(--line)}
.rf-e>.key{font:var(--w-medium) 12px/24px var(--mono);color:var(--ink2);white-space:nowrap;text-decoration:none}
.rf-t{min-width:0}
.rf-t h3{margin:0;font:var(--w-medium) 16px/24px var(--font);letter-spacing:0;text-wrap:pretty}
.rf-t h3 a{color:var(--ink);text-decoration:none;overflow-wrap:anywhere}
.rf-t h3 a:hover{text-decoration:underline;text-underline-offset:3px}
.rf-e.gone h3 a{color:var(--muted)}
.rf .rf-t>p{max-width:680px;margin-top:3px;color:var(--ink2);font:400 14px/1.5 var(--font);overflow-wrap:anywhere}
.rf-p{display:grid;grid-template-columns:120px minmax(0,1fr);gap:14px;max-width:760px;margin-top:8px;color:var(--ink2);font:400 14px/1.5 var(--font)}
.rf-p span{overflow-wrap:anywhere}
.rf-p small{color:var(--muted);font-size:12.5px;line-height:21px}
.rf-tags{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:5px;color:var(--muted);font-size:12.5px}
.rf-tags .key{font-size:12px;color:var(--accent-ink)}
.rf-tags .bad{color:var(--bad-ink)}
.rf-tags .bad .key{color:inherit}
.rf-tags .warn,.rf-m .warn{color:var(--warn-ink)}
.rf-tags.only,.rf-tags .narrow{display:none}
.rf-rule{margin-top:12px}
.rf-m{color:var(--muted);font:400 12.5px/24px var(--font);text-align:right}
.rf-m span{display:block;line-height:18px}
@container rd (max-width:1000px){.rf-page{grid-template-columns:140px minmax(0,1fr);gap:0 32px}.rf-h{margin-bottom:20px}}
@container rd (max-width:760px){
.rf-page{display:block}
.rf-h{margin:0 0 12px}
.rf-h h1{font-size:27px}
.rf-facets{display:none}
.rf-menus{display:flex;flex-wrap:wrap;gap:5px;margin-top:10px}
.rf-menus .selbtn{height:44px;padding:0 7px;font:var(--w-medium) 14px var(--font)}
.rf-says{margin:10px 0 14px}
.rf-says.whole,.rf-says .select{display:none}
.rf-menus+.rf-says.whole+.rc-list{margin-top:14px}
.rf-e{grid-template-columns:minmax(0,1fr) auto}
.rf-e>.key{grid-column:1;grid-row:1}
.rf-e>.rf-t{grid-column:1/-1}
.rf-t h3 a{display:block;padding:4px 0;margin:-4px 0}
.rf-m{grid-column:2;grid-row:1}
.rf-m span{display:none}
.rf-tags.only{display:flex}
.rf-tags .narrow{display:inline}
.rf-p{grid-template-columns:minmax(0,1fr);gap:0}
}
.standard,.exception{display:flex;flex-direction:column;gap:18px}
.sd-area .ct{color:var(--muted);font-weight:400}
.rc-dot{width:7px;height:7px;border-radius:var(--r-pill);background:var(--accent);flex:none}
.rc-dot.bad{background:var(--bad-ink)}
.sd-area>summary{list-style:none;cursor:pointer;background:var(--sunken)}
.sd-area>summary::-webkit-details-marker{display:none}
.sd-area .tw{display:inline-grid;place-items:center;color:var(--muted);transform:rotate(-90deg)}
.sd-area[open] .tw{transform:none}
.sd-area>.sd-domain{margin:0;padding:10px 16px;color:var(--muted);font-size:var(--fs-s);border-bottom:1px solid var(--line)}
.sd-area>h3{margin:0;padding:10px 16px;font-size:var(--fs-m);background:var(--sunken)}
.sd-reach{margin:4px 0 0;color:var(--muted);font-size:var(--fs-s)}
.lib-tree>li{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 10px}
.gov-home{margin:8px 0 0;font-size:var(--fs-m);color:var(--muted)}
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
