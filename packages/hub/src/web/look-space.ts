/** A space's landing (space-overview.ts) and the head every part of a space wears. */
export const SPACE_CSS = `
.space{display:flex;flex-direction:column;gap:26px}
.sp-head{display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap}
.sp-head .ws-mark{width:44px;height:44px;font:var(--w-strong) 20px var(--font);border-radius:var(--r-l)}
.sp-words{flex:1 1 360px;display:flex;flex-direction:column;gap:6px;min-width:0}
.sp-words h1{margin:0;font:var(--w-strong) var(--fs-3xl)/1.15 var(--font);letter-spacing:var(--tight)}
.sp-words p{margin:0;color:var(--muted);max-width:720px}
.sp-words .ws-meta{margin:0}
.sp-health{display:flex;flex-direction:column;gap:10px}
.sp-bar{display:flex;gap:2px;height:6px;border-radius:var(--r-pill);overflow:hidden;background:var(--line)}
.sp-bar i{display:block;min-width:3px}
.sp-bar .done{background:var(--path-emerald)}
.sp-bar .in-progress{background:var(--path-amber)}
.sp-bar .not-started{background:var(--line2)}
.sp-bar .parked{background:var(--faint)}
.sp-key{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;font-size:var(--fs-s);color:var(--ink2)}
.sp-key>span{display:inline-flex;align-items:center;gap:6px}
.sp-key .ring{width:11px;height:11px}
.sp-key .ring.done::after{left:2.5px;top:.5px;width:3px;height:5px}
.sp-total{margin-left:auto;color:var(--faint)}
.sp-lanes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;align-items:start}
.sp-lane{display:flex;flex-direction:column;gap:6px;min-width:0}
.sp-lane>h2{display:flex;align-items:center;gap:8px;margin:0 0 2px;padding:0 2px;font:var(--w-medium) var(--fs-m)/1 var(--font);color:var(--ink2)}
.sp-lane>h2>span{color:var(--faint);font-weight:400}
.sp-item{display:grid;grid-template-columns:16px minmax(0,1fr);gap:6px 10px;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel);color:var(--ink);text-decoration:none;transition:border-color var(--d-1) var(--ease),background-color var(--d-1) var(--ease)}
.sp-item:hover{border-color:var(--line2);background:var(--hover)}
.sp-item>.ring{margin-top:2px}
.sp-t{font-weight:var(--w-medium);line-height:1.38}
.sp-m{grid-column:2;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:var(--fs-s);color:var(--faint)}
.sp-none{margin:0;padding:12px;border:1px dashed var(--line2);border-radius:var(--r-m);color:var(--faint);font-size:var(--fs-s)}
.sp-docs{display:flex;flex-direction:column;gap:12px}
.sp-docs .lib-head .link{margin-left:auto;display:inline-flex;align-items:center;min-height:24px}
.sp-about{border-top:1px solid var(--line);padding-top:16px}
.part-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.part-head h1{margin:0;font:var(--w-strong) var(--fs-2xl)/1.2 var(--font);letter-spacing:var(--tight)}
.part-head .ws-acts{margin-left:auto}
.src-mark{display:inline-flex;align-items:center;color:var(--blue-stroke);vertical-align:-2px}
.ws-lock{display:flex;align-items:center;gap:8px;padding:10px 14px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--panel);color:var(--ink2);font-size:var(--fs-s)}
.ws-lock svg{flex:none;color:var(--muted)}
.ws-mirrors{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none;font-size:var(--fs-s);color:var(--ink2)}
.ws-mirrors li{display:flex;align-items:center;gap:8px}
.side .nav a.nested{padding-left:28px}
.set-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 0;border-top:1px solid var(--line)}
.set-row .t{flex:1 1 320px;display:flex;flex-direction:column;gap:2px;min-width:0}
.set-row .t span{color:var(--muted);font-size:var(--fs-s)}
@media (max-width:1100px){.sp-lanes{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:760px){.sp-lanes{grid-template-columns:minmax(0,1fr)}.sp-total{margin-left:0}}
`;
