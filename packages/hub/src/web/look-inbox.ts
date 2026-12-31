/**
 * The Inbox's layout (VAN-5044, VAN-5045). The head is one line across the
 * full width; under it the tabs and the list sit beside the
 * open card, each scrolling on its own. Focus puts the card first with the
 * list under it, and List shows the list alone. With too little room every
 * view shows as Focus, so a phone opens on the card. A link on the card
 * opens beside the queue: a third column where there is room, else over
 * the card.
 */
export const INBOX_CSS = `
.wrap:has(>.inbox){max-width:none;padding:0;gap:0;flex:1 1 0;min-height:0}
.inbox{display:flex;flex-direction:column;height:100%;min-height:0}
.inbox>.phead{flex:none;padding:16px clamp(16px,3vw,28px) 14px}
.ib-head{display:flex;align-items:center;gap:8px 18px;flex-wrap:wrap}
.ib-all{display:inline-flex;align-items:center;gap:6px;min-height:24px;color:var(--ink2);font-size:13.5px;text-decoration:none;white-space:nowrap}.ib-all b{color:var(--ink);font-weight:var(--w-strong);font-variant-numeric:tabular-nums}.ib-all:hover{color:var(--accent-ink)}
.ib-adl{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 12px 2px;padding:7px 12px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink);font-size:var(--fs-m);line-height:1.4;text-decoration:none}.ib-adl>:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ib-adl.bad{background:var(--bad-bg);color:var(--bad-ink)}.ib-adl b{font-weight:var(--w-strong)}
.ib-go{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
/* The list's column is as wide as its tabs need, from 420px up to a share of the page that leaves the card its room. */
.ib-split{flex:1 1 0;min-height:0;display:grid;grid-template-columns:fit-content(clamp(420px,52cqw,600px)) minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);grid-template-areas:"tabs pane" "list pane"}
/* The tabs are one line that scrolls sideways (VAN-5067). While a tab is off screen the line fades at its right edge. The fade is the line's own right padding, so it adds no width. */
.ib-tabs{--side:18px;--fade:18px;grid-area:tabs;box-sizing:border-box;min-width:420px;display:flex;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;gap:0 18px;padding:14px calc(var(--side) - var(--fade)) 0 var(--side);border-right:1px solid var(--line);border-bottom:1px solid var(--line)}
.ib-tabs::after{content:"";position:sticky;right:0;flex:none;align-self:stretch;width:var(--fade);margin-left:-18px;background:linear-gradient(to right,transparent,var(--panel));pointer-events:none}
.ib-tabs a{flex:none;display:inline-flex;align-items:baseline;min-height:32px;padding:0 0 9px;box-sizing:border-box;border-bottom:2px solid transparent;color:var(--muted);font:var(--w-medium) var(--fs-m)/1.4 var(--font);text-decoration:none;white-space:nowrap}
.ib-tabs a:hover{color:var(--ink)}
.ib-tabs a[aria-current]{color:var(--ink);border-color:var(--accent)}
.ib-tabs span{margin-left:5px;font:400 var(--fs-xs)/1 var(--mono);color:var(--faint)}
.ib-tabs .ib-all{margin-left:auto;gap:5px}
.ib-tabs .ib-all :is(span,b){margin:0;font:inherit;color:inherit}
.ib-list{grid-area:list;min-width:0;contain:inline-size;overflow:auto;border-right:1px solid var(--line);padding-bottom:28px}
.ib-pane{grid-area:pane;min-width:0;overflow:auto;padding:26px clamp(20px,3vw,40px) 48px}
.ib-pane>*{max-width:780px;margin-left:auto;margin-right:auto}
.ib-up{margin-top:8px}
.ib-batches{list-style:none;margin:2px 12px 0;padding:0;border-radius:var(--r-l);box-shadow:inset 0 0 0 1px var(--line)}
.ib-batch{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:2px 12px;padding:11px 12px}
.ib-batch+.ib-batch{border-top:1px solid var(--line)}
.ib-bt{font-size:var(--fs-m);color:var(--ink);overflow-wrap:anywhere}
.ib-bt b{margin-right:6px;font:400 22px/1 var(--display);color:var(--ink);font-variant-numeric:lining-nums}
.ib-bl{grid-column:1;font-size:var(--fs-s);color:var(--muted);overflow-wrap:anywhere}
.ib-batch>.btn{grid-column:2;grid-row:1/span 2;white-space:nowrap}
.ib-adm .ib-batch{box-shadow:inset 3px 0 0 var(--warn-ink)}
.ib-adm .ib-batch.bad{box-shadow:inset 3px 0 0 var(--bad-ink)}
.ib-adm .ib-batch>.btn{grid-row:1/span 3}
.ib-res{color:var(--ink2)}
.ib-peek{position:fixed;z-index:38;top:0;right:0;bottom:0;width:min(560px,100%);overflow:auto;border-left:1px solid var(--line);background:var(--panel);box-shadow:var(--shadow3);display:flex;flex-direction:column}
.ib-peek .peek-b{flex:1 1 auto;min-height:0}
.ib-peek .peek-b>.vt-doc{flex:1 1 auto;min-height:70vh}
.ib-peek-t{font:var(--w-medium) var(--fs-xs)/1 var(--font);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
@container main (min-width:1440px){
.inbox:not([data-view=focus]) .ib-split.peek-on{grid-template-columns:minmax(300px,360px) minmax(460px,1fr) minmax(400px,38%);grid-template-areas:"tabs pane peek" "list pane peek"}
.inbox:not([data-view=focus]) .ib-split.peek-on .ib-tabs{min-width:0}
.inbox:not([data-view=focus]) .ib-peek{position:static;grid-area:peek;width:auto;min-width:0;box-shadow:none}
}
.inbox[data-view=focus] .ib-split{grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto auto;grid-template-areas:"tabs" "pane" "list";overflow:auto}
.inbox[data-view=list] .ib-split{grid-template-columns:minmax(0,1fr);grid-template-areas:"tabs" "list"}
.inbox[data-view=list] .ib-pane{display:none}
/* Your requests open on their own pages, so the list has the page to itself in every view. */
.inbox[data-tab=requests] .ib-views{display:none}
.inbox[data-tab=requests] .ib-split{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);grid-template-areas:"tabs" "list"}
.inbox:is([data-view=focus],[data-view=list],[data-tab=requests]) :is(.ib-tabs,.ib-list){border-right:0}
.inbox[data-view=focus] :is(.ib-list,.ib-pane){overflow:visible}
.inbox:is([data-view=focus],[data-view=list],[data-tab=requests]) .ib-tabs{--side:max(18px,calc((100% - 780px) / 2))}
.inbox:is([data-view=focus],[data-view=list],[data-tab=requests]) .ib-list{padding-left:max(18px,calc((100% - 780px) / 2));padding-right:max(18px,calc((100% - 780px) / 2))}
.inbox[data-view=focus]:not([data-tab=requests]) .ib-list{border-top:1px solid var(--line)}
@container main (max-width:899px){
.wrap:has(>.inbox){flex:none}
.inbox{height:auto}
.ib-split,.inbox[data-view] .ib-split{flex:none;display:flex;flex-direction:column;overflow:visible}
.ib-tabs,.inbox[data-view] .ib-tabs{--side:16px;--fade:16px;order:1;flex:none;min-width:0;border-right:0;padding-top:10px}
.ib-pane,.inbox[data-view] .ib-pane{order:2;display:block;overflow:visible;padding:18px 16px 24px}
.ib-list,.inbox[data-view] .ib-list{order:3;overflow:visible;border-right:0;border-top:1px solid var(--line);padding:0}
/* With no card open, the list comes first: what waits, then what the Inbox is for. */
.inbox .ib-split:has(.sg-empty)>.ib-pane{order:4}
.inbox>.phead .ib-views{display:none}
}
@container main (max-width:599px){
.ib-tabs a{min-height:44px;align-items:center;padding-bottom:0}
.ib-all,.ib-adl{min-height:44px;box-sizing:border-box}
.ib-batch>.btn{min-height:44px}
.dq-gh a{display:inline-flex;align-items:center;min-height:44px}
}
`;
