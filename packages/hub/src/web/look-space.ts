/** A space's landing (space-overview.ts) and the head every part of a space wears. */
export const SPACE_CSS = `
.space{display:flex;flex-direction:column;gap:26px}
.sp-head{display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap}
.sp-head .ws-mark{width:44px;height:44px;font:400 22px var(--display);letter-spacing:0;border-radius:var(--r-l)}
.sp-words{flex:1 1 360px;display:flex;flex-direction:column;gap:6px;min-width:0}
.sp-words h1{margin:0;font:var(--w-strong) var(--fs-3xl)/1.15 var(--font);letter-spacing:var(--tight)}
.sp-words p{margin:0;color:var(--muted);max-width:720px}
.sp-words .ws-meta{margin:0}
.sp-pulse{display:flex;flex-direction:column;gap:10px;padding-bottom:16px;border-bottom:1px solid var(--line)}
.sp-say{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;margin:0;font:400 22px/1.3 var(--display);color:var(--ink2);letter-spacing:-.005em}
.sp-say b{color:var(--ink);font-weight:650}
.sp-say>.ring,.sp-say>.seal{align-self:center;transform:scale(1.15);margin-right:4px}
.sp-bar{margin-left:26px}
.sp-links{display:inline-flex;flex-wrap:wrap;gap:4px 14px;margin-left:8px;font:var(--w-medium) var(--fs-s) var(--font);letter-spacing:0}
.sp-links a{display:inline-flex;align-items:center;min-height:24px;color:var(--accent-ink);text-decoration:none}
.sp-links span{display:inline-flex;align-items:center;min-height:24px;color:var(--muted)}
.sp-bar{display:flex;gap:2px;height:4px;max-width:420px;border-radius:var(--r-pill);overflow:hidden}
.sp-bar i{display:block}
.sp-bar i:first-child{background:var(--path-emerald)}
.sp-bar i+i{background:color-mix(in srgb,var(--muted) 30%,transparent)}
.sp-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(240px,300px);gap:40px;align-items:start}
.sp-main{display:flex;flex-direction:column;gap:22px;min-width:0}
.sp-group{display:flex;flex-direction:column;scroll-margin-top:64px}
.sp-group>h2{display:flex;align-items:center;gap:8px;margin:0 0 4px;height:32px;padding:0 12px;border-radius:var(--r-m);background:var(--sunken);font:var(--w-medium) var(--fs-m) var(--font);color:var(--ink2)}
.sp-group>h2>span{color:var(--muted);font-weight:400;font-variant-numeric:tabular-nums}
.sp-more{margin-left:auto;display:inline-flex;align-items:center;min-height:24px;min-width:24px;justify-content:center;padding:0 4px;font:var(--w-medium) var(--fs-s) var(--font);color:var(--accent-ink);text-decoration:none}
.rl-sec>h2>.sp-more{margin-left:auto}
.sp-row{display:grid;grid-template-columns:16px 76px minmax(0,1fr) auto;align-items:start;gap:12px;padding:9px 12px;border-radius:var(--r-m);color:var(--ink);text-decoration:none;transition:background-color var(--d-1) var(--ease)}
.sp-row:hover{background:var(--hover)}
.sp-row>.ring,.sp-row>.seal,.sp-row>.ib-key{margin-top:2px}
.sp-t{font-weight:var(--w-medium);line-height:1.4;text-wrap:pretty;min-width:0}
.sp-m .avatar{width:20px;height:20px;font-size:9px}
.sp-m{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-s);white-space:nowrap;line-height:20px}
.sp-size{min-width:28px;text-align:center;font:var(--w-medium) var(--fs-xs)/1 var(--mono);color:var(--muted);padding:4px 5px;border:1px solid var(--line2);border-radius:var(--r-xs)}
.sp-none{margin:0;padding:10px 12px 10px 40px;color:var(--muted);font-size:var(--fs-s)}
.sp-rail{display:flex;flex-direction:column;gap:24px;min-width:0;padding-left:24px;border-left:1px solid var(--line)}
.sp-about{display:flex;flex-direction:column;gap:10px;font-size:var(--fs-s)}
.sp-about .ws-scopes{grid-template-columns:minmax(0,1fr)}
.sp-about .ws-scope{padding:0;border:0;background:none}
.src-mark{display:inline-flex;align-items:center;color:var(--blue-stroke);vertical-align:-2px}
.ws-setup{margin-top:4px;font-size:var(--fs-s);color:var(--ink2)}
.ws-setup summary{cursor:pointer}
.ws-setup ul{margin:4px 0 0;padding-left:18px}
.mv-parts{display:flex;flex-direction:column;margin:0 16px 14px;border:1px solid var(--line);border-radius:var(--r-m);overflow:hidden}
.mv-part+.mv-part{border-top:1px solid var(--line)}
.mv-part summary{display:flex;align-items:baseline;gap:8px;padding:10px 14px;cursor:pointer;font-size:var(--fs-m);list-style:none}
.mv-part summary::-webkit-details-marker{display:none}
.mv-part summary::before{content:'▸';color:var(--muted);width:10px}.mv-part[open] summary::before{content:'▾'}
.mv-part summary span{margin-left:auto;color:var(--muted);font-size:var(--fs-s)}
.mv-part ul{margin:0;padding:0;list-style:none;background:var(--sunken)}
.mv-part li{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:8px 14px 8px 32px;border-top:1px solid var(--line);font-size:var(--fs-s)}
.mv-part li>span:first-child{display:flex;flex-direction:column;gap:2px;min-width:0;overflow-wrap:anywhere}.mv-part li b{font-weight:var(--w-medium)}.mv-part li small{color:var(--muted);font-size:inherit}.mv-part li .pill{flex:none}
.fold-plan{display:flex;flex-direction:column;gap:12px;padding:12px 0 0;border-top:1px solid var(--line)}.fold-plan>p{margin:0 16px;font-size:var(--fs-s);color:var(--ink2)}.fold-plan .mv-parts{margin-bottom:0}
.fold-acts{display:flex;justify-content:flex-end;gap:8px;padding:0 16px 14px}
.ws-mirrors{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none;font-size:var(--fs-s);color:var(--ink2)}
.ws-mirrors li{display:flex;align-items:center;gap:8px}
.set-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 0;border-top:1px solid var(--line)}
.set-row .t{flex:1 1 320px;display:flex;flex-direction:column;gap:2px;min-width:0}
.set-row .t span{color:var(--muted);font-size:var(--fs-s)}
@media (max-width:1080px){.sp-body{grid-template-columns:minmax(0,1fr)}.sp-rail{padding:18px 0 0;border-left:0;border-top:1px solid var(--line)}}
@media (max-width:760px){.sp-row{grid-template-columns:16px minmax(0,1fr) auto;padding:11px 12px}.sp-row>.ib-key{grid-column:2;grid-row:2;margin:0}.sp-row>.sp-t{grid-column:2;grid-row:1}.sp-row>.sp-m{grid-column:3;grid-row:1}.sp-row>.ring,.sp-row>.seal{grid-row:1}.sp-t{font-size:var(--fs-l)}.sp-head .ws-acts{display:none}}
`;
