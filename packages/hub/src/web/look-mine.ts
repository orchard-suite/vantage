/**
 * My work's look (VAN-5044 point 4, VAN-5045, the approved site plan):
 * three small cards on top (the reader's move, what is coming, their
 * orders), the year's goals in one line that opens, then the list with
 * the row every list shares. On a narrow screen the cards stack; on a
 * phone they are one line of facts that scrolls sideways, and the lens
 * moves from the header onto the control line (VAN-5067).
 */
export const MINE_CSS = `
.mw-page{display:flex;flex-direction:column;gap:16px;width:100%;padding:8px 0 48px}
.mw-cards{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1.1fr);gap:12px}
.mw-card{display:flex;flex-direction:column;gap:10px;min-width:0;padding:16px 18px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.mw-card h2{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0;font:var(--w-medium) var(--fs-s)/1.3 var(--font);color:var(--ink2)}
.mw-card h2 a{font-weight:400;color:var(--muted);text-decoration:none}
.mw-card h2 a:hover{color:var(--ink)}
.mw-n{margin:0;font:400 var(--fs-3xl)/1 var(--display);color:var(--ink)}
.mw-bar{position:relative;height:6px;border-radius:var(--r-pill);background:var(--sunken);overflow:hidden}
.mw-bar i{position:absolute;inset:0 auto 0 0;border-radius:inherit;background:var(--faint)}
.mw-bar[data-tone=accent] i{background:var(--accent)}
.mw-ords ul{display:flex;flex-direction:column;margin:0;padding:0;list-style:none}
.mw-ords li{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;padding:6px 0;font-size:var(--fs-s)}
.mw-ords li+li{border-top:1px solid var(--line)}
.mw-ords li i{width:8px;height:8px;transform:rotate(45deg);border:1.5px solid var(--accent-ink);border-radius:var(--r-2xs)}
.mw-ords li a{min-width:0;overflow:hidden;color:var(--ink);text-overflow:ellipsis;white-space:nowrap;text-decoration:none}
.mw-ords li a:hover{text-decoration:underline;text-underline-offset:3px}
.mw-ords li span{color:var(--muted);white-space:nowrap}
.mw-ords li span[data-tone=ask]{color:var(--accent-ink)}
.mw-none{margin:0;font-size:var(--fs-s);color:var(--faint)}
.mw-goals{border-block:1px solid var(--line)}
.mw-goals>summary{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;min-height:44px;padding:8px 0;cursor:pointer;list-style:none}
.mw-goals>summary::-webkit-details-marker{display:none}
.mw-goals>summary>svg{color:var(--muted)}
.mw-goals[open]>summary>svg{transform:rotate(180deg)}
.mw-goals>.td-goals{padding:4px 0 14px;max-width:900px}
.mw-gy{font:var(--w-medium) var(--fs-m)/1.3 var(--font);color:var(--ink)}
.mw-gb{font:var(--w-medium) var(--fs-s)/1.3 var(--font);color:var(--ok-ink)}
.mw-gb.behind{color:var(--warn-ink)}
.mw-gm{display:flex;flex:1 1 160px;gap:4px;max-width:440px}
.mw-gm i{flex:1;height:5px;border-radius:var(--r-pill);background:var(--ok-ink)}
.mw-gm i.behind{background:var(--warn-ink)}
.mw-gd{margin-left:auto;font-size:var(--fs-s);color:var(--muted)}
@container main (max-width:899px){
.mw-cards{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.mw-ords{grid-column:1/-1}
}
.mw-lens-ph{display:none}
@container main (max-width:640px){
.mw-page>.phead>.pacts{display:none}
.mw-lens-ph{display:inline-flex}
.mw-cards{display:flex;flex-wrap:nowrap;gap:16px;overflow-x:auto;scrollbar-width:none}
.mw-cards>.mw-card{flex:none;flex-direction:row;align-items:baseline;gap:6px;padding:0;border:0;border-radius:0;background:none}
.mw-card h2{font-weight:400;color:var(--muted)}
.mw-card .mw-n{order:-1;font:var(--w-strong) var(--fs-m)/1.3 var(--font)}
.mw-bar{display:none}
.mw-ords ul{flex-direction:row;gap:12px}
.mw-ords li{display:flex;gap:6px;padding:0;border:0}
.mw-ords li+li{border:0}
.mw-ords li a{white-space:nowrap}
}
@container main (max-width:479px){
.mw-ords li a,.mw-card h2 a,.mw-gd{min-height:24px;line-height:24px}
}
`;
