/**
 * The start ask (the app's start-ask.tsx): what starting an item now would
 * do, floated under the row it asks about, each warning with its fixes.
 */
export const START_ASK_CSS = `
.pr-anchor{position:relative;height:0;z-index:3}
.pr-pop{position:absolute;right:14px;top:-4px;width:470px;max-width:calc(100% - 28px);background:var(--raise);border:1px solid var(--line2);border-radius:var(--r-l);box-shadow:var(--shadow3);padding:14px 16px}
.pr-pop h4{margin:0 0 2px;font-size:15px}
.pr-pops{color:var(--muted);font-size:12.5px;margin-bottom:10px}
.pr-w{display:grid;grid-template-columns:22px 1fr;gap:10px;padding:10px 0;border-top:1px solid var(--line)}
.pr-i{width:20px;height:20px;border-radius:50%;background:var(--warn-bg);border:1px solid var(--warn-line);color:var(--warn-ink);font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center}
.pr-w p{margin:0 0 7px;font-size:13px;color:var(--ink2)}
.pr-acts{display:flex;flex-wrap:wrap;gap:8px}
.pr-wall{margin-top:4px;padding:9px 11px;border-radius:var(--r-m);background:var(--bg);border:1px solid var(--line);font-size:12.5px;color:var(--ink2);display:grid;grid-template-columns:auto 1fr 1fr;gap:6px 16px;align-items:start}
.pr-wall b{font-weight:var(--w-strong)}
.pr-foot{display:flex;gap:10px;margin-top:10px;justify-content:flex-end}
`;
