/**
 * The interface kit page's own layout (/kit, the app's kit view): its
 * panels and the demo rows inside them. The parts it shows are the kit's.
 */
export const KIT_CSS = `
.k-page{max-width:1280px;margin:0 auto;padding:48px 40px 72px;display:flex;flex-direction:column;gap:28px}
.k-head{display:flex;align-items:flex-end;gap:24px;flex-wrap:wrap}
.k-head h1{margin:8px 0 8px;font:700 40px/44px var(--display);letter-spacing:-.02em}
.k-head p{margin:0;font:510 18px/26px var(--display);color:var(--ink2);max-width:620px}
.k-chips{margin-left:auto;display:flex;gap:8px}.k-chips span{width:28px;height:28px;border-radius:var(--r-m);border:1px solid var(--line2)}
.k-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(560px,100%),1fr));gap:20px}
.k-panel{background:var(--panel);border:1px solid var(--line);border-radius:var(--r-l);padding:20px;display:flex;flex-direction:column;gap:16px;min-width:0}
.k-wide{grid-column:1/-1}
.k-ph{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}.k-ph h2{margin:0;font-size:15px;font-weight:590;letter-spacing:var(--tight)}
.k-line{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.k-top{align-items:flex-start;gap:20px}
.k-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.k-set{border:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}.k-set legend{padding:0 0 8px}
.k-row{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--line)}
.k-col{display:flex;flex-direction:column;min-width:0}.k-gap{gap:14px}.k-grow{flex:1;min-width:220px}.k-push{margin-left:auto}.k-fill{flex:1}
.k-strong{font-size:13px;font-weight:510}.k-muted{color:var(--muted);font-size:12px;font-weight:590}.k-okt{color:var(--ok-ink);font-size:12px;font-weight:590}
.k-split{display:flex;justify-content:space-between;font-size:12.5px}.k-accent{color:var(--accent)}.k-ok{color:var(--emerald-stroke);display:flex}
.k-detail{display:inline-flex;align-items:center;gap:8px;height:32px;padding:0 10px;border-radius:var(--r-m);border:1px solid var(--line);background:var(--raise)}
.k-box{padding:8px;border-radius:var(--r-ml);background:var(--panel);border:1px solid var(--line)}
.k-palette{max-width:640px;width:100%;margin:0 auto;padding:0;border-radius:var(--r-l);overflow:hidden}
.k-pal-in{display:flex;align-items:center;gap:10px;height:52px;padding:0 16px;border-bottom:1px solid var(--line);color:var(--muted)}
.k-pal-in input{flex:1;border:none;background:none;outline:none;font:400 15px var(--font);color:var(--ink)}
.k-pal-list{padding:8px}.k-pal-list .k-hit{height:44px}
.k-pal-list mark{background:var(--warn-bg);color:var(--warn-ink);border-radius:var(--r-xs);padding:0 1px}
.k-dotbox{width:26px;height:26px;flex:none;border-radius:var(--r-s);background:var(--f-fill);border:1.25px solid var(--f-stroke)}
@media (max-width:700px){.k-page{padding:28px 16px 48px}.k-two{grid-template-columns:1fr}.k-head h1{font-size:30px;line-height:34px}}
.k-c-bg{background:var(--bg)}.k-c-panel{background:var(--panel)}.k-c-ink{background:var(--ink)}.k-c-accent{background:var(--accent)}.k-c-soft{background:var(--accent-soft)}
.k-chips .k-mark{display:flex;width:auto;height:auto;border:none}
.k-flat{border-radius:0}.k-sk1{height:10px;width:70%}.k-sk2{height:8px;width:45%}
`;
