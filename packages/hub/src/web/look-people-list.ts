/** The look of the People page (VAN-5102): one row for each person, by what they answer for. */
export const PEOPLE_LIST_CSS = `
.ppl{width:100%;max-width:1040px;margin:0 auto}
.ppl header{display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding-bottom:14px}
.ppl h1{margin:0;font:400 28px/1.1 var(--display);letter-spacing:0}
.ppl-find{display:flex;gap:8px;align-items:center;margin-left:auto;width:300px;height:34px;padding:0 12px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--raise);color:var(--muted)}
.ppl-find:focus-within{border-color:var(--accent)}
.ppl-find input{flex:1;min-width:0;height:100%;padding:0;border:0;outline:none;background:none;color:var(--ink);font:inherit;font-size:var(--fs-s)}
.ppl-find input:focus-visible{box-shadow:none}
.ppl-find input::placeholder{color:var(--muted)}
.ppl h2{display:flex;gap:8px;margin:14px 0 0;padding:8px 0;font:var(--w-strong) var(--fs-s)/1.4 var(--font);color:var(--ink2);letter-spacing:0}
.ppl h2 span{font-weight:400;font-variant-numeric:tabular-nums}
.ppl ul{list-style:none;margin:0;padding:0}
.ppl-rows>li{display:grid;grid-template-columns:minmax(200px,1.1fr) minmax(170px,1fr) minmax(150px,1fr) 118px;grid-template-areas:"who does ask badges";gap:18px;align-items:center;padding:11px 0;border-top:1px solid var(--line)}
.ppl-w{grid-area:who;display:flex;gap:12px;align-items:center;min-width:0}
.ppl-w>div{min-width:0}
.ppl-w .avatar.face{flex:none;margin:0}
.ppl-w a{display:block;color:var(--ink);font-weight:var(--w-strong);text-decoration:none;overflow-wrap:anywhere}
.ppl-w a:hover{text-decoration:underline;text-underline-offset:2px}
.ppl-w div>span,.ppl-does{color:var(--ink2);font-size:var(--fs-s);line-height:1.4}
.ppl .ppl-does{grid-area:does;margin:0;text-wrap:pretty}
.ppl .ppl-ask{grid-area:ask;display:flex;flex-wrap:wrap;gap:5px}
.ppl-ask li{padding:1px 8px;border:1px solid var(--line2);border-radius:var(--r-pill);font-size:var(--fs-s);overflow-wrap:anywhere}
.ppl-b{grid-area:badges;display:flex;gap:4px;justify-content:flex-end}
.ppl-none{margin:28px 0 0;color:var(--ink2)}
@media (max-width:760px){.ppl-find{width:100%;height:40px;margin:0}.ppl-rows>li{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"who badges" "does does" "ask ask";gap:4px 12px}.ppl-does,.ppl .ppl-ask{padding-left:40px}}
`;
