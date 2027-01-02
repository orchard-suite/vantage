/**
 * The page of one piece of work (item.tsx): the crossing in its card, its
 * words beside its Done when once the page is wide enough for two columns,
 * and its links. Widths are the card's and the words' own, so a peek and a
 * page beside an open chat fall to one column by themselves.
 */
export const ITEM_CROSSING_CSS = `
.item-case.one-work{max-width:none}
.one-work>.oi-cols{grid-template-columns:minmax(0,1fr) 280px;gap:28px 48px}
.one-work .ic-facts .face-none{display:none}
/* A press has room around its words, and its line stays as tall as the others. */
.one-work .ic-facts dd>.it-fact-btn{margin-block:-2px}
.one-work .ic-facts dd>.it-fact-btn:has(.nobody){margin-block:-4px}
.one-work .ic-facts dd>select.it-choice{margin-block:-2px}
.nw.one.slim.crossed{flex-wrap:wrap;row-gap:7px}
.nw.slim.crossed .nw-in{flex:1 1 140px}
.nw.crossed>.cx{flex:1 0 100%;order:3}
.nw.slim.crossed>.cx{margin:0 -8px -7px}
.nw.slim.crossed .nw-acts>.btn.ghost{color:var(--muted)}
.cx{container:cx/inline-size;min-width:0;border-top:1px solid var(--line);font-size:14px}
.cx>.it-pick-feature{margin:0;padding:12px 16px 16px;border-top:1px solid var(--line)}
.cx-g,.cx-box{display:grid;grid-template-columns:minmax(170px,280px) minmax(0,1fr) 132px minmax(0,1fr)}
.cx-g{position:relative;padding:0 16px 14px}
/* One soft box runs down the middle, over every line that crosses there. */
.cx-box{position:absolute;inset:8px 0 12px;padding:0 16px;pointer-events:none}
.cx-box::after{content:"";grid-column:3;border-radius:var(--r-ml);background:var(--accent-soft);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 45%,transparent)}
.cx-h,.cx-r{display:grid;grid-column:1/-1;grid-template-columns:subgrid}
.cx-h{padding:15px 0 0;font-size:12.5px;text-align:center}
.cx-h>b{position:relative;z-index:1;grid-column:3;color:var(--accent-ink);font-weight:600}
.cx-r{position:relative;min-height:62px;padding:8px 0}
.cx-r+.cx-r::before{content:"";position:absolute;inset:0 0 auto;border-top:1px solid var(--line)}
.cx-l{display:flex;flex-direction:column;justify-content:center;min-width:0;padding-right:18px}
.cx small,.cx-s{color:var(--muted);font-size:12.5px;line-height:1.45}
.cx-n{color:var(--ink);font-weight:550;line-height:1.35;text-decoration:none;text-wrap:balance;overflow-wrap:anywhere}
:is(a.cx-n,.cx-w a):hover{text-decoration:underline 1px;text-underline-offset:3px}
.cx-s{display:flex;flex-wrap:wrap;gap:0 10px}
.cx-s a{color:var(--accent-ink);text-decoration:underline 1px;text-decoration-color:color-mix(in srgb,var(--accent) 45%,transparent);text-underline-offset:3px}
.cx-quiet{position:relative;padding:0;border:0;background:none;color:var(--muted);font:inherit;text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px;cursor:pointer}
.cx-quiet::after{content:"";position:absolute;inset:-4px -3px}
.cx-quiet:hover{color:var(--ink)}
.cx-up{position:relative;display:inline-block;margin-left:6px;padding:0;border:0;background:none;color:var(--muted);vertical-align:-3px;cursor:pointer}
.cx-up>svg{display:block}
.cx-up::after{content:"";position:absolute;inset:-6px}
.cx-up:hover{color:var(--ink)}
.cx-b,.cx-a{position:relative;display:flex;align-items:center;gap:12px;min-width:0}
.cx-b{justify-content:flex-end;padding-right:16px;text-align:right}
.cx-a{padding-left:16px}
:is(.cx-b,.cx-a)>small{flex:none}
.cx-wait>:is(.cx-b,.cx-a){flex-direction:column;justify-content:center;gap:4px}
.cx-wait>.cx-b{align-items:flex-end}
.cx-wait>.cx-a{align-items:flex-start}
.cx-w{display:flex;align-items:baseline;gap:9px;color:var(--ink2);font-size:13.5px;line-height:1.4;text-align:left}
.cx-w a{color:inherit;text-decoration:none}
:is(a.cx-n,.cx-w a,.cx-s a){position:relative}
:is(a.cx-n,.cx-w a,.cx-s a)::after{content:"";position:absolute;inset:-4px 0}
.cx-w .ic-up-ask{margin:0;white-space:nowrap}
.cx-wait>*>.cx-w:only-child{align-items:center}
.cx-wait>*>.cx-w:only-child>i{transform:none}
.cx-b>.cx-w{flex-direction:row-reverse;text-align:right}
.cx-w>i{flex:none;width:11px;height:11px;transform:translateY(1px)}
/* The squares: green shipped, blue is under way, and an outline is still to do. */
.cx-q{display:flex;flex-wrap:wrap;gap:3px;min-width:0}
.cx-b>.cx-q{justify-content:flex-end}
.cx-q>*{position:relative;display:block;width:12px;height:12px}
.cx-q>*,.cx-w>i{box-sizing:border-box;border-radius:var(--r-mark)}
.cx-q>a::after{content:"";position:absolute;inset:-2px}
.cx-q>a:is(:hover,:focus-visible){outline:0;box-shadow:0 0 0 2px var(--panel),0 0 0 3.5px var(--muted)}
:is(.cx-q>*,.cx-w>i,.cx-m>i).shipped{background:var(--path-emerald)}
:is(.cx-q>*,.cx-w>i,.cx-m>i).working{background:var(--accent)}
:is(.cx-q>*,.cx-w>i).later{border:1.5px solid var(--faint)}
.cx-m{position:relative;display:flex;align-items:center;justify-content:center}
.cx-m>i{position:relative;box-sizing:border-box;width:20px;height:20px;border-radius:var(--r-xs);background:var(--accent-soft)}
.cx-m>i.later{border:2px solid var(--accent-ink)}
/* Each line: solid from what is over, dotted to what is not. */
:is(.on,.dot)+.cx-m::before,.cx-m:has(+:is(.on,.dot))::after{content:"";position:absolute;top:50%;transform:translateY(-50%)}
:is(.on,.dot)+.cx-m::before{left:-12px;right:calc(50% + 10px)}
.cx-m:has(+:is(.on,.dot))::after{left:calc(50% + 10px);right:-12px;border-top:2.5px dotted var(--faint)}
.on+.cx-m::before{border-top:2.5px solid var(--path-emerald)}
.dot+.cx-m::before{border-top:2.5px dotted var(--accent)}
@container cx (max-width:937px){
.cx-r:not(.cx-wait)>:is(.cx-b,.cx-a){flex-direction:column;justify-content:center;gap:4px}
.cx-r:not(.cx-wait)>.cx-b{align-items:flex-end}
.cx-r:not(.cx-wait)>.cx-a{align-items:flex-start}
.cx-r:not(.cx-wait)>.cx-b>small{order:2}
/* As tall as the count under the squares, so the line still meets their middle. */
.cx-r:not(.cx-wait)>:is(.cx-b,.cx-a):has(.cx-q)::before{content:"";flex:none;height:18px}
}
@container cx (max-width:760px){
.cx-g,.cx-box{grid-template-columns:minmax(170px,250px) minmax(0,1fr) 132px minmax(0,1fr)}
}
@container cx (max-width:610px){
.cx-g{display:block;padding:0 14px 12px}
.cx-h,.cx-box{display:none}
.cx-r{display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-height:0;padding:12px 0}
.cx-r>.cx-l{flex:1 0 100%;padding:0 0 4px}
/* One run of squares with this one ringed among them, and one line that counts both sides. */
.cx-r:not(.cx-wait)>:is(.cx-b,.cx-a),.cx-r:not(.cx-wait) .cx-q{display:contents}
.cx-r:not(.cx-wait)>:is(.cx-b,.cx-a)::before,.cx-r .cx-m::before,.cx-r .cx-m::after{display:none!important}
.cx-r:not(.cx-wait)>:is(.cx-b,.cx-a)>small{order:9;margin-top:2px}
.cx-r:not(.cx-wait)>.cx-a>small::before{content:"\\b7  "}
.cx-r:not(.cx-wait)::after{content:"";order:8;flex:1 0 100%;height:0}
.cx-q>*{width:14px;height:14px}
.cx-q>a::after{inset:-2px}
.cx-m>i,.cx-m>i.later{width:14px;height:14px;margin:0 3px;border-width:1.5px;box-shadow:0 0 0 2px var(--panel),0 0 0 3.5px var(--accent)}
.cx-wait{display:block}
.cx-wait>.cx-m{display:none}
.cx-wait>:is(.cx-b,.cx-a){display:block;padding:0;text-align:left}
.cx-wait>:is(.cx-b,.cx-a)::before{display:block;margin-top:6px;color:var(--muted);font-size:12.5px}
.cx-wait>.cx-b::before{content:"First"}
.cx-wait>.cx-a::before{content:"Opens"}
.cx-b>.cx-w{flex-direction:row;text-align:left}
.cx-w{padding:4px 0}
}
/* Its words and its Done when: one under the other, or side by side where both fit. */
.cx-words{container:words/inline-size;margin-top:26px}
.cx-two{display:grid;grid-template-columns:minmax(0,1fr)}
.cx-two.alone{max-width:72ch}
.cx-two .oi-lead{margin:0 0 14px}
.cx-two .oi-lead>.rec-body>p:first-child,.cx-two .oi-lead>.rec-body{font-size:17px;line-height:1.55}
.cx-two .oi-lead>.rec-body{max-width:66ch}
.cx-two .oi-done{margin:6px 0 20px}
.cx-two .fo-in>.rec-body{font-size:14.5px}
@container words (min-width:940px){
.cx-two:not(.alone){grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-rows:auto 1fr;gap:0 52px;align-items:start}
.cx-two>.oi-done{grid-column:2;grid-row:1/3;margin:0}
.cx-two>.cx-folds{grid-column:1}
}
.one-work .oi-folds{margin-top:14px;border-bottom:1px solid var(--line)}
/* Its Done when as a list of lines, with a mark for each on its head. */
.oi-done .oi-head{gap:4px 12px;margin-bottom:8px;padding:0;border:0}
.oi-done .oi-head>h2{font-size:14px;line-height:1.4;letter-spacing:0}
.oi-steps{display:flex;flex-wrap:wrap;gap:3px;min-width:0;max-width:240px}
.oi-done .oi-head>.oi-steps{flex:0 1 auto}
.oi-done .oi-head>.oi-n{flex:none}
.oi-steps>i{flex:none;width:16px;height:5px;border-radius:var(--r-mark);background:var(--line2)}
.oi-steps>i.on{background:var(--path-emerald)}
.oi-done .oi-checks{padding:0}
.oi-done .oi-checks>li{gap:12px;padding:9px 0;border-top:1px solid var(--line);color:var(--ink)}
.oi-done .oi-checks>li>i{display:grid;place-items:center;box-sizing:border-box;width:16px;height:16px;border-color:var(--faint)}
.oi-done .oi-checks>li.met>i{border-color:var(--path-emerald)}
.oi-done .oi-checks>li.met>i::after{content:"";width:4px;height:8px;border:solid var(--bg);border-width:0 2px 2px 0;transform:translateY(-1px) rotate(45deg)}
.oi-done .oi-checks small{font-size:12.5px}
.oi-pic{margin-left:8px;color:var(--muted);font-size:12.5px;white-space:nowrap}
.oi-done>.oi-link{margin-top:8px}
/* A record it follows: its title first, its key under it. */
.oi-links.named li{display:block}
.oi-links.named .oi-lt{display:block;padding-block:2px;margin-block:-2px;color:var(--ink2);text-decoration:none}
.oi-links.named a.oi-lt:hover{text-decoration:underline 1px;text-underline-offset:3px}
@container main (max-width:952px){.one-work>.oi-cols{grid-template-columns:minmax(0,1fr)}}
@container main (max-width:640px){
/* What it says first, and its buttons under it. */
.nw.slim.crossed:has(.nw-acts>.btn.ghost) .nw-in{order:-1;flex:1 1 calc(100% - 60px);padding:5px 6px 0}
.nw.slim.crossed:has(.nw-acts>.btn.ghost) .nw-ends{order:-1;align-self:flex-start}
.one-work .fo-r{display:none}
}
.peek-b .one-work>.oi-cols{grid-template-columns:minmax(0,1fr)}
`;
