/**
 * A finished sprint's review (VAN-3211), as its owner approved it drawn: a
 * section a rule apart, pictures in pairs, a phone's at its own width, and
 * the marks on them, an agent's in the color of what needs a person and a
 * comment's in the color comments wear everywhere.
 */
export const REVIEW_CSS = `
.rq{padding:0 var(--gap) 48px;display:grid}
.rq-s{border-top:1px solid var(--line);padding:18px 0 22px;display:grid;gap:14px;min-width:0}
.rq-s>header{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.rq-s>header h3{margin:0;color:var(--ink);font:var(--w-strong) var(--fs-m)/1.4 var(--font)}
.rq-s>header .kc{color:var(--muted);font-variant-numeric:tabular-nums}
.rq-s>header p{margin:0;color:var(--muted);flex:1 1 240px}
.rq-e>header h3.ep{font:400 23px/1.15 var(--display)}
.rq-e>header{align-items:center}
.rq-e>header p{flex:1 1 100%;color:var(--ink2);max-width:78ch;order:9}
.rq-e>header .sp,.rq-say .sp{flex:1}
.rq-c{display:grid;gap:8px;min-width:0}
.rq-c+.rq-c{padding-top:16px;border-top:1px solid var(--line)}
.rq-say{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}
.rq-say b{color:var(--ink);font-weight:var(--w-strong)}
.rq-why{color:var(--muted);font-size:var(--fs-s)}
.rq-why a{color:var(--accent-ink)}
.rq-why.rq-line{align-self:center;font-size:var(--fs-m)}
.rq-why.rq-line>span{display:block;margin-top:20px}
.rq-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;align-items:start}
.rq-pair.one{grid-template-columns:minmax(0,calc(50% - 7px))}
.rq-pair.rq-tall{grid-template-columns:240px minmax(0,1fr)}
.rq-pair.rq-tall>.rq-p{max-width:240px}
.rq-p{margin:0;display:grid;gap:6px;min-width:0}
.rq-p figcaption{font-size:var(--fs-s);color:var(--muted)}
.rq-p figcaption b{color:var(--ink2);font-weight:var(--w-medium)}
.rq-i{position:relative;display:block;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--well)}
.rq-i img{display:block;width:100%;border-radius:calc(var(--r-m) - 1px)}
.rq-hit{position:absolute;inset:0;width:100%;padding:0;border:0;border-radius:inherit;background:none;cursor:crosshair;touch-action:pan-y pinch-zoom}
.rq-off,.rq-mk{position:absolute;box-sizing:border-box;border-radius:var(--r-s);pointer-events:none}
.rq-off{border:2px solid var(--group-you)}
.rq-mk{padding:0;border:2px solid var(--warn-ink);background:color-mix(in srgb,var(--warn-ink) 9%,transparent)}
.rq-mk.all{inset:0;border:0;background:none}
button.rq-mk{cursor:pointer}
button.rq-mk:not(.all),button.rq-mk .rq-n{pointer-events:auto}
.rq-n{position:absolute;right:-10px;top:-10px;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--warn-ink);color:var(--panel);font:normal var(--w-medium) var(--fs-xs)/1 var(--font)}
.rq-n.in{position:static;flex:none}
.rq-np{display:grid}
.rq-np>div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:16px;padding:8px 0;border-bottom:1px solid var(--line)}
.rq-np>div:last-child{border:0}
.rq-np span{color:var(--muted)}
.rq-q{margin:0;border-left:2px solid var(--warn-line);padding-left:10px;color:var(--ink2);max-width:78ch;white-space:pre-wrap;overflow-wrap:anywhere}
.ra{display:grid;gap:14px;margin-top:14px}
.ra .rq-c+.rq-c{padding-top:14px}
.ra .rq-q{white-space:normal;font-size:inherit;line-height:inherit}
.ra .rq-why a{text-decoration:none}
.ra .rq-why a:hover{text-decoration:underline}
.ra .rq-q>:first-child,.ra-w p{margin-top:0}
.ra .rq-q>:last-child,.ra-w p{margin-bottom:0}
.ra-w{display:grid;gap:8px;min-width:0}
.ra-w+.ra-w{margin-top:10px}
.rq-fold{border-top:1px solid var(--line);color:var(--muted)}
.rq-fold summary{display:flex;align-items:center;gap:8px;padding:14px 0;cursor:pointer;list-style:none}
.rq-fold summary::-webkit-details-marker{display:none}
.rq-fold summary svg{flex:none;transition:rotate var(--d-1)}
.rq-fold[open] summary svg{rotate:90deg}
.rq-fold summary b{color:var(--ink);font-weight:var(--w-strong)}
.rq-fold .oz-review{border:0;padding:0 0 20px}
.rq-tag{display:inline-flex;align-items:center;height:24px;padding:0 9px;border-radius:var(--r-pill);background:color-mix(in srgb,var(--group-you) 12%,var(--bg));color:color-mix(in srgb,var(--group-you) 80%,var(--ink));font-size:var(--fs-s);font-weight:var(--w-medium)}
.oz .ph .r.rqh h2{flex:0 1 auto}
.oz .ph .r.rqh>.sp{flex:1}
.oz .sl small.you{color:color-mix(in srgb,var(--group-you) 76%,var(--ink))}
.rq-hint{color:var(--muted)}
.oz.rq-tray{grid-template-rows:none;gap:12px;padding:4px;background:none}
.rq-tray ol{list-style:none;margin:0;padding:0;display:grid;gap:4px}
.rq-tray li button{display:grid;grid-template-columns:20px 64px minmax(0,1fr);gap:9px;align-items:start;width:100%;padding:4px 0;border:0;border-radius:var(--r-s);background:none;color:var(--ink);font:inherit;text-align:left;cursor:pointer;overflow-wrap:anywhere}
.rq-tray li button:hover{background:var(--hover)}
.rq-tray li .c{width:64px;height:44px;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--well) 0 0/cover}
.rq-tray small{display:block;color:var(--muted);font-size:var(--fs-s)}
.rq-tray>.btn{justify-content:center}
.rq-was{display:grid;grid-template-columns:150px minmax(0,1fr) auto;gap:14px;align-items:center;padding:12px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.rq-was .c{height:92px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--well) 0 0/cover}
.rq-was .k{color:var(--accent-ink)}
.rq-was b{color:var(--ink);font-weight:var(--w-strong)}
.rq-was small{display:block;color:var(--muted);font-size:var(--fs-s)}
.rq-sheet{position:fixed;inset:auto 0 0;padding:12px 12px max(12px,env(safe-area-inset-bottom));border:1px solid var(--line2);border-bottom:0;border-radius:var(--r-xl) var(--r-xl) 0 0;background:var(--raise);box-shadow:var(--shadow3)}
.rq-sheet textarea{min-height:90px;font-size:16px}
.rq-sheet button{height:44px;padding-inline:14px;font-size:var(--fs-m)}
.rq-sheet li button{height:20px;padding:0}
@container main (max-width:700px){
.rq-pair,.rq-pair.one{grid-template-columns:minmax(0,1fr)}
.rq-pair.rq-tall{grid-template-columns:240px}
.rq-np>div{grid-template-columns:minmax(0,1fr);gap:2px}
.oz .ph .r.rqh .btn{flex:1 1 auto;order:2}
.oz .ph .r.rqh .oz-drop{flex:0 0 44px;order:1}
.rq-was{grid-template-columns:96px minmax(0,1fr)}
.rq-was .c{height:64px}
.rq-was>.k{grid-column:2}
.rq-say .btn{flex:1 1 100%}
.rq-e>header h3.ep{flex:1 1 100%}
.rq-e>header .sp{display:none}
.rq-e>header .btn{flex:1 1 0;order:10}
.rq-fold summary{flex-wrap:wrap}
.rq-fold summary span{flex:1 1 100%}
}
`;
