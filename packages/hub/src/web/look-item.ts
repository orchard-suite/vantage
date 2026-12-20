/** One item's page (item-page.ts): the track of its states, the band of moves, its facts, its warning, its parts, its history, and the folds at its foot. */
export const ITEM_CSS = `
.item-case{max-width:1180px;gap:20px}
.ic-up{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;font-size:var(--fs-s);color:var(--muted)}
.ic-up-l{font:var(--w-strong) var(--fs-s)/1 var(--font);letter-spacing:.06em;text-transform:uppercase;color:var(--faint)}
.ic-up-step{display:inline-flex;align-items:center;gap:6px;min-width:0;color:var(--faint)}
.ic-up-step a{display:inline-flex;align-items:center;min-height:24px;color:var(--muted);text-decoration:none;overflow-wrap:anywhere}
.ic-up-step a:hover{color:var(--ink);text-decoration:underline}
.ic-up-more{display:inline-flex;align-items:center;gap:4px;min-height:24px;padding:0 6px;border:1px solid var(--line2);border-radius:var(--r-pill);background:none;color:var(--muted);font:inherit;cursor:pointer}
.ic-parent{display:inline-flex;align-items:center;gap:8px;min-height:30px;max-width:100%;padding:3px 10px 3px 8px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--sunken);color:var(--ink);font-size:var(--fs-m);text-decoration:none}
.ic-parent:hover{border-color:var(--faint);background:var(--hover)}
.ic-up-ask{flex:none;display:inline-flex;align-items:center;min-height:20px;padding:0 8px;border-radius:var(--r-pill);background:var(--accent-soft);color:var(--accent-ink);font-size:var(--fs-s);font-weight:var(--w-strong);white-space:nowrap}
.ic-parent .key{flex:none;font:var(--fs-s) var(--mono);color:var(--muted);white-space:nowrap}
.ic-parent .t{min-width:0;overflow-wrap:anywhere}
.ic-up-st{flex:none;padding-left:8px;border-left:1px solid var(--line2);color:var(--ink2);font-size:var(--fs-s);white-space:nowrap}
.ic-flag{display:inline-flex;align-items:center;min-height:22px;padding:0 8px;border:1px solid var(--warn-line);border-radius:var(--r-pill);background:var(--warn-bg);color:var(--warn-ink);font-size:var(--fs-s);font-weight:var(--w-medium);white-space:nowrap}
.it-choice{min-width:9em}
.case .psub{margin:0;color:var(--muted);font-size:var(--fs-s)}
.case .psub a{display:inline-flex;align-items:center;min-height:24px;color:var(--ink2);text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.case .psub a:hover{color:var(--ink);text-decoration-color:currentColor}
.case .psub .key-chip,.case .psub a.key{color:var(--muted);text-decoration:none}
.ic-src{display:inline-flex;align-items:center;gap:6px}
.ic-label{margin:0;font:var(--w-strong) var(--fs-m)/1.3 var(--font);color:var(--ink)}
.ic-label span{margin-left:4px;color:var(--muted);font-weight:400}
.ic-move{display:flex;flex-direction:column;border:1px solid var(--line2);border-radius:var(--r-xl);background:var(--panel);overflow:hidden}
.ic-now{display:flex;flex-direction:column;gap:10px;min-width:0;padding:16px 20px 18px}
.ic-whose{display:inline-flex;white-space:nowrap;align-items:center;gap:7px;margin:0;font:var(--w-strong) var(--fs-s)/1 var(--font);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.ic-whose::before{content:"";width:7px;height:7px;transform:rotate(45deg);background:currentColor}
.ic-now.yours .ic-whose{color:var(--lane-approve)}
.ic-says{margin:0;font:var(--w-medium) var(--fs-xl)/1.45 var(--font);color:var(--ink);text-wrap:pretty}
.ic-ask{margin:2px 0 0;font:400 26px/1.2 var(--display);color:var(--ink);text-wrap:pretty}
.ic-said{margin:0;max-width:70ch;color:var(--ink2);font-size:var(--fs-l);line-height:1.5}
.ic-said a,.ip-ev a{color:var(--ink2);text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.ic-move>.it-moves{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:14px 20px;border-top:1px solid var(--line);background:var(--sunken)}
.ic-end{display:inline-flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-left:auto;color:var(--faint);font-size:var(--fs-s)}
.ic-end>.item-quiet{margin:0}
.ic-hint{color:var(--faint)}
.ic-now>form,.ic-now>.alert{margin:0}
.ic-move.quiet{flex-direction:row;flex-wrap:wrap;align-items:flex-end}
.ic-move.quiet>.ic-now{flex:1 1 420px}
.ic-move.quiet>.it-moves{border-top:0;background:none;padding:0 20px 18px}
.ic-ask-up{display:grid;grid-template-columns:minmax(0,1fr);justify-items:start;gap:14px;margin:2px 0 8px}
.ic-q{margin:0;color:var(--ink);font:var(--w-strong) var(--fs-xl)/1.45 var(--font);text-wrap:pretty}
.ic-move.up .ic-says{font:var(--w-medium) var(--fs-l)/1.5 var(--font);color:var(--ink2)}
.ic-move.up .ic-says b{color:var(--ink);font-weight:inherit}
.it-moves>.item-more{margin-left:0}
.it-moves>.item-more>.menu{left:0;right:auto}
.it-moves>#stamp{margin:0}
.it-moves>#stamp>summary{margin:0;min-height:0;color:var(--ink);font:510 var(--fs-m)/1 var(--font)}
.ic-top{display:flex;align-items:center;gap:12px;min-height:30px}
.ic-top>.ic-whose{margin-right:auto}
.ic-tools{display:flex;align-items:center;gap:6px;margin-block:-4px}
.ic-tools>.item-more{margin-left:0}
.ic-tools .btn{min-height:30px;background:none;border-color:transparent;color:var(--ink2)}
.ic-tools .btn:hover,.ic-tools details[open]>.btn{background:var(--hover);color:var(--ink)}
.ic-tools>.ic-menu>summary{width:30px;padding:0;justify-content:center}
.ic-tools>.item-more>.menu{right:0;left:auto}
.ic-work .rec-body>:last-child,.ic-work .rec-body>:last-child>:last-child{margin-bottom:0}
.it-moves>#stamp[open]{flex-basis:100%}
.ic-also{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:4px;padding-top:12px;border-top:1px solid var(--line);color:var(--muted);font-size:var(--fs-m)}
.ic-also>p{margin:0}
.ic-also b{color:var(--ink2);font-weight:var(--w-medium)}
.ic-also,.ic-fc-basis{text-wrap:pretty}
.ic-says-up{font-family:var(--mono);font-size:.92em;color:inherit;text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.ic-says-up:hover{text-decoration-color:currentColor}
.ic-nobody{display:flex;flex-wrap:wrap;align-items:center;gap:12px 16px}
.ic-nobody>.none{margin:0;color:var(--muted);font-size:var(--fs-m)}
.ic-nobody>form{flex-basis:100%}
.ic-move.up .it-moves .btn,.ic-move.up .it-moves>details>summary.btn{min-height:30px;font-size:var(--fs-m)}
.ic-track{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;font-size:var(--fs-s);color:var(--faint)}
.ic-track li{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.ic-track li+li::before{content:"";width:18px;height:1px;background:var(--line2)}
.ic-track i{display:none}
.ic-track .now{color:var(--ink);font-weight:var(--w-medium)}
.ic-dot{display:inline-block;flex:none;width:8px;height:8px;border-radius:var(--r-pill);background:var(--line2)}
.ic-body{display:grid;grid-template-columns:minmax(0,1fr) 260px;grid-template-rows:auto 1fr;gap:34px 40px;align-items:start}
.ic-rail{grid-column:2;grid-row:1 / span 2}
.ic-front{display:flex;flex-direction:column;gap:20px;min-width:0}
.ic-log{grid-column:1;min-width:0}

.ic-work{display:flex;flex-direction:column;gap:34px;min-width:0}
.ic-work>*,.ic-work>.rec-body{margin:0}
.ic-work .rec-body{max-width:68ch}
.ic-sec>h2{display:flex;align-items:baseline;gap:8px;margin:0 0 10px;font:var(--w-strong) var(--fs-m) var(--font);color:var(--ink)}
.ic-sec>h2>span{color:var(--muted);font-weight:400}
.item-case .item-runs>h2{margin:0 0 10px;font:var(--w-strong) var(--fs-m) var(--font);color:var(--ink)}
.ic-sec .item-say textarea{height:44px;min-height:44px;resize:none}
.ic-sec .item-say:focus-within textarea{height:96px;resize:vertical}
.ic-sec .item-say:not(:focus-within)>.btn,.ic-sec .item-say:not(:focus-within)>.work-note-reach{display:none}
.ic-rail{display:flex;flex-direction:column;gap:26px;min-width:0}
.ic-rail>*{margin:0}
.ic-facts{display:grid;grid-template-columns:max-content minmax(0,1fr);margin:0}
.ic-fact{display:contents}
.ic-fact>dt{display:flex;align-items:center;min-height:40px;min-width:96px;padding:4px 18px 4px 0;border-top:1px solid var(--line);color:var(--faint);font-size:var(--fs-m);line-height:20px}
.ic-fact>dd{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0;min-height:40px;margin:0;padding:4px 0;line-height:20px;border-top:1px solid var(--line);color:var(--ink);font-size:var(--fs-m);overflow-wrap:anywhere}
.ic-fact:first-child>*{border-top:0}
.ic-fact>dd>form{flex:1 1 100%}
.ic-fact b{font-weight:var(--w-medium)}
.ic-fact .none,.it-fact-btn.none{color:var(--muted)}
.ic-fact .role{display:inline-flex;align-items:center;height:20px;padding:0 7px;border:1px solid var(--line2);border-radius:var(--r-pill);font-size:var(--fs-s);color:var(--ink2)}
.ic-fact .since{color:var(--muted)}
.ic-fact code{font:var(--fs-s) var(--mono);overflow-wrap:anywhere}
.it-fact-btn{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.it-fact-btn:hover{color:var(--accent-ink)}
.it-sited{display:flex;flex-direction:column;gap:2px}
.it-sited a{color:inherit;text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.it-sited a:hover{text-decoration-color:var(--accent)}
.it-pick-feature{flex-direction:column;align-items:stretch}
.it-pick-list{list-style:none;margin:0;padding:0;max-height:240px;overflow:auto;display:flex;flex-direction:column}
.it-pick-list [aria-pressed=true]{color:var(--accent-ink)}
.it-pick-dom{margin:0;display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center}
.it-pick-dom [aria-pressed=true]{background:var(--accent-soft);color:var(--accent-ink)}
.it-pick-acts{display:flex;gap:6px;justify-content:flex-end}
.ic-fc{display:flex;flex-direction:column;gap:6px}
.ic-fc[data-review]{padding-left:12px;box-shadow:inset 2px 0 0 var(--accent)}
.ic-fc-h{margin:0;font:400 var(--fs-l)/1.4 var(--font);color:var(--ink)}
.ic-fc-sub{margin:0;color:var(--ink2);font-size:var(--fs-m)}
.ic-fc-basis{margin:0;color:var(--ink2);font-size:var(--fs-s);line-height:1.5}
.ic-fc-basis a{color:inherit;text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.ic-fc-basis a:hover{color:var(--ink);text-decoration-color:currentColor}
.ic-held{margin:0;padding:10px 12px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink);font-size:var(--fs-m)}
.ic-links{display:flex;flex-direction:column;gap:6px;min-width:0}
.ic-links ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.ic-links li{display:grid;grid-template-columns:auto auto minmax(0,1fr) auto;gap:1px 8px;align-items:start;padding:7px 0;border-top:1px solid var(--line);font-size:var(--fs-m);line-height:20px}
.ic-links li:first-child{border-top:0}
.ic-links li>.ring,.ic-links li>.ic-dot{margin-top:4px}
.ic-links .key{font:var(--fs-s)/20px var(--mono);color:var(--muted);white-space:nowrap;text-decoration:none}
.ic-links a.key:hover{color:var(--ink);text-decoration:underline}
.ic-links .t{color:var(--ink2);overflow-wrap:anywhere}
.ic-links .st{grid-column:4;grid-row:1;white-space:nowrap;color:var(--faint);font-size:var(--fs-s);line-height:18px}
.ic-more{align-self:flex-start;min-height:28px;padding:0;border:0;background:none;color:var(--accent-ink);font:inherit;font-size:var(--fs-s);cursor:pointer}
.ic-none{margin:0;color:var(--muted);font-size:var(--fs-s)}
form.it-note,form.it-link{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
form.it-note .field,form.it-link .field{flex:1 1 220px;height:30px}
.ic-addlink>summary{display:inline-flex;align-items:center;gap:6px;min-height:28px;color:var(--muted);font-size:var(--fs-m);cursor:pointer;list-style:none}
.ic-addlink>summary::-webkit-details-marker{display:none}
.ic-addlink>form{margin-top:8px}
.it-days label{display:inline-flex;align-items:center;gap:6px;color:var(--muted);font-size:var(--fs-s)}
.it-days .field{flex:0 1 auto}
.it-holder{display:inline-flex;align-items:center;gap:6px}
/* What under it can be worked now, and how long each step took: grouped lists of keys. */
.item-links{display:flex;flex-direction:column;gap:14px}
.item-links h3{margin:0 0 4px;font-size:var(--fs-s);font-weight:600;color:var(--muted)}
.item-links ul{list-style:none;margin:0;padding:0}
.item-links li{margin:2px 0;overflow-wrap:anywhere}
.item-links li>a{display:inline-block;min-height:24px;line-height:24px}
.item-links .t{color:var(--muted)}
/* The path to its done, in the rail beside the forecast. */
.blk{margin:0 0 20px;padding:16px 20px;border:1px solid var(--warn-line);border-radius:var(--r-xl);background:var(--panel);display:flex;flex-direction:column;gap:12px}
.blk.ready{border-color:var(--ok-line)}
.blk-head{margin:0;display:flex;align-items:center;gap:8px;font:var(--w-strong) var(--fs-l)/1.3 var(--font);color:var(--ink)}
.blk-head i{width:10px;height:10px;border-radius:var(--r-pill);background:var(--warn-ink);flex:none}
.blk.ready .blk-head i{background:var(--ok-ink)}
.blk-steps{margin:0;padding:0;list-style:none;display:flex;flex-direction:column}
.blk-steps>li{display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:6px 12px;align-items:start;padding:12px 0;border-top:1px solid var(--line)}
.blk-steps>li:first-child{border-top:0;padding-top:4px}
.blk-n{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:var(--r-pill);background:var(--accent-soft);color:var(--accent-ink);font:var(--w-strong) var(--fs-s) var(--font)}
.blk-steps>li.wait .blk-n{background:var(--well);color:var(--muted)}
.blk-b{min-width:0;display:flex;flex-direction:column;gap:10px}
.blk-b>p{margin:0;color:var(--ink);font-size:var(--fs-m);line-height:1.5;overflow-wrap:anywhere}
.blk-steps>li.wait .blk-b>p{color:var(--ink2)}
.blk-b a{color:inherit;text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:2px}
.blk-go{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding-top:12px;border-top:1px solid var(--line)}
.blk-said{margin:0;flex:1 1 280px;color:var(--ink2);font-size:var(--fs-m);line-height:1.5}
.blk-said a{color:inherit}
.blk-go>.alert{flex-basis:100%;margin:0}
.blk-time{margin:0;color:var(--muted);font-size:var(--fs-s)}
.ic-time{margin:0;padding:0 20px 14px;background:var(--sunken);color:var(--muted);font-size:var(--fs-s)}
.ic-stop{margin:0;padding:10px 12px 10px 30px;position:relative;border-radius:var(--r-m);background:var(--warn-bg);color:var(--ink);font-size:var(--fs-m);line-height:1.5}
.ic-stop::before{content:"";position:absolute;left:12px;top:17px;width:8px;height:8px;border-radius:var(--r-pill);background:var(--warn-ink)}
.ic-stop a{color:inherit;font-family:var(--mono);font-size:.92em;text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.ic-now>.blk-steps>li:first-child{border-top:1px solid var(--line);padding-top:12px}
@media (max-width:640px){.blk{padding:14px}.blk-steps>li{grid-template-columns:24px minmax(0,1fr)}.blk-steps>li>.btn{grid-column:2;justify-self:start}}
@container main (max-width:860px){
.ic-body{grid-template-columns:minmax(0,1fr)}
.ic-rail,.ic-log{grid-column:1;grid-row:auto}
.ic-rail{order:1}
.ic-rail{display:grid;grid-template-columns:120px minmax(0,1fr) 120px minmax(0,1fr);gap:26px 0;margin-top:-8px;padding-top:12px;border-top:1px solid var(--line)}
.ic-rail>*{grid-column:span 2;padding-right:32px}
.ic-rail>.ic-facts{grid-column:1 / -1;grid-template-columns:subgrid;padding-right:0}
/* After the facts, each part fills a half in turn: the one on the right needs no gutter. */
.ic-rail>:nth-child(even of :not(.ic-facts)){padding-right:0}
.ic-rail>.ic-facts>.ic-fact:nth-child(2)>*{border-top:0}
.ic-rail>.ic-facts>.ic-fact:nth-child(odd)>dd{padding-right:32px}
.ic-rail>.ic-facts>.ic-fact:last-child:nth-child(odd)>dd{grid-column:2 / -1}
}
@container main (max-width:760px){
.ic-rail{grid-template-columns:120px minmax(0,1fr)}
.ic-rail>*{grid-column:1 / -1;padding-right:0}
.ic-rail>.ic-facts>.ic-fact:nth-child(2)>*{border-top:1px solid var(--line)}
.ic-rail>.ic-facts>.ic-fact:nth-child(odd)>dd{padding-right:0}
.item-case .item-parts{display:block}
.item-case .item-parts li{display:flex;flex-wrap:wrap;align-items:center;column-gap:10px}
.item-case .item-parts .t{flex:1 1 calc(100% - 110px)}
.item-case .item-parts li>.m.st{margin-left:22px}
.item-case .item-parts li>.btn{display:none}
.item-case .item-parts .m:empty{display:none}
}
@container main (max-width:640px){
.item-case .ic-fact>dt,.item-case .ic-fact>dd{min-height:48px;padding-block:2px}
.item-case .ic-move.up .it-moves .btn,.item-case .ic-move.up .it-moves>details>summary.btn{min-height:44px}
.item-case .ic-links a.key{display:inline-flex;align-items:center;min-height:44px;min-width:44px;margin-block:-12px}
.item-case .item-parts li>a.k,.item-case .case .psub>a.key{min-height:44px;min-width:44px}
.item-case .ic-says-up,.item-case .tl-h a.key{display:inline-block;min-width:44px;padding-block:14px;margin-block:-14px}
.ic-now{padding:16px}
.ic-move.quiet .ic-now{grid-template-columns:minmax(0,1fr)}
.ic-move.quiet .ic-now>.it-moves{grid-column:1;grid-row:auto}
.ic-ask-up{grid-template-columns:minmax(0,1fr)}
.ic-ask-up>.btn{grid-column:1;grid-row:auto;justify-self:stretch;justify-content:center;min-height:44px}
.ic-now .it-moves>.btn,.ic-now .it-moves>details>summary.btn,.ic-now .it-moves>.item-more>summary{min-height:44px}
.ic-now .it-moves>.btn,.ic-now .it-moves>details>summary{justify-content:center}
.ic-now .it-moves>*{flex:0 1 auto}
.ic-tools .btn,.ic-tools>.ic-menu>summary{min-height:44px;min-width:44px}
.ip-card .ip-tick{width:44px;height:44px;margin:-14px}
.ic-move>.it-moves>.ic-end{flex-basis:100%;margin-left:0}
.ic-also{flex-wrap:wrap}
.ic-top>.ic-track{display:none}

.it-moves>#stamp>summary{min-height:44px;width:100%}
.it-fact-btn,.ic-more,.ic-up-step a,.case .psub a{min-height:44px}
.ic-up{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;white-space:nowrap}
.ic-up>*{flex:none}
.ic-parent{min-height:44px;max-width:none}
.ic-parent .t{overflow-wrap:normal}
}
.ins-card .ins-lead{font-size:var(--fs-l);line-height:1.45;margin:0 0 12px;text-wrap:pretty}
.ins-card .ins-acts{display:flex;flex-wrap:wrap;align-items:flex-start;gap:6px}
.ins-card .ins-place{color:var(--muted);font-size:var(--fs-s);margin:8px 0 16px}
.item-head .ws-meta{flex-wrap:wrap;gap:4px 14px;margin:0}
.item-head .ws-meta a{display:inline-flex;align-items:center;min-height:24px;color:var(--accent-ink);text-decoration:none}
.item-head h1{margin:0;font-size:26px;line-height:1.22}
.item-more{position:relative;margin-left:auto}
.item-more>summary{list-style:none}
.item-more:not(.item-hand)>summary{width:28px;padding:0;justify-content:center}
.item-more>summary::-webkit-details-marker{display:none}
.item-hand+.item-more{margin-left:0}
.sg-foot .snooze>.menu{top:auto;bottom:calc(100% + 4px)}
.iq{margin:12px 0}.iq>:has(>[data-pending-question]){margin:0}.iq [data-pending-question]{border-radius:var(--r-l) var(--r-l) 0 0;padding:8px 0 4px}.iq [data-pending-question]>button{display:none}.iq [data-pending-question] [class*="max-h-"]{max-height:none;overflow:visible}.iq-box{display:flex;flex-direction:column;gap:6px;padding:8px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel)}.iq>:has(>[data-pending-question])~.iq-box,.iq>[data-pending-question]~.iq-box{border-top-left-radius:0;border-top-right-radius:0}.iq-box .field{max-width:none;resize:vertical}
.iq-foot{display:flex;align-items:center;gap:8px;justify-content:flex-end}.iq-said{margin-right:auto;color:var(--muted);font-size:var(--fs-s)}.iq-acts{display:flex;gap:8px;flex:none}
.iq-head{margin:0 0 8px;display:grid;gap:4px}.iq-h{margin:0;font:600 var(--fs-xl)/1.3 var(--font);color:var(--ink);overflow-wrap:anywhere}
.iq-why{margin:0;color:var(--ink2);max-width:80ch}.iq-why b{color:var(--ink);font-weight:600}
.iq-silent{margin:0;color:var(--muted);font-size:var(--fs-s)}
.iq-steps{display:grid;gap:8px}.iq-list{margin:0;padding:0;list-style:none;display:grid;gap:8px}.iq-step{display:grid;gap:6px;padding:10px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel)}.iq-step .iq-acts{justify-content:flex-end}.iq-need{margin:0;color:var(--muted);font-size:var(--fs-s)}.iq-secret{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 8px;align-items:center}.iq-secret .iq-said{grid-column:1/-1;margin:0}
.iq-ways{display:grid;gap:6px;margin:6px 0 0}.iq-out{display:flex;flex-wrap:wrap;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-s)}.iq-explained{margin:0;padding:8px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--bg2);color:var(--ink);max-width:80ch;display:grid;gap:4px}.iq-explained p{margin:0;white-space:pre-wrap}.iq-explained span{color:var(--muted);font-size:var(--fs-s)}
.iq-because{margin:0;padding:8px 12px;border:1px solid var(--line2);border-width:0 1px;background:var(--ok-bg);color:var(--ink)}.iq-because b{color:var(--ok-ink);font-weight:600}
.it-held{color:var(--warn-ink);font-weight:var(--w-medium)}
.snooze-day{display:flex;flex-wrap:wrap;align-items:end;gap:6px;padding:8px;border-top:1px solid var(--line)}.snooze-day label{display:flex;flex-direction:column;gap:4px;font-size:var(--fs-s);color:var(--muted)}
.item-more>.menu{position:absolute;right:0;top:calc(100% + 4px);z-index:6;min-width:180px}
.item-start>.menu{width:320px}
.item-start>.menu>p{margin:6px 10px;white-space:normal}
.item-ask{flex-basis:100%;order:9;height:auto}
.item-ask>.pr-pop{position:static;width:auto;max-width:560px;box-shadow:none}
.item-quiet>summary{list-style:none;display:inline-flex;align-items:center;gap:6px;min-height:28px;color:var(--muted);font-size:var(--fs-s);cursor:pointer}
.item-quiet>summary::-webkit-details-marker{display:none}
.item-quiet>summary:hover{color:var(--ink)}
.item-quiet[open]>summary{margin-bottom:8px}
.item-history li.note::before{border-color:var(--line2);background:var(--panel)}
.item-history li.note>.dec-body{padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel);font-size:var(--fs-m)}
.item-say{margin:14px 0 0}
.item-say .field{max-width:none}
.work-note textarea{resize:vertical}
.work-note-reach{margin:0;color:var(--muted);font-size:var(--fs-s);line-height:1.45}
.rec-props .role{display:inline-flex;align-items:center;height:20px;padding:0 7px;border:1px solid var(--line2);border-radius:var(--r-pill);font-size:var(--fs-s);color:var(--ink2)}
.rec-props .since{color:var(--muted)}
.rec-props .none{color:var(--muted)}
.rec-props code{font:510 var(--fs-xs) var(--mono);overflow-wrap:anywhere}
.item-sec h2,.work-standing h2,.item-talk h2,.work-body>h2{margin:0 0 10px;font:var(--w-strong) var(--fs-l) var(--font);letter-spacing:var(--tight);color:var(--ink)}
.item-talk h2 span{color:var(--muted);font-weight:400}
.item-talk h2:not(:first-child){margin-top:26px}
.item-history{list-style:none;margin:0;padding:0 0 0 18px;border-left:1px solid var(--line2);display:flex;flex-direction:column;gap:10px;font-size:var(--fs-s);color:var(--ink2)}
.item-history li{position:relative;display:flex;flex-direction:column;gap:1px;line-height:1.5;overflow-wrap:anywhere}
.item-history .item-said{display:flex;gap:6px;align-items:flex-start}
.item-history .item-said>.avatar,.item-history .item-said>.ag-face,.item-history .item-said>.sysface{margin-top:2px}
.item-history time{font-size:var(--fs-xs);color:var(--muted);font-variant-numeric:tabular-nums}
.item-history li::before{content:"";position:absolute;left:-22.5px;top:6px;width:8px;height:8px;border-radius:var(--r-pill);background:var(--panel);border:1.5px solid var(--line2)}
.item-history li:first-child::before{border-color:var(--accent);background:var(--accent)}
.work-body{padding:0;border:0;background:none;margin-bottom:8px;max-width:68ch}
.work-body>.rec-body{margin:0}
.work-body>*+*{margin-top:22px}
.ib-lead>p:first-child{font-size:var(--fs-xl);line-height:1.55;color:var(--ink)}
.work-body .rec-body h2,.work-body>.crit-sec h2{margin:28px 0 10px;font:var(--w-strong) var(--fs-m) var(--font);letter-spacing:0;color:var(--ink)}
.work-body .rec-body>h2:first-child,.work-body>.crit-sec .crit-h h2{margin-top:0}
.ib-agent{padding-top:14px;border-top:1px solid var(--line)}
.ib-agent>summary{display:inline-flex;align-items:center;gap:6px;min-height:28px;color:var(--muted);font-size:var(--fs-m);cursor:pointer;list-style:none}
.ib-agent>summary::-webkit-details-marker{display:none}
.ib-agent[open]>summary svg{transform:rotate(90deg)}
.ib-agent>.rec-body{margin-top:8px}
.item-case .crit-list{border:0;border-radius:0;background:none}
.item-case .crit{padding:8px 0;border-top:0;border-bottom:1px solid var(--line)}
.item-case .crit-meter i{width:14px;height:4px}
.item-case .crit-h .ct{color:var(--faint)}
/* A proposal's changes on its move card, each drawn as the card it would be (VAN-5017). */
.ip-ev{margin:0;color:var(--muted);font-size:var(--fs-s);line-height:1.6;text-wrap:pretty}
.ip-ev>span{margin-left:4px}
.ip-ev .key-t{color:var(--ink2)}
.ip-ev .key-t::before{content:"\\00b7  ";color:var(--faint)}
.ip-sep{display:inline-block;width:10px}
.ip-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px;margin-top:6px}
.ip-card{display:flex;flex-direction:column;gap:8px;min-width:0;padding:14px 14px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--raise)}
.ip-card.off{border-style:dashed;background:none}
.ip-card.off h3{color:var(--muted)}
.ip-top{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:var(--fs-s)}
.ip-tick{display:inline-grid;place-items:center;width:24px;height:24px;margin:-4px;cursor:pointer}
.ip-tick>input{width:16px;height:16px;margin:0;accent-color:var(--accent);cursor:pointer}
.ip-verb{font:var(--w-strong) var(--fs-s)/1 var(--font);letter-spacing:.04em;text-transform:uppercase;color:var(--chg)}
.ch-new .ip-verb{color:var(--add)}
.ch-drop .ip-verb{color:var(--del)}
.ip-where{margin-left:auto;text-align:right;overflow-wrap:anywhere}
.ip-card h3{margin:0;font:var(--w-medium) var(--fs-xl)/1.35 var(--font);color:var(--ink);overflow-wrap:anywhere}
.ip-lead{margin:0;color:var(--ink2);font-size:var(--fs-m)}
.ip-diff{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin:0;font-size:var(--fs-m)}
.ip-diff>span{color:var(--muted)}
.ip-diff del{color:var(--muted)}
.ip-diff ins{text-decoration:none;color:var(--ink)}
.ip-tags{display:flex;flex-wrap:wrap;gap:6px}
.ip-tags>span{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:var(--r-pill);background:var(--hover);color:var(--ink2);font-size:var(--fs-s);white-space:nowrap}
.ip-more>summary{display:inline-flex;align-items:center;min-height:24px;color:var(--accent-ink);font-size:var(--fs-s);cursor:pointer;list-style:none}
.ip-more>summary::-webkit-details-marker{display:none}
.ip-more>.rec-body{margin-top:8px;font-size:var(--fs-m)}
.ip-lens h3{margin:8px 0 4px;font:var(--w-strong) var(--fs-s) var(--font);color:var(--muted)}
.ip-lens ul{margin:0;padding-left:18px;color:var(--ink2);font-size:var(--fs-m)}
.item-progress{display:flex;align-items:center;gap:10px;margin:0 0 10px;color:var(--muted);font-size:var(--fs-s)}
.item-progress progress{flex:1 1 auto;height:6px;border:0;border-radius:var(--r-pill);background:var(--line);overflow:hidden;appearance:none}
.item-progress progress::-webkit-progress-bar{background:var(--line);border-radius:var(--r-pill)}
.item-progress progress::-webkit-progress-value{background:var(--ok-ink);border-radius:var(--r-pill)}
.item-progress progress::-moz-progress-bar{background:var(--ok-ink);border-radius:var(--r-pill)}
.item-parts{list-style:none;display:grid;grid-template-columns:auto auto minmax(0,max-content) max-content max-content minmax(0,1fr) auto;margin:0 0 10px;padding:0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.item-parts li{display:grid;grid-column:1 / -1;grid-template-columns:subgrid;align-items:center;gap:4px 14px;padding:8px 12px;border-top:1px solid var(--line)}
.item-parts li:first-child{border-top:0}
.item-parts li.done .t{color:var(--muted)}
.item-parts .k{display:inline-flex;align-items:center;min-height:24px;font-family:var(--mono);font-size:var(--fs-s);color:var(--muted);text-decoration:none}
.item-parts .k:hover{color:var(--ink);text-decoration:underline}
.item-parts li>.btn{border-color:transparent;background:none;color:var(--faint)}
.item-parts li>.btn:hover{border-color:var(--line2);color:var(--ink)}
.item-parts .t{min-width:0;overflow-wrap:anywhere;padding-right:12px}
.item-parts .m{color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.item-parts .pill{grid-column:3}
/* With a pointer, Detach shows over the row's end only on hover, so the date keeps the table's right edge. */
@media (hover:hover){.item-parts li{position:relative}.item-parts li>.btn{position:absolute;right:10px;top:50%;translate:0 -50%;background:var(--panel);opacity:0}.item-parts li:hover>.btn,.item-parts li:focus-within>.btn{opacity:1}}
.item-parts .m.sets{color:var(--ink2)}
.item-parts .m.when{justify-self:end}
.item-parts .part-go{grid-column:7;display:inline-flex;align-items:center;gap:8px;justify-self:end}
.work-part,.work-unknown,.work-stamp{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.work-part .field,.work-unknown .field,.work-stamp .field{height:30px;min-width:min(200px,100%)}
.ih{display:grid;grid-template-columns:minmax(0,1fr);gap:20px;align-items:center;min-width:0}
.ih:has(.ih-seal){grid-template-columns:104px minmax(0,1fr)}
.ih-main{display:flex;flex-direction:column;gap:6px;min-width:0}
.ih-top{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:30px}
.ih-eye{margin:0;font:var(--w-strong) var(--fs-s)/1 var(--font);letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}
.ih-head{margin:0;font:400 var(--fs-3xl)/1.1 var(--display);color:var(--ink);text-wrap:balance}
.ih-line{margin:0;font-size:var(--fs-l);color:var(--ink2);text-wrap:pretty}
.ih-facts{list-style:none;margin:8px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
.ih-facts li{display:flex;flex-direction:column;gap:2px;padding:8px 10px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--sunken);font-size:var(--fs-s);color:var(--ink2)}
.ih-facts strong{font:var(--w-medium) var(--fs-xl)/1.2 var(--font);color:var(--ink)}
.ic-move.ih-certified{border-color:var(--ok-line);background:radial-gradient(120% 140% at 0 0,color-mix(in srgb,var(--path-emerald) 16%,transparent),transparent 55%),var(--ok-bg)}
.ih-certified .ih-eye{color:var(--path-emerald)}
.ih-certified .ih-facts li{border-color:var(--ok-line);background:color-mix(in srgb,var(--ok-bg) 55%,var(--panel))}
.ic-move.ih-building{border-color:color-mix(in srgb,var(--path-blue) 45%,var(--line2));background:radial-gradient(120% 140% at 0 0,color-mix(in srgb,var(--path-blue) 10%,transparent),transparent 55%),var(--raise);box-shadow:inset 3px 0 0 var(--path-blue)}
.ih-building .ih-eye{color:var(--path-blue)}
.ic-move.ih-paused{border-style:dashed;border-color:color-mix(in srgb,var(--path-blue) 40%,var(--line2))}
.ih-paused .ih-eye{color:color-mix(in srgb,var(--path-blue) 65%,var(--muted))}
.ic-move.ih-unproven{border-color:var(--warn-line);background:var(--warn-bg)}
.ih-unproven .ih-eye{color:var(--path-amber)}
.ih-unproven .ih-facts li{border-color:var(--warn-line);background:color-mix(in srgb,var(--warn-bg) 55%,var(--panel))}
.ic-move.ih-word{border-color:var(--line2)}
.ih-word .ih-eye{color:var(--ink2)}
.ip{display:flex;flex-direction:column;gap:8px;flex-basis:100%}
.ip>.btn{align-self:flex-start}
.ip-sheet{display:flex;flex-direction:column;gap:8px}
.ip-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.ip-row{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--sunken)}
.ip-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.ip-title,.ip-meta,.ip-preview,.ip-none{margin:0}
.ip-title{color:var(--ink);overflow-wrap:anywhere}
.ip-meta{font-size:var(--fs-s);color:var(--muted)}
.ip-preview{font-size:var(--fs-s);color:var(--ink2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ip-none{color:var(--ink2)}
.ih-dropped .ih-head{color:var(--muted)}
.ih-seal{width:104px;height:104px;transform:rotate(-6deg);animation:ih-stamp var(--d-art) var(--ease) 1 both}
@keyframes ih-stamp{from{transform:scale(1.3) rotate(-14deg);opacity:0}to{transform:rotate(-6deg);opacity:1}}
@media (prefers-reduced-motion:reduce){.ih-seal{animation:none}}
.ih-teeth{fill:none;stroke:var(--path-emerald);stroke-width:7;stroke-dasharray:4.2 2.75}
.ih-disc,.ih-dot{fill:var(--path-emerald)}
.ih-face{fill:var(--ok-bg);stroke:var(--ok-ink);stroke-opacity:.5}
.ih-words{font:var(--w-strong) 8.2px var(--font);letter-spacing:2.4px;fill:var(--ok-ink)}
.ih-check{fill:none;stroke:var(--ok-bg);stroke-width:5;stroke-linecap:round;stroke-linejoin:round}
@media (max-width:640px){.ih:has(.ih-seal){grid-template-columns:64px minmax(0,1fr);gap:14px}.ih-seal{width:64px;height:64px}.ih-head{font-size:var(--fs-2xl)}}
`;

/** A goal on its page and in its workspace's goals view (goal-view.ts, VAN-3085). */
export const GOAL_CSS = `
.gl-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin-bottom:10px}
.gl-bar{--gl-c:var(--accent);--gl-ink:var(--ink2);display:inline-flex;align-items:center;gap:8px;min-width:140px}
.gl-bar.met,.gl-bar.track,.gl.met,.gl.track{--gl-c:var(--path-emerald);--gl-ink:var(--health-ok)}
.gl-bar.risk,.gl.risk{--gl-c:var(--path-amber);--gl-ink:var(--health-risk)}
.gl-track{position:relative;display:inline-flex;width:120px;height:8px;border-radius:var(--r-pill);background:var(--well)}
.gl-fill{position:absolute;inset:0;display:flex;border-radius:inherit;overflow:hidden}
.gl-pace{position:absolute;top:-4px;bottom:-4px;width:2px;margin-left:-1px;border-radius:var(--r-2xs);background:var(--ink)}
.gl-gap{position:absolute;top:0;bottom:0;background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--gl-c) 70%,transparent) 0 3px,transparent 3px 6px)}
.gl-past{position:absolute;right:-7px;top:50%;margin-top:-5px;width:0;height:0;border-left:6px solid var(--gl-c);border-top:5px solid transparent;border-bottom:5px solid transparent}
.gl-st{display:inline-flex;align-items:center;gap:5px;color:var(--gl-ink);font-size:var(--fs-s);white-space:nowrap}
.gl-st::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--gl-c)}
.gl-pacew.behind{color:var(--warn-ink)}
.gl-pacew{color:var(--muted);font-size:var(--fs-s)}
.gl-track i{display:block;height:100%}
.gl-a{background:var(--gl-c,var(--accent))}
.gl-t{background:color-mix(in srgb,var(--gl-c,var(--accent)) 45%,var(--panel))}
.gl-parts{display:flex;flex-wrap:wrap;gap:4px 16px;margin:0 0 10px;color:var(--muted);font-size:var(--fs-s)}
.gl-parts i{display:inline-block;width:10px;height:10px;margin-right:6px;vertical-align:-1px;border-radius:var(--r-2xs)}
.gl-area-a{fill:var(--gl-c,var(--accent))}
.gl-area-t{fill:color-mix(in srgb,var(--gl-c,var(--accent)) 45%,var(--panel))}
.gl-att{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.gl-att li{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;font-size:var(--fs-s)}
.gl-att .m{color:var(--muted);font-family:var(--mono)}
.gl-bar b{font-weight:var(--w-strong);font-size:var(--fs-s)}
.gl-basis,.gl-none,.gl-src{color:var(--muted);font-size:var(--fs-s)}
.gl-tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 10px}
.gl-tiles div{padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.gl-tiles small{display:block;color:var(--muted);font-size:var(--fs-xs)}
.gl-tiles strong{font-size:var(--fs-m);font-weight:var(--w-strong)}
.gl-chart{display:block;width:100%;max-width:640px;height:auto;margin:4px 0 10px}
.gl-dot{fill:var(--accent)}
.gl-base,.gl-target{stroke:var(--line2);stroke-dasharray:4 4}
.gl-target{stroke:var(--ok-line)}
.gl-tick{fill:var(--muted);font-size:11px}
@media (max-width:640px){.gl-tick{font-size:15px}}
@media (max-width:480px){.gl-tick{font-size:20px}}
.gl-form{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 10px}
.gl-form .field{height:30px;min-width:min(160px,100%)}
.gl-form [name=value],.gl-form [name=points]{flex:0 1 200px}
.gl-form [name=note]{flex:1;min-width:min(220px,100%)}
.gl-conf{display:inline-flex;align-items:center;gap:6px;font-size:var(--fs-s);color:var(--ink2);white-space:nowrap}
.gl-conf-steps{display:inline-flex;align-items:flex-end;gap:2px;height:12px}
.gl-conf-steps i{width:4px;border-radius:var(--r-2xs);background:var(--line2)}
.gl-conf-steps i:nth-child(1){height:5px}.gl-conf-steps i:nth-child(2){height:8px}.gl-conf-steps i:nth-child(3){height:12px}
.gl-conf.high .on{background:var(--ok-ink)}.gl-conf.medium .on{background:var(--warn-ink)}.gl-conf.low .on{background:var(--bad-ink)}
.gl-conf.low{color:var(--bad-ink)}
.gl-sure{margin:0 0 10px;font-size:var(--fs-s)}
.gl-conf-pick{display:inline-flex;gap:4px}
.gl-flag{color:var(--warn-ink);font-size:var(--fs-s)}
.gl h3{margin:14px 0 6px;font-size:var(--fs-m)}
.gl-line{margin:0 0 12px}
.gl-steps{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
.gl-step{margin-left:calc(var(--depth) * 20px)}
.gl-step-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:8px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.gl-step.self>.gl-step-row{border-color:var(--accent);border-left-width:3px}
.gl-step-row .k{font:510 var(--fs-s) var(--mono)}
.gl-step-row .t{flex:1;min-width:min(200px,100%)}
.gl-step-row .m{color:var(--muted);font-size:var(--fs-s)}
.gl-beside{margin:4px 0 0 20px;font-size:var(--fs-s)}
.gl-beside summary{color:var(--muted);cursor:pointer}
.gl-beside ul{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:4px}
.gl-kids,.gl-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.gl-kids li,.gl-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:8px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.gl-row{margin-left:calc(var(--depth) * 20px)}
.gl-kids .k,.gl-row .k{font:510 var(--fs-s) var(--mono)}
.gl-kids a.k,a.gl-all{display:inline-flex;align-items:center;min-height:24px}
.gl-key{margin:4px 0 0}
.gl-kids .t,.gl-row .t{flex:1;min-width:min(200px,100%)}
.gl-kids .m,.gl-row .m{color:var(--muted);font-size:var(--fs-s)}
.gl-row .gl-flag{flex-basis:100%;margin:0}
.gl-up{margin:0 0 10px;font-size:var(--fs-s);color:var(--ink2)}
.gl-boards{display:flex;flex-wrap:wrap;gap:4px 16px;margin:8px 0 0;font-size:var(--fs-s)}
.gl-total{margin:0 0 10px;font-size:var(--fs-s);color:var(--ink2)}
.dec-page section > h2 .ct{margin-left:8px;color:var(--muted);font-weight:400}
.gl-dropped{margin:14px 0 0}
.gl-dropped summary{cursor:pointer;font-size:var(--fs-s);color:var(--muted)}
.gl-reports{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px 16px}
.gp-round{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--well)}
.gp-round.done{border-color:var(--ok-line);background:var(--ok-bg)}
.gp-round-text{flex:1;min-width:min(260px,100%);font-size:var(--fs-s);color:var(--ink2)}
.gp-round-text b{color:var(--ink)}
.gp-ask{margin-left:6px;color:var(--muted)}
.gp-goal{display:flex;flex-direction:column;gap:10px;padding:14px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.gp-goal-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
.gp-goal-head h2{flex:1;min-width:min(200px,100%);margin:0;font-size:var(--fs-m)}
.gp-goal-head .k{font:510 var(--fs-s) var(--mono)}
.gp-goal-head .m{color:var(--muted);font-size:var(--fs-s)}
.gp-goal .gl-form{margin:0}
.gp-sent{display:inline-flex;align-items:center;gap:4px;font-size:var(--fs-s);color:var(--ok-ink)}
.gp-sent.changed{color:var(--warn-ink)}
.gp-field{display:flex;flex-direction:column;gap:6px;padding-top:10px;border-top:1px solid var(--line)}
.gp-field-head{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;min-height:28px}
.gp-name{font-weight:var(--w-strong);font-size:var(--fs-s)}
.gp-how{color:var(--muted);font-size:var(--fs-xs)}
.gp-field.drafted .gp-how:first-of-type{color:var(--warn-ink)}
.gp-acts{display:inline-flex;gap:4px;margin-left:auto}
.gp-acts .btn{display:inline-flex;align-items:center;gap:4px}
.gp-words{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}
.gp-edit{display:flex;flex-direction:column;gap:6px}
.gp-text{width:100%;height:auto;min-height:96px;padding:8px 10px;line-height:1.5;resize:vertical}
.gp-edit-row{display:flex;align-items:center;gap:6px}
.gp-count{margin-right:auto;color:var(--muted);font-size:var(--fs-xs)}
.gp-count.over{color:var(--bad-ink)}
@media (max-width:640px){.gl-tiles{grid-template-columns:1fr}.gl-row{margin-left:calc(var(--depth) * 10px)}}
/* A peek leads with who filed it, holds it, and owns it: the rail's facts rise above the body, and the rest of the rail follows it. */
.peek-b .ic-track{display:none}
.peek-b .ic-body>.ic-rail{display:contents}
.peek-b .ic-rail>.ic-facts{order:-1;grid-column:1 / -1;grid-template-columns:120px minmax(0,1fr);margin-top:-12px}
.peek-b .ic-rail>.ic-facts>.ic-fact:nth-child(2)>*{border-top:1px solid var(--line)}
.peek-b .ic-rail>.ic-facts>.ic-fact:nth-child(odd)>dd{padding-right:0}
`;
