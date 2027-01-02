/**
 * How the notes of a thing look (VAN-5017), wherever they stand: on a work
 * item, a request, a record, and in the panel beside a diagram. Each group
 * is named beside its rows; a row is one line that opens to the words under
 * it. The notes lay themselves out by the room they have, so the panel and
 * a phone read the same.
 */
export const NOTES_CSS = `
.nt{container:nt/inline-size;font-size:14px;line-height:1.55;color:var(--ink2)}
.nt :is(.nt-g>ul,.hi ol,.nt-turns,.nt-files,.nt-names,.nt-re){list-style:none;margin:0;padding:0}
.nt p{margin:0}
.nt .nt-g>h3{margin:0;padding-top:12px;font:600 13px/22px var(--font);letter-spacing:0;text-transform:none;color:var(--muted)}
.nt .nt-g.is-open>h3{color:var(--accent-ink)}
.nt time{color:var(--muted);font-size:13px;white-space:nowrap}
.nt .oi-link{display:inline-flex;align-items:center;min-width:0;min-height:24px;padding:0;border:0;background:none;color:var(--muted);font:inherit;font-size:13px;text-align:left;text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px;cursor:pointer}
.nt .oi-link:hover{color:var(--ink);text-decoration-color:currentColor}
.nt a:is(.v-key,.key){white-space:nowrap}
.nt .src-mark{display:inline-grid;color:var(--muted)}
/* The boxes that write. */
.nt-field{position:relative;width:100%}
.nt-field .field,.nt-settle .field{display:block;width:100%;max-width:none;box-sizing:border-box;height:auto;max-height:40vh;resize:none;field-sizing:content;padding:9px 12px;font-size:14px;line-height:20px}
.nt-say{margin:0 0 18px}
.nt-say .field{min-height:40px}
.nt-foot{display:none;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-top:8px;font-size:13px;color:var(--muted)}
.nt-foot>.btn{flex:none}
.nt-foot>.btn.ghost:first-of-type{margin-left:-12px}
.nt-say:is(.on,:focus-within) .nt-foot{display:flex}
.nt-files{display:flex;flex-wrap:wrap;gap:6px;font-size:13px}
.nt .nt-files{margin-top:8px}
.nt-files li{display:inline-flex;align-items:center;gap:4px;min-width:0;overflow-wrap:anywhere}
.nt-to{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;width:100%;margin-top:8px;font-size:13px;color:var(--muted)}
.nt-settle .nt-to{margin-top:0}
.nt-who{display:inline-flex;align-items:center;max-width:100%;padding-left:10px;border-radius:var(--r-m);background:var(--accent-soft);color:var(--ink);overflow-wrap:anywhere}
.nt-to .field{flex:1 1 220px;min-width:0;min-height:0;height:32px;padding:0 10px;font-size:13px}
.nt-to small{flex-basis:100%;font-size:13px}
.nt-about{display:none;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px;font-size:13px;color:var(--muted)}
.nt-say:is(.on,:focus-within) .nt-about{display:flex}
.nt .v-chip-x{min-width:24px;min-height:24px;margin-right:-8px}
.nt-names{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:60;max-height:240px;overflow-y:auto;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--raise);box-shadow:var(--shadow2)}
.nt .nt-names{padding:4px}
.nt-names li{padding:6px 10px;border-radius:var(--r-s);color:var(--ink);font-size:13px;line-height:20px;cursor:pointer}
.nt-names li:is(:hover,[aria-selected=true]){background:var(--hover)}
.nt-settle{display:flex;flex-direction:column;align-items:flex-start;gap:8px;margin-top:4px}
.nt-settle textarea.field{min-height:60px}
.nt-two{display:flex;flex-wrap:wrap;gap:8px}
/* A group, and its rows. */
.nt-g{display:grid;grid-template-columns:92px minmax(0,1fr);gap:0 16px;border-top:1px solid var(--line2)}
.nt .nt-g>.nt-more{grid-column:2;justify-self:start;margin:4px 0 14px 32px}
.nt-r+.nt-r{border-top:1px solid var(--line)}
.nt-pop{padding:0 10px}
.nt.nt-pop>ul{list-style:none;margin:0;padding:0}
.nt-pop .nt-in{padding-bottom:6px}
.nt-names small{margin-left:8px;color:var(--muted);font-size:13px}
.nt-b{display:grid;grid-template-columns:20px minmax(0,1fr) auto 10px;gap:0 12px;align-items:start;width:100%;padding:11px 0;border:0;background:none;font:inherit;line-height:22px;color:inherit;text-align:left;cursor:pointer}
.nt-l{display:grid;place-items:center;height:22px}
.nt-f{display:grid;place-items:center;transform:scale(.84)}
.nt-t{min-width:0;display:flex;flex-direction:column;gap:1px;overflow-wrap:anywhere}
.nt-h{color:var(--ink);text-wrap:pretty}
.nt-r:is(.open,.decided) .nt-h{font-weight:590}
.nt-r.quiet .nt-h{color:var(--ink2)}
.nt-s{color:var(--muted);font-size:13px;line-height:22px}
.nt-at{font-size:13px;line-height:22px;color:var(--muted);text-align:right}
.nt-ch{width:7px;height:7px;margin:6px 0 0;border:solid var(--faint);border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
.nt-r.on>.nt-b>.nt-ch{transform:translateY(3px) rotate(225deg)}
.nt-b:hover .nt-h{text-decoration:underline 1px;text-underline-offset:3px}
.nt-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--accent)}
.nt-dot.nt-ring{box-sizing:border-box;width:9px;height:9px;background:none;border:2px solid var(--muted)}
.nt-ok{display:block;flex:none;width:11px;height:6px;border:solid var(--ok-fill);border-width:0 0 2px 2px;transform:translateY(-2px) rotate(-45deg)}
.nt-new{font:590 12px/1 var(--font);color:var(--accent-ink)}
/* An opened row. */
.nt-in{display:flex;flex-direction:column;gap:9px;max-width:min(100%,592px);box-sizing:border-box;padding:0 0 18px 32px;color:var(--ink);line-height:22px}
.nt-r.quiet>.nt-in{max-width:none}
.nt-one{display:flex;flex-direction:column;gap:9px;min-width:0}
.nt-one+.nt-one{margin-top:8px}
.nt-by{display:flex;flex-wrap:wrap;align-items:center;gap:0 8px;font-size:13px;color:var(--muted)}
.nt-by b{font-weight:590;color:var(--ink)}
.nt-by>b+time{margin-left:8px}
.nt-w{display:flex;flex-direction:column;gap:9px;min-width:0}
.nt-w>*{max-width:540px;margin:0;text-wrap:pretty}
.nt-w>:is(pre,table){max-width:100%;overflow-x:auto}
.nt-w :is(p,li){overflow-wrap:anywhere}
.nt-w table{border-collapse:collapse}
.nt-w :is(th,td){padding:4px 16px 4px 0;border-bottom:1px solid var(--line);font-size:13px;text-align:left;vertical-align:top}
.nt :is(code,pre){font-family:var(--mono)}
.nt-w :is(ul,ol){padding-left:20px}
.nt-w ul{list-style:disc}
.nt-w :is(h1,h2,h3,h4){font:590 14px/22px var(--font);color:var(--ink)}
.nt-first{font-size:13px;color:var(--muted)}
.nt-first>summary{cursor:pointer}
.nt-first>p{max-width:540px;margin:4px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}
.nt-on{box-sizing:border-box;width:100%;max-width:540px;margin:0;padding:0 0 0 10px;border:0;border-left:2px solid var(--accent);background:none;font:inherit;font-size:13px;line-height:20px;color:var(--muted);text-align:start;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
button.nt-on{padding-block:2px;cursor:pointer}
button.nt-on:hover{color:var(--ink)}
.nt-on.nt-gone{display:block;padding:8px 10px;border-left:0;border-radius:var(--r-s);background:var(--warn-bg);color:var(--warn-ink)}
.nt-gone>span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden;color:var(--ink)}
.nt-fix{max-width:540px;overflow:hidden;border:1px solid var(--line2);border-radius:var(--r-m);font-size:13px;line-height:20px}
.nt-was{max-height:224px;overflow-y:auto;white-space:pre-wrap;overflow-wrap:anywhere}
.nt-was>*{display:block;padding:6px 10px;text-decoration:none}
.nt-was>del{background:var(--bad-bg);color:var(--bad-ink)}
.nt-was>ins{background:var(--ok-bg);color:var(--ok-ink)}
.nt-fix>p{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0;padding:6px 10px;border-top:1px solid var(--line);color:var(--muted)}
.nt-fix>p>span{flex:1 1 54px}
.nt-links{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px}
.nt-links a{color:var(--accent-ink);text-underline-offset:3px;overflow-wrap:anywhere}
.dr{display:flex;flex-direction:column;align-items:flex-start;gap:9px}
.dr>p{max-width:540px;margin:0;color:var(--ink2)}
.nt-acts{display:flex;flex-wrap:wrap;gap:0 18px;margin-top:2px}
.nt-turns li{display:grid;grid-template-columns:minmax(0,1fr) 72px;gap:12px;padding:5px 22px 5px 0;font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}
.nt-turns li>span:nth-child(n+2){text-align:right}
.nt-turns time{color:inherit}
.nt-in>.item-runs{margin-top:8px}
.nt .item-runs>.g-m{margin-left:-8px}
/* Every change, a day at a time. */
.hi{display:flex;flex-direction:column;gap:12px;align-items:flex-start}
.hi ol{width:100%}
.hi-day li{display:grid;grid-template-columns:72px minmax(0,1fr);gap:12px;padding:4px 0;font-size:13px;line-height:1.5}
.hi-day li time{text-align:right;font-variant-numeric:tabular-nums}
.hi-day b{font-weight:590}
.hi-day .nt-first{grid-column:2}
.hi-day p{color:var(--ink2);overflow-wrap:anywhere}
.hi-day p>span:not(.hi-w){color:var(--muted)}
.hi-d{display:block;padding:8px 0 4px;color:var(--muted);font-size:13px;font-weight:590}
/* Reactions, beside a diagram. */
.nt>.v-react-wrap{margin:0 0 14px}
.nt .nt-re{padding:4px 0}
.nt-re li{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:2px 0;font-size:13px;color:var(--muted)}
.nt-re li>:first-child{min-width:0;overflow-wrap:anywhere}
.nt-re li>:last-child{text-align:right}
@container nt (max-width:528px){
.nt-g{grid-template-columns:minmax(0,1fr);padding-top:14px}
.nt .nt-g>h3{padding:0 0 2px}
.nt .nt-g>.nt-more{grid-column:1;margin-left:30px}
.nt-b{grid-template-columns:20px minmax(0,1fr) 10px;gap:0 10px}
.nt-at{grid-column:2;grid-row:2;text-align:left}
.nt-ch{grid-column:3;grid-row:1}
.nt-in{padding-left:30px}
.nt-r+.nt-r{border-top:0;box-shadow:inset 0 1px 0 var(--line)}
.nt-w>*{max-width:none}
.nt-say .field,.nt-settle .field{min-height:44px}
.nt .oi-link{min-height:44px;min-width:44px}
.nt-acts{margin-top:0}
.nt .btn.sm{min-height:44px;padding-inline:20px;border-radius:var(--r-m)}
.nt-foot>.btn.ghost:first-of-type{padding-inline:12px}
.nt .menu [role^=menuitem],.nt-names li{min-height:44px;box-sizing:border-box}
.nt-names li{padding-block:12px}
.nt-re li{padding:0}
.nt .nt-re .oi-link{min-height:36px}
.nt-turns li{padding-right:0}
}
`;
