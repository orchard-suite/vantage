/**
 * An item's page (VAN-5084): its one card, the work under it, the folds
 * that hold the rest, and the column of facts and links beside them.
 */
export const ITEM_CARD_CSS = `
.oi-cols{display:grid;grid-template-columns:minmax(0,1fr) 270px;gap:36px 44px;align-items:start}
.oi-main{display:flex;flex-direction:column;min-width:0}
.oi-main>*{margin:0}
.oi-side{min-width:0}
.oi-src{display:inline-flex;align-items:center;gap:6px}
/* Locked while an agent of the hub's works on it. */
.oi-lock{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;padding:10px 14px;border:1px solid color-mix(in srgb,var(--accent) 28%,var(--line));border-radius:var(--r-ml);background:var(--accent-soft)}
.oi-lock>svg{flex:none;color:var(--muted)}
.oi-lock>span{flex:1 1 200px;color:var(--ink2)}
.oi-lock b{font-weight:var(--w-strong);color:var(--ink)}
/* The one card. */
.nw{position:relative;border:1px solid var(--line2);border-radius:var(--r-xl);background:var(--panel)}
.nw-in{padding:18px 20px 16px}
.nw-in>form,.nw-in>.alert{margin:12px 0 0}
.nw-top{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px}
.nw-pill{align-self:flex-start;display:inline-flex;align-items:center;gap:7px;height:24px;padding:0 10px;border:1px solid var(--line2);border-radius:var(--r-pill);background:var(--sunken);color:var(--ink2);font:600 12.5px/1 var(--font);letter-spacing:.01em;white-space:nowrap}
.nw-code{display:inline-flex;align-items:center;gap:5px;color:var(--ink2);font:600 12.5px/1 var(--font);white-space:nowrap}
.nw-code.gap{color:var(--warn-ink)}
.nw-flame{display:inline-flex;align-items:center;gap:5px;color:var(--warn-ink);font:600 12.5px/1 var(--font);white-space:nowrap}
.nw-pill>i{width:7px;height:7px;border-radius:50%;background:currentColor}
.nw-pill.blocked{border-color:var(--warn-line);background:var(--warn-bg);color:var(--warn-ink)}
.nw-pill.ready{border-color:var(--ok-line);background:var(--ok-bg);color:var(--ok-ink)}
.nw-pill.work{border-color:color-mix(in srgb,var(--accent) 40%,transparent);background:var(--accent-soft);color:var(--accent-ink)}
.nw-pill.ask{border-color:color-mix(in srgb,var(--path-violet) 40%,transparent);background:color-mix(in srgb,var(--path-violet) 16%,var(--panel));color:var(--path-violet)}
.nw-pill.stop{border-color:var(--bad-line);background:var(--bad-bg);color:var(--bad-ink)}
.nw-pill.done{border-color:var(--ok-ink);background:var(--ok-ink);color:var(--ok-bg)}
.nw-marks{display:flex;flex-wrap:wrap;gap:6px 14px;margin:10px 0 0}
/* Any card but an epic's: a dot and a line, and the acts under them, with no footer of their own. */
.nw.one .nw-in{padding:12px 14px 0}
.nw.one .nw-say{display:flex;align-items:baseline;gap:10px;margin:0;font:400 15px/1.45 var(--font)}
.nw.one .nw-say b{font-weight:600}
.nw.one .nw-say2{margin:4px 0 0 19px;font-size:14px;line-height:1.45}
.nw.one .nw-way{margin-top:10px}
.nw.one .nw-acts{padding:10px 14px 12px;border:0;background:none;gap:8px}
.nw.one .nw-acts .btn{min-height:36px}
.nw.one .nw-acts>.btn.ghost{padding-inline:6px}
/* The menu holds the bar's bottom corner, so it never takes a row of its own on a narrow phone. */
.nw.one:not(.slim,.bare) .nw-acts{position:relative;padding-right:50px}
.nw.one:not(.slim,.bare) .nw-ends{position:absolute;right:10px;bottom:12px}
.nw-d{flex:none;width:9px;height:9px;border-radius:50%;background:var(--muted)}
.nw-d.blocked{background:var(--path-amber)}
.nw-d:is(.ready,.done){background:var(--path-emerald)}
.nw-d.work{background:var(--path-blue)}
.nw-d.ask{background:var(--path-violet)}
.nw-d.stop{background:var(--bad-ink)}
.nw-say a{color:inherit;text-decoration:underline 1px;text-decoration-color:var(--faint);text-underline-offset:4px}
.nw-say a:hover{text-decoration-color:currentColor}
.nw-say .nw-more{color:inherit}
/* All it says beside its one button: a single row. */
.nw.one.slim{display:flex;align-items:center;gap:12px;padding:7px 8px}
.nw.slim .nw-in{order:1;flex:1;min-width:0;padding:0}
.nw.slim .nw-acts{display:contents}
.nw.slim .nw-ends{order:2}
.nw.slim[data-at="put-off"]{flex-wrap:wrap}.nw.slim[data-at="put-off"] .nw-in{min-width:260px}.nw.slim[data-at="put-off"] .nw-acts>*{order:2}
.nw>.until{margin:0 14px 12px}.nw.one.slim:has(>.until){flex-wrap:wrap;gap:10px 8px;padding:10px 12px 12px}.nw.slim>.until{order:3;flex:1 0 100%;margin:0}
/* How its builder worked, under what it does now. */
.nw-pulse{margin-top:14px}
/* Nobody is on it: where it stands, its button, and its pulse in one row. */
.nw.one.row{container-type:inline-size}
.nw-row{display:grid;grid-template-columns:minmax(0,1fr) auto 190px auto;gap:4px 16px;align-items:center;padding:13px 10px 13px 14px}
.nw-row:not(:has(.nw-mini)){grid-template-columns:minmax(0,1fr) auto auto}
.nw.one .nw-row>.nw-acts{display:flex;flex-wrap:wrap;justify-content:flex-end;max-width:260px;padding:0}
.nw.one.row .nw-row>.nw-ends{position:static}
.nw.row>.nw-in{padding:0 14px 12px}.nw.row>.nw-in:empty{display:none}
.nw.row>.nw-note{margin:0;padding:0 14px 12px}
@container (max-width:560px){.nw-row,.nw-row:not(:has(.nw-mini)){grid-template-columns:minmax(0,1fr) auto auto}.nw-row>.nw-rt{grid-row:1}.nw-row>.nw-ends{grid-column:3;grid-row:1}.nw-row>.nw-mini{grid-column:1/-1}.nw-row>.nw-acts:empty{display:none}}
.nw-road{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;color:var(--faint);font-size:12.5px}
.nw-road>li{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}
.nw-road>li:not(:last-child)::after{content:"";width:14px;height:1px;background:var(--line2)}
.nw-road>li[aria-current]{color:var(--ink2);font-weight:560}
.nw-say{margin:12px 0 0;font:400 21px/1.3 var(--display);color:var(--ink);text-wrap:pretty}
.nw-say2{margin:4px 0 0;color:var(--ink2);font-size:14.5px;line-height:1.5;text-wrap:pretty}
.nw-say2 code,.nw-t code{font:12.5px var(--mono);color:var(--muted)}
.nw-say2 a,.nw-t a{color:inherit;text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.nw-say2 a:hover,.nw-t a:hover{text-decoration-color:currentColor}
.nw-t a{padding-block:3px}
.nw-way{list-style:none;margin:14px 0 0;padding:0;border-top:1px solid var(--line)}
.nw-way>li{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px 12px;align-items:center;padding:12px 0;border-bottom:1px solid var(--line)}
.nw-way>li:last-child{border-bottom:0;padding-bottom:2px}
.nw-dot{grid-column:1;grid-row:1;width:13px;height:13px;border:1.5px solid var(--muted);border-radius:50%}
.nw-dot.go{border-color:var(--path-emerald)}
.nw-dot.work{border-color:var(--path-blue);background:linear-gradient(90deg,var(--path-blue) 50%,transparent 50%)}
.nw-dot.wait{border-color:var(--path-amber)}
.nw-dot.ask{border-color:var(--path-violet)}
.nw-dot.stop{border-color:var(--bad-ink)}
.nw-dot.done{border-color:var(--path-emerald);background:var(--path-emerald)}
.nw-dot.plain{border-style:dashed}
.nw-t{flex:1;grid-column:2;min-width:0;font-size:15px;line-height:1.45;color:var(--ink);overflow-wrap:anywhere}
.nw-t>code{margin-right:8px;white-space:nowrap}
.nw-s{grid-column:2;color:var(--muted);font-size:13px;line-height:1.45}
.nw-go{grid-column:3;grid-row:1 / span 2;display:inline-flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px}
.nw-way>li:has(.pr-ask)>.nw-go{display:contents}
.nw-go:has(.pr-ask)>.btn{grid-column:3;grid-row:1 / span 2}
.nw-go>.pr-ask{grid-column:2 / -1}
.nw-in>.pr-ask{margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}
.nw-fixes{margin:10px 0 0;padding-left:18px;color:var(--ink2);font-size:14px;line-height:1.6}
.nw-fixes code{padding:1px 5px;border-radius:var(--r-xs);background:var(--sunken);font:12.5px var(--mono)}
.nw-nums{display:flex;flex-wrap:wrap;gap:16px 26px;margin-top:14px}
.nw-nums>div{color:var(--muted);font-size:13px}
.nw-nums b{display:block;font:400 20px/1.2 var(--display);color:var(--ink)}
.nw-quiet{margin:12px 0 0;color:var(--muted);font-size:13px}
.nw-in>.iq{margin:12px 0 0}
/* What changed under approved work: a row for each change, which opens to its words then and now. */
.nw-ch{list-style:none;margin:12px 0 0;padding:0;border-top:1px solid var(--line)}
.nw-ch>li{border-bottom:1px solid var(--line)}
.nw-ch>li:last-child{border-bottom:0}
.nw-ch summary{display:flex;align-items:baseline;gap:10px;padding:11px 0;cursor:pointer;list-style:none}
.nw-ch summary::-webkit-details-marker{display:none}
.nw-ch summary::after{content:"";flex:none;align-self:center;width:6px;height:6px;margin:0 4px 0 auto;border:solid var(--muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
.nw-ch details[open]>summary::after{transform:rotate(-135deg)}
.nw-ch-tag{flex:none;min-width:66px;font:600 12.5px/1.5 var(--font);color:var(--ink2)}
.nw-ch-t{min-width:0;font-weight:560;font-size:14.5px;line-height:1.45;overflow-wrap:anywhere}
.nw-ch-b{display:grid;gap:8px;padding:0 0 14px}
.nw-ch-w{border:1px solid var(--line);border-radius:var(--r-m);overflow:hidden;font-size:14.5px;line-height:1.55}
.nw-ch-w p{position:relative;margin:0;padding:9px 12px 9px 74px;overflow-wrap:anywhere}
.nw-ch-w p>i{position:absolute;left:12px;font:600 12px/1.9 var(--font);color:var(--muted)}
.nw-ch-w .now{background:var(--ok-bg)}
.nw-ch-w .was{background:var(--bad-bg)}
.nw-ch-w del{text-decoration:line-through;text-decoration-color:var(--bad-ink);color:var(--bad-ink)}
.nw-ch-w ins{text-decoration:none;font-weight:600;color:var(--ok-ink)}
.nw-ch-m{margin:0;color:var(--muted);font-size:13px;line-height:1.5}
.nw-ch-m>a{color:var(--accent-ink);text-decoration:underline 1px;text-underline-offset:3px}
.nw.one:has(.nw-ch) .nw-acts{padding-top:12px;border-top:1px solid var(--line)}
/* A question on the item's own page, short: each choice a button, and the rest one press away. */
.nw-more{position:relative;padding:0;border:0;background:none;font:inherit;color:var(--muted);cursor:pointer;text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px;white-space:nowrap}
.nw-more:hover{color:var(--ink);text-decoration-color:currentColor}
.nw-more::after{content:"";position:absolute;inset:-12px -8px}
.nw-slot{display:contents}
.iq-short{display:flex;flex-direction:column;gap:8px}
.iq-short:empty{display:none}
.iq-text{color:var(--ink2);font-size:14.5px;line-height:1.5}
.iq-more .iq-text{font-size:inherit}.iq-text :is(p,li){margin-block:0;line-height:inherit}
.iq-short .iq-box{padding:0;border:0;border-radius:0;background:none}
.iq-more{display:grid;gap:6px;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--bg);font-size:14px;line-height:1.5}
.iq-more .iq-why{max-width:none}
.iq-more .iq-out{margin-top:4px;padding-top:8px;border-top:1px solid var(--line)}
.iq-does{margin:0;padding:0;list-style:none;display:grid;gap:4px;color:var(--ink2)}
.iq-does b{color:var(--ink);font-weight:600}
.iq-opts{display:flex;flex-direction:column;gap:8px}
.iq-opt{display:grid;gap:2px;padding:10px 12px;border:1px solid var(--line2);border-radius:var(--r-ml);background:var(--bg);color:var(--ink);font:inherit;font-size:14px;line-height:1.5;text-align:left;cursor:pointer}
.iq-opt.pick{padding:9px 11px;border:2px solid var(--accent)}
.iq-opt:hover:not(:disabled){border-color:var(--accent)}
.iq-opt[aria-pressed="true"]{border-color:var(--accent);background:var(--accent-soft)}
.iq-opt b{font-weight:600}
.iq-because{color:var(--muted)}
.iq-rec{margin-left:8px;color:var(--accent-ink);font-size:12px;font-weight:600}
.iq-other{position:relative;align-self:flex-start;padding:2px 2px 0;border:0;background:none;color:var(--muted);font:inherit;font-size:13px;cursor:pointer}
.iq-other:hover{color:var(--ink)}
.iq-go{display:flex;flex-wrap:wrap;gap:8px}
.nw-in>.ip-cards{margin-top:12px}
.nw-acts{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:11px 20px;border-top:1px solid var(--line);border-radius:0 0 calc(var(--r-xl) - 1px) calc(var(--r-xl) - 1px);background:var(--sunken)}
.nw-note{color:var(--muted);font-size:12.5px}
/* A press refused because the item moved on: one line, edge to edge at the card's foot, in the bar's place on a page that no longer updates. */
.nw-moved>.alert{margin:0;padding:5px 18px 5px 10px;border-width:1px 0 0;border-radius:0}
.nw.behind .nw-moved>.alert{border-radius:0 0 calc(var(--r-xl) - 1px) calc(var(--r-xl) - 1px)}
.nw.behind>.nw-acts:not(.bare),.nw.behind :is(.it-note .btn,.iq-foot,.iq-go){display:none}
.kept-note{flex-basis:100%;margin:0;color:var(--muted);font-size:12.5px}
.nw-ends{display:flex;align-items:center;gap:8px;margin-left:auto}
.nw-acts .item-more{margin-left:0}
/* A card whose acts are all inside it (a question, an approval) has no footer: its menu sits in the card's top corner. */
.nw-acts.bare{position:absolute;top:11px;right:12px;padding:0;border:0;background:none}
.nw.bare .nw-say{padding-right:40px}
.nw.one.bare .nw-in{padding-bottom:12px}
.nw.one .nw-acts.bare{top:4px;right:8px;padding:0}
.nw-acts>.nw-else>.menu{left:0;right:auto}
/* What an item's run holds for its person: a Send, a question, a plan. */
.nw-held{display:grid;gap:10px;margin-top:12px}
.nw-held textarea{width:100%}
.nw-held .iq-go{align-items:flex-start}
.nw-plan{max-height:44vh;overflow:auto;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--bg)}
/* The run a chat started, as its panel there: the item's card, its lines, and a note to it. */
.run-panel{border:1px solid var(--line2);border-radius:var(--r-xl);background:var(--panel);font-size:14px}
.rp-h{margin:0;padding:14px 16px 0;color:var(--ink);font-size:15px;font-weight:600;line-height:1.4;overflow-wrap:anywhere}
.rp-h code{margin-right:8px;color:var(--muted);font:12.5px var(--mono);white-space:nowrap}
.rp-h a{color:inherit;text-decoration:none}
.rp-h a:hover{text-decoration:underline 1px;text-underline-offset:3px}
.run-panel .nw{margin:0;border:0;background:none}
.run-panel .nw.one .nw-in{padding:8px 16px 0}
.run-panel .nw.one .nw-acts{padding:10px 16px 12px}
.run-panel .nw.one.bare .nw-in{padding-bottom:14px}
.run-panel .nw.one .nw-acts.bare{top:-34px;padding:0}
.rp-part{padding:0 16px;border-top:1px solid var(--line)}
.rp-part>summary{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:12px 0;cursor:pointer;list-style:none}
.rp-part>summary::-webkit-details-marker{display:none}
.rp-part>summary b{font:600 13px/1 var(--font);letter-spacing:.02em}
.rp-part>.oi-checks{margin:0 0 12px}
.rp-part>.nt{margin:12px 0}
.rp-part .nt-say{margin:0}
.rp-part>.nw-quiet{margin:12px 0}
/* A note to the builder: one line, until the person writes in it. */
/* A part of the page with its heading open: Parts, Done when. */
.oi-lead{margin-top:20px}
.oi-lead>h2{margin:0 0 8px;font:600 13px/1 var(--font);letter-spacing:.02em;color:var(--ink)}
/* Whose words the body holds, over them, when someone else wrote it. */
.item-case .oi-whose{margin:0 0 8px;font:var(--w-medium) var(--fs-s)/1.4 var(--font);letter-spacing:0;color:var(--muted)}
.oi-lead>.rec-body{max-width:none;font-size:15px;line-height:1.5;color:var(--ink2)}
.oi-lead>.rec-body>:first-child{margin-top:0}
.oi-lead>.rec-body>:last-child{margin-bottom:0}
.oi-lead>.rec-body>p:first-child{font-size:17px;color:var(--ink)}
.oi-lead>.rec-body>p:first-child+p{margin-top:6px}
.oi-main>.ic-nobody{margin-top:16px}
.oi-main>.ins-card,.oi-main>.gl{margin-top:26px}
.oi-sec{margin-top:20px}
.oi-sec+.oi-sec{margin-top:14px}
.oi-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:13px 0;border-top:1px solid var(--line)}
.oi-head>h2{margin:0;font:600 13px/1 var(--font);letter-spacing:.02em;color:var(--ink)}
.oi-bar{flex:none;width:120px;height:4px;border-radius:var(--r-pill);background:var(--line);overflow:hidden}
.oi-bar>i{display:block;height:100%;background:var(--path-emerald)}
.oi-n{color:var(--muted);font-size:13px}
.oi-link{padding:0;border:0;background:none;color:var(--muted);font:inherit;font-size:13px;text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px;cursor:pointer}
.item-chats{list-style:none;margin:0;padding:0 0 6px}
.item-chats li{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 0;font-size:var(--fs-m);color:var(--ink)}
.item-chats time{color:var(--muted)}
.item-chats button{padding:0;border:0;background:none;color:var(--accent-ink);font:inherit;cursor:pointer}
.item-chats button:hover{text-decoration:underline}
.oi-link:hover{color:var(--ink);text-decoration-color:currentColor}
.oi-end{margin-left:auto}
.oi-sec>.oi-link{margin:0 0 13px}
.oi-checks{list-style:none;margin:0;padding:0 0 6px}
.oi-checks>li{display:flex;gap:11px;padding:7px 0;color:var(--ink2);font-size:14.5px;line-height:1.5}
.oi-checks>li>i{flex:none;width:15px;height:15px;margin-top:3px;border:1.5px solid var(--line2);border-radius:var(--r-xs)}
.oi-checks>li.met{color:var(--muted)}
.oi-checks>li.met>i{border-color:var(--path-emerald);background:var(--path-emerald)}
.oi-checks>li>span{min-width:0;overflow-wrap:anywhere}
.oi-checks small{display:block;color:var(--muted);font-size:13px}
.oi-checks small>.oi-link{margin-left:10px}
.oi-parts{list-style:none;margin:8px 0 0;padding:0;display:grid;grid-template-columns:18px minmax(0,1fr) auto auto auto auto;column-gap:10px}
.oi-parts>li{display:grid;grid-column:1 / -1;grid-template-columns:subgrid;align-items:center;padding:9px 0;border-top:1px solid var(--line);font-size:14.5px;line-height:1.45}
.oi-parts>li>.ring{grid-column:1}
.oi-pt{grid-column:2;min-width:0;color:var(--ink);overflow-wrap:anywhere}
.oi-key{margin-right:8px;color:var(--muted);font:12.5px var(--mono);text-decoration:none;white-space:nowrap}
a.oi-key:hover{color:var(--ink);text-decoration:underline}
.oi-away{margin-left:8px;color:var(--muted);font-size:13px}
.oi-m{color:var(--muted);font-size:13px;white-space:nowrap}
.oi-parts .oi-m{grid-column:3}
.oi-parts .oi-m.live{color:var(--path-blue)}
.oi-parts .oi-m.who{grid-column:4}
.oi-parts .oi-m.when{grid-column:5;justify-self:end}
.oi-parts .oi-pm{grid-column:6}
.oi-add{display:block;padding:10px 0 0;border:0;background:none;color:var(--muted);font:inherit;font-size:13.5px;text-align:left;cursor:pointer}
.oi-add:hover{color:var(--ink)}
.oi-quiet{margin:8px 0 0;color:var(--muted);font-size:13px}
.oi-folds{margin-top:18px}
.oi-sec>.oi-add{padding-bottom:4px}
.oi-sec>form{margin-top:10px}
/* A fold: one line that names a part of the page, and opens it. */
.fo{border-top:1px solid var(--line)}
.fo-h{margin:0;font:inherit}
.fo-b{display:flex;align-items:center;gap:12px;width:100%;min-height:46px;padding:13px 0;border:0;background:none;color:var(--ink2);font:inherit;text-align:left;cursor:pointer}
.fo-caret{flex:none;width:7px;height:7px;margin:0 3px;border-right:1.5px solid var(--muted);border-bottom:1.5px solid var(--muted);transform:rotate(-45deg)}
.fo-b[aria-expanded=true]>.fo-caret{transform:rotate(45deg)}
.fo-t{flex:none;font:600 13px/1.3 var(--font);letter-spacing:.02em;color:var(--ink)}
.fo-n{flex:none;color:var(--muted);font-size:13px}
.fo-r{margin-left:auto;min-width:0;color:var(--muted);font-size:13px;line-height:1.4;text-align:right;text-wrap:balance;overflow-wrap:anywhere}
.fo-b:hover .fo-t{text-decoration:underline 1px;text-underline-offset:3px}
.fo-in{min-width:0;padding:0 0 18px}
.fo-in>.rec-body{max-width:72ch}
.fo-in>.rec-body>:first-child{margin-top:0}
.fo-in>.rec-body>:last-child{margin-bottom:0}
/* The side column: its facts, the rest of them in a fold, and its links. */
.ic-facts{display:grid;grid-template-columns:104px minmax(0,1fr);margin:0;font-size:13.5px;line-height:20px}
/* A fact is one row: its name and its value share a baseline, whatever the value is drawn with. */
.ic-fact{display:grid;grid-column:1 / -1;grid-template-columns:subgrid;align-items:baseline;align-content:center;padding:9px 0;border-top:1px solid var(--line)}
.ic-fact>dt{padding-right:12px;color:var(--muted)}
.ic-fact>dd{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0;margin:0;color:var(--ink);overflow-wrap:anywhere}
.ic-fact:first-child{border-top:0}
.ic-fact .who-line>span:last-child{align-self:baseline}
.ic-fact>dd>form{flex:1 1 100%}
.ic-fact b{font-weight:var(--w-medium)}
.ic-fact .none,.it-fact-btn.none{color:var(--muted)}
.ic-fact .role{display:inline-flex;align-items:center;height:20px;padding:0 7px;border:1px solid var(--line2);border-radius:var(--r-pill);font-size:var(--fs-s);color:var(--ink2)}
.ic-fact .since{color:var(--muted)}
.ic-fact code{font:var(--fs-s) var(--mono);overflow-wrap:anywhere}
.ic-fact>dd>a:not([class]){margin-block:-2px;padding-block:2px}
.ic-fact a{color:inherit;text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.oi-basis{flex-basis:100%;color:var(--muted);font-size:12.5px;line-height:1.5}
.oi-side>.fo{margin-top:6px}
.oi-side .fo-t{font:inherit;font-size:13.5px;letter-spacing:0;color:var(--ink2)}
.oi-side .fo-in>*+*{margin-top:16px}
.oi-links>h2{margin:22px 0 8px;font:600 13px/1 var(--font);letter-spacing:.02em;color:var(--ink)}
.oi-links>ul{list-style:none;margin:0;padding:0}
.oi-links li{display:flex;align-items:flex-start;gap:9px;padding:6px 0;color:var(--ink2);font-size:13.5px;line-height:20px}
.oi-links li>.ring{margin-top:3px}
.oi-links .oi-key{flex:none;margin:0;font-size:12px;line-height:20px}
/* A link with no title, such as one to a commit, is all its row says, so it wraps in it. */
.oi-links .oi-key:not(:has(+.oi-lt)){flex:0 1 auto;min-width:0;white-space:normal;overflow-wrap:anywhere}
/* What it waits on, by name, each with its way there or where it stands at the line's end. */
.oi-waits li{align-items:center;justify-content:space-between;color:var(--ink)}
.oi-waits a.oi-lt{color:inherit;text-decoration:none}.oi-waits a.oi-lt:hover{text-decoration:underline}
.oi-lt{min-width:0;overflow-wrap:anywhere}
.oi-links .oi-m{margin-left:auto;padding-left:8px;font-size:12.5px}
.oi-side>.oi-add{padding:8px 0}
.oi-side>form{margin-top:8px}
@container main (max-width:952px){
.oi-cols{grid-template-columns:minmax(0,1fr)}
.oi-parts{grid-template-columns:18px minmax(0,1fr) auto auto}
.oi-parts .oi-m.who,.oi-parts .oi-m.when{display:none}
.oi-parts .oi-pm{grid-column:4}
}
@container main (max-width:640px){
.nw-say{font-size:19px}
.it-act.wide{display:none}
.nw-way>li{grid-template-columns:auto minmax(0,1fr)}
.nw-go{grid-column:2;grid-row:auto;justify-content:flex-start;margin-top:6px}
/* A row's link is as wide as its words, like its Start. */
.nw-way a.nw-go{justify-self:start}
.nw-go:has(.pr-ask)>.btn{grid-column:2;grid-row:auto;justify-self:start;margin-top:6px}
.nw-nums{gap:16px}
.nw-ch summary{position:relative;flex-wrap:wrap;gap:0 8px;padding-right:22px}
.nw-ch summary::after{position:absolute;right:2px;top:24px}
.nw-ch-tag{flex-basis:100%}
.nw-ch-w p{padding:26px 12px 9px}
.nw-ch-w p>i{top:4px}
.item-case .nw .btn,.nw.one .nw-acts .btn,.item-case .rj .btn,.item-case .oi-parts .btn,.item-case .oi-side .btn{min-height:44px;min-width:44px}
.item-case .oi-link,.item-case a.oi-key{display:inline-flex;align-items:center;min-height:44px;min-width:44px}
.item-case .it-choice{min-height:44px;min-width:44px}
.item-case .oi-add{display:flex;align-items:center;min-height:44px;min-width:44px}.iq-other{display:inline-flex;align-items:center;min-height:44px;padding:0 2px}.iq-opt{min-height:44px}
.oi-links li{align-items:center}
.oi-links li>.ring{margin-top:0}
.item-case .oi-checks small>.oi-link{display:flex;margin-left:0}
.item-case .ic-fact{min-height:48px}
.oi-head{flex-wrap:nowrap}
.oi-head>*{flex:none}
.oi-head>.oi-bar{flex:1 1 40px;max-width:120px}
.oi-head>.oi-n{flex:0 1 auto;min-width:0}
.nw-note,.oi-n,.oi-m,.fo-n,.fo-r,.oi-quiet,.oi-add,.oi-link{font-size:13px}
}
@container main (min-width:641px){.nw-menu .on-phone{display:none}}
/* The road the work is on, over the menu's acts. */
.nw-menu>.menu{width:min(320px,calc(100vw - 48px))}
.nw-way-on{padding:8px 12px 10px;margin-bottom:4px;border-bottom:1px solid var(--line);font-size:12.5px}
.nw-way-on>.nw-road+a{margin-top:6px}
.nw-way-on>a{display:inline-block;color:var(--muted);text-decoration:underline 1px;text-underline-offset:3px}
/* A peek draws the page in one column, its facts under the work. */
.peek-b .oi-cols{grid-template-columns:minmax(0,1fr)}
`;
