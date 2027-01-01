/** The look of badges wherever they show (VAN-5102): the marks a badge wears, the card in the corner, the card over a face, and the prestige card. */
const ring = (level: 1 | 2 | 3): string => `.bd-rare-${level}{box-shadow:0 0 0 1.4px var(--bd-m${level}-3),0 0 0 3.4px var(--panel),0 0 0 4.2px var(--bd-m${level}-2)}`;

export const BADGES_CSS = `
.bd-defs{position:absolute;overflow:hidden}
.bdg{position:relative;display:inline-block;flex:none;line-height:0}
.bdg>svg:first-child{display:block;overflow:visible}
.bd-mark{position:absolute;right:-5px;top:-4px;z-index:1}
.bd-rare{border-radius:var(--r-pill);margin:5px}
${ring(1)}${ring(2)}${ring(3)}
.bd-open{position:relative;flex:none;display:inline-flex;padding:0;border:0;border-radius:var(--r-m);background:none;color:inherit;font:inherit;line-height:0;cursor:pointer;-webkit-tap-highlight-color:transparent}
.bd-edge{font:650 6.1px var(--font);letter-spacing:.95px}
.bd-many{font:650 11px var(--font)}
.bd-pin{flex:none;display:block}
.bd-pin.off{color:var(--ink2)}
.bd-c-start{--c:var(--bd-start)}.bd-c-day{--c:var(--bd-day)}.bd-c-write{--c:var(--bd-write)}.bd-c-work{--c:var(--bd-work)}.bd-c-plan{--c:var(--bd-plan)}.bd-c-desk{--c:var(--bd-desk)}.bd-c-decide{--c:var(--bd-decide)}.bd-c-agents{--c:var(--bd-agents)}.bd-c-account{--c:var(--bd-account)}.bd-c-admin{--c:var(--bd-admin)}.bd-c-across{--c:var(--bd-across)}
.rb-new{position:absolute;top:0;right:0;width:9px;height:9px;border-radius:var(--r-pill);background:var(--accent);box-shadow:0 0 0 2px var(--bg)}
[data-who]{cursor:pointer}
a [data-who],button [data-who]{cursor:inherit}
.p-name[data-who]:hover{text-decoration:underline;text-underline-offset:2px}
a .p-name[data-who]:hover,button .p-name[data-who]:hover{text-decoration:inherit}
.bp-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.bp-chips{display:flex;flex-wrap:wrap;gap:6px}
.bp-chips button{padding:3px 11px;border:1px solid var(--line2);border-radius:var(--r-pill);background:none;color:var(--ink);font:var(--w-medium) var(--fs-s)/18px var(--font);cursor:pointer}
.bp-chips button:hover{background:var(--hover)}
.bp-chips button[aria-pressed=true]{background:var(--ink);border-color:var(--ink);color:var(--panel)}
.bp-prestige{display:grid;grid-template-columns:150px minmax(0,1fr);gap:24px;align-items:center;padding:18px 0}
.bp-prestige>.bdg{justify-self:center}
.bp-prestige h3{margin:0;font:400 28px/1.1 var(--display);letter-spacing:0}
.bp-prestige p{margin:8px 0 0;max-width:68ch;text-wrap:pretty}
.bp-prestige .q{color:var(--ink2)}
.bp-first{list-style:none;margin:28px 0 0;padding:0;display:grid;gap:12px}
.bp-first li{display:flex;gap:12px;align-items:center}
.bp-first span{flex:1;min-width:0}
.bp-first b{display:block;font-weight:var(--w-strong)}
.bp-first small{color:var(--ink2);font-size:var(--fs-m)}
.bp-first em{color:var(--muted);font-style:normal;font-size:var(--fs-s)}
.gq-badge{display:flex;gap:14px;align-items:center;margin:16px 0}
.gq-badge b{display:block;font-weight:var(--w-strong)}
.gq-badge small{color:var(--ink2);font-size:var(--fs-m)}
.bn{position:fixed;left:84px;bottom:16px;z-index:46;width:min(400px,calc(100vw - 32px));max-height:min(560px,calc(100dvh - 32px));overflow-y:auto;padding:0 14px;border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow3)}
.bn header{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:10px 0 9px;border-bottom:1px solid var(--line)}
.bn header b,.bn h3{font-size:var(--fs-m);font-weight:var(--w-strong)}
.bn h3{margin:0;padding:12px 0 8px;border-bottom:1px solid var(--line);color:var(--ink2)}
.bn ul{list-style:none;margin:0;padding:0}
.bn li{display:flex;gap:14px;align-items:center;padding:11px 0}
.bn li+li{border-top:1px solid var(--line)}
.bn li>div{min-width:0;flex:1}
.bn li .bd-pin{margin:0 4px}
.bn p{margin:0;line-height:1.45;color:var(--ink2);overflow-wrap:anywhere}
.bn p b{color:var(--ink);font-weight:var(--w-strong)}
.bn p:first-child{font-size:var(--fs-m)}
.bn p+p{font-size:var(--fs-s)}
.bn a{color:var(--accent-ink);text-decoration:none}
.bn a:hover{text-decoration:underline;text-underline-offset:2px}
.bn-more{display:block;padding:10px 0;border-top:1px solid var(--line)}
.bn>.bn-more:first-child{border-top:0}
.bn footer{display:flex;justify-content:space-between;gap:12px;padding:10px 0 12px;border-top:1px solid var(--line)}
.bn footer button{padding:0;border:0;background:none;color:var(--ink2);font:inherit;cursor:pointer}
.bn footer button:hover{color:var(--ink);text-decoration:underline;text-underline-offset:2px}
.fc{position:fixed;z-index:80;width:max-content;min-width:220px;max-width:300px;display:grid;gap:10px;padding:14px;border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow3);line-height:1.4}
.fc-who{display:flex;gap:12px;align-items:center}
.fc-who .avatar.face{width:40px;height:40px;font-size:14px;margin:0;box-shadow:none}
.fc-who a{display:block;color:var(--ink);font-weight:var(--w-strong);text-decoration:none}
.fc-who span{color:var(--ink2);font-size:var(--fs-s)}
.fc-who .avatar span{color:inherit;font-size:inherit}
.fc p{margin:0;color:var(--ink2)}
.fc p a{color:var(--accent-ink);text-decoration:none}
.fc a:hover{text-decoration:underline;text-underline-offset:2px}
.bc:focus{outline:none}
.bc{position:fixed;z-index:82;width:300px;max-width:calc(100vw - 16px);padding:16px;border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow3);line-height:1.45}
.bc-h{display:flex;gap:14px;align-items:center}
.bc-h b{display:block;font:400 22px/1.1 var(--display)}
.bc-h span:not(.bdg){color:var(--ink2);font-size:var(--fs-s)}
.bc p,.bc ul,.bc ol{margin:0;padding:0;list-style:none}
.bc .bc-does{margin-top:12px;font-size:var(--fs-m);text-wrap:pretty}
.bc .bc-levels{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:14px}
.bc-levels li{display:grid;gap:3px;color:var(--muted);font-size:var(--fs-s)}
.bc-levels i{height:4px;border-radius:var(--r-pill);background:var(--line2)}
.bc-levels .got{color:var(--ink)}
.bc-levels .got .bc-m1{background:var(--bd-m1-2)}.bc-levels .got .bc-m2{background:var(--bd-m2-2)}.bc-levels .got .bc-m3{background:var(--bd-m3-2)}
.bc-levels b{font-weight:var(--w-strong);font-variant-numeric:tabular-nums}
.bc .bc-next{display:grid;gap:4px;margin-top:12px;color:var(--ink2);font-size:var(--fs-s);font-variant-numeric:tabular-nums}
.bc-next progress{width:100%}
.bc .bc-facts{display:grid;gap:2px;margin-top:12px;color:var(--ink2);font-size:var(--fs-s)}
.bc>.btn{margin-top:12px}
.fc-badges{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.fc-badges li{display:grid;grid-template-columns:38px minmax(0,1fr);gap:12px;align-items:center}
.fc-badges b{display:block;font-weight:var(--w-strong)}
.fc-badges li>div span{color:var(--ink2);font-size:var(--fs-s);line-height:1.4;display:block}
@media (max-width:760px){.bn{left:12px;right:12px;width:auto;bottom:calc(68px + env(safe-area-inset-bottom))}.bp-prestige{grid-template-columns:minmax(0,1fr)}.bp-prestige>.bdg{justify-self:start}}
`;
