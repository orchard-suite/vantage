/** A conflict between records: its page (conflict-page.ts) and its fix, which the Desk's stage shows too (conflict-fix.ts). */
export const CONFLICT_CSS = `
.cf-page{width:100%;max-width:760px;margin:0 auto;display:flex;flex-direction:column;gap:28px}
.cf-eyebrow{margin:0;font:510 var(--fs-xs) var(--mono);color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.cf-page .phead h1{text-wrap:balance}
.cf-page .phead h1 a.key{font-size:.8em;color:var(--ink);vertical-align:baseline;min-height:0}
.cf-sure{display:inline-flex;align-items:center;gap:6px}
.cf-steps{display:inline-flex;gap:2px}
.cf-steps i{width:6px;height:10px;border-radius:var(--r-xs);background:var(--line2)}
.cf-steps i.on{background:var(--accent)}
.cf-outcome{display:flex;align-items:flex-start;gap:8px;margin:4px 0 0;padding:10px 14px;border-radius:var(--r-m);background:var(--ok-bg);color:var(--ok-ink);font-size:14px;line-height:21px}
.cf-outcome svg{flex:none;margin-top:3px}
.cf-outcome p,.cf-waits{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;margin:0}
.cf-outcome q{font-style:italic}
.cf-outcome.cf-declined{background:var(--warn-bg);color:var(--warn-ink)}
.cf-sec{display:flex;flex-direction:column;gap:10px;font-size:14px;line-height:22px}
.cf-sec>h2{margin:0;font:600 15px/22px var(--font);letter-spacing:var(--tight)}
.cf-sec p,.cf-sec ul,.cf-sec ol{margin:0}
.cf-sec code{font:510 .92em var(--mono);padding:1px 4px;border-radius:var(--r-xs);background:var(--sunken)}
.cf-against{padding:14px 16px;border-radius:var(--r-l);background:var(--sunken);border-left:3px solid var(--warn-line)}
.cf-cards{display:flex;flex-direction:column;gap:12px}
.cf-rec{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);min-width:0}
.cf-rec>header{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.cf-rec>h3{margin:0;font:590 15px/22px var(--font)}
.cf-day{margin-left:auto;font-size:12px;color:var(--faint)}
.cf-tag{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:var(--r-pill);background:var(--sunken);color:var(--muted);font:510 12px var(--font);white-space:nowrap}
.cf-changes{background:var(--warn-bg);color:var(--warn-ink)}
.cf-stands,.cf-new{background:var(--ok-bg);color:var(--ok-ink)}
.cf-in{margin:0;font-size:12px;color:var(--faint)}
.cf-moved{margin:0;font-size:13px;color:var(--warn-ink)}
.cf-redline{font-size:14px;line-height:22px}
.cf-redline p,.cf-redline ul,.cf-redline ol{margin:0}
.cf-redline p+p,.cf-redline p+ul,.cf-redline ul+p{margin-top:8px}
.cf-also{display:flex;flex-direction:column;gap:6px;margin-top:10px;font-size:13px;color:var(--muted)}
.cf-also p,.cf-also ul{margin:0}
.cf-also ul{padding:0;list-style:none;display:flex;flex-direction:column;gap:4px}
.cf-also li{display:flex;gap:8px;align-items:baseline;min-width:0}
.cf-also li a{white-space:nowrap}
.cf-also li span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cf-redline ul,.cf-redline ol{padding-left:20px;display:flex;flex-direction:column;gap:8px}
.cf-redline li:not(:has(ins)){color:var(--faint)}
.cf-redline li:not(:has(ins)) strong{color:var(--muted)}
.cf-rec del{text-decoration:line-through;text-decoration-color:var(--bad-ink);color:var(--bad-ink);background:var(--bad-bg);border-radius:var(--r-xs);padding:1px 2px}
.cf-rec ins{text-decoration:none;color:var(--ok-ink);background:var(--ok-bg);border-radius:var(--r-xs);padding:1px 2px}
.cf-quote{margin:0;padding:2px 0 2px 12px;border-left:3px solid var(--line2);font-size:14px;line-height:22px}
.cf-is-stands .cf-quote{border-left-color:var(--ok-ink)}
.cf-whole{font-size:13px;line-height:20px;color:var(--muted)}
.cf-whole summary{cursor:pointer;width:max-content;max-width:100%}
.cf-whole[open] summary{margin-bottom:8px}
.cf-whole p,.cf-whole ul{margin:0 0 8px}
.cf-dock{position:sticky;bottom:12px;z-index:5;display:flex;flex-direction:column;gap:10px;padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow2),0 0 0 12px var(--bg)}
.cf-acts{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.cf-acts form{display:contents}
.cf-acts .btn[aria-expanded=true]{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.cf-other{margin-left:auto;font-size:13px;color:var(--faint)}
.cf-note{display:flex;gap:8px}
.cf-note .field{flex:1}
.cf-waits{font-size:14px;color:var(--ink2)}
.cf-dock .alert{margin:0}
@media (max-width:640px){
.cf-dock{bottom:calc(61px + env(safe-area-inset-bottom));margin:0 -16px;border-width:1px 0 0;border-radius:0;box-shadow:none}
.cf-acts .btn{flex:1}
.cf-other{margin-left:0;width:100%}
.cf-note{flex-direction:column}
.cf-rec>header a.key{min-height:44px;min-width:44px}
}
`;
