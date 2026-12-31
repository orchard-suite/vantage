/** What a claim rests on (VAN-3221): its reasons, the one that broke, and its own page. */
export const RESTS_CSS = `
.ro{display:flex;flex-direction:column;gap:10px;font-size:14px;line-height:22px}
.ro p,.ro ul{margin:0}
.ro-moved{display:flex;gap:8px;padding:8px 12px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink)}
.ro-moved svg{flex:none;margin-top:4px}
.ro-moved span{min-width:0;overflow-wrap:anywhere}
.ro-stands{color:var(--ink2)}
.ro ul{list-style:none;padding:0;display:flex;flex-direction:column;gap:10px}
.ro-line{border-left:2px solid var(--line2);padding-left:14px;min-width:0;overflow-wrap:anywhere}
.ro-line.out{border-left-color:var(--warn-line)}
.ro-line q{font-style:italic}
.ro-line small{display:block;color:var(--muted);font-size:var(--fs-s)}
.ro-line summary{cursor:pointer;color:var(--muted);font-size:var(--fs-s);min-height:24px}
.ro-line details>ul{margin-top:8px}
.ro a{color:var(--accent-ink)}
.why-page{width:100%;max-width:760px;margin:0 auto;display:flex;flex-direction:column;gap:28px}
.why-page section{display:flex;flex-direction:column;gap:10px;min-width:0}
.why-page h2{margin:0;font:600 15px/22px var(--font);letter-spacing:var(--tight);overflow-wrap:anywhere}
.why-page h2 a{color:var(--ink)}
.why-page h3{margin:6px 0 0;font:590 14px/22px var(--font)}
.why-page h3+ul{margin-top:8px}
`;
