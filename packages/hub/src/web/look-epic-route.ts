/**
 * Where an epic fits in the plan (VAN-3181): the route on its card, the
 * steps out from its parts, the pictures they open, and the card over each
 * square. One color means one thing in all of them: shipped, under way,
 * and, as an empty outline, to do; a solid line is a wait that is over and
 * a dotted one still stands.
 */
export const EPIC_ROUTE_CSS = `
/* One square is one part, and one stroke is one wait. */
:is(.er,.em-b,.em-k,.em-card) i{display:block;flex:none;box-sizing:border-box}
:is(.er,.em-b,.em-k,.em-card) i.shipped{background:var(--path-emerald)}
:is(.er,.em-b,.em-k,.em-card) i.working{background:var(--accent)}
:is(.er,.em-b,.em-k,.em-card) i.later{border:1.5px solid var(--faint)}
:is(.er,.em) .e{fill:none;stroke:var(--path-emerald);stroke-width:2.5;stroke-linecap:round}
:is(.er,.em) .e.wait{stroke:var(--accent);stroke-dasharray:1 6}

/* The route on the card. */
.er{--h:52px;display:flex;align-items:flex-start;margin:16px 0 4px}
.er i{width:var(--s);height:var(--s);border-radius:var(--r)}
.er u{flex:none;display:flex;flex-wrap:wrap;gap:var(--g);text-decoration:none}
.er p{align-self:center;margin:0 0 0 16px;color:var(--muted);font:400 13.5px/1.45 var(--font)}
.er-s{flex:none;display:flex;flex-direction:column;align-items:center;box-sizing:border-box;border-radius:var(--r-ml);color:var(--ink2);text-align:center;text-decoration:none;transition:background var(--d-1) var(--ease)}
.er-s:not(.here):hover{background:color-mix(in srgb,var(--ink) 5%,transparent)}
.er-s>b{max-width:100%;font:500 12.5px/1.3 var(--font);text-wrap:balance}
.er-s:hover>b{text-decoration:underline}
.er-s>small{color:var(--muted);font:400 12px/1.4 var(--font)}
.er-s.here{padding:0 7px 9px;background:var(--accent-soft);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 50%,transparent)}
.er-s.here>s{color:var(--accent-ink);font:600 12.5px/1.3 var(--font);text-decoration:none}
.er-sqs{display:flex;align-items:center;justify-content:center;width:100%;height:var(--h);margin-bottom:2px}
.er-wds{display:flex;flex-wrap:wrap;justify-content:center;gap:1px 9px;margin-top:3px;color:var(--ink2);font:400 12px/1.4 var(--font)}
.er-wds>span{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.er-wds i{width:8px;height:8px;border-radius:var(--r-2xs)}
.er-g{flex:none;display:flex;gap:8px;border-radius:var(--r-ml)}
.er-g.many{padding:0 8px 7px;box-shadow:inset 0 0 0 1px var(--line2)}
.er-l{flex:1 1 16px;display:flex;align-items:center;min-width:12px;max-width:64px;height:var(--h);overflow:hidden}
.er-l .e{stroke-width:2;stroke-linecap:butt}
.er-l .e.wait{stroke-width:2.5;stroke-linecap:round}
.er-arm{flex:1 1 0;min-width:0;height:2px;margin:0 7px 0 -3px;border-radius:0 2px 2px 0;background:var(--path-emerald)}
.er u+.er-arm{margin:0 -3px 0 7px}
.er-arm.wait{height:3px;border-radius:0;background:radial-gradient(circle,var(--accent) 1.3px,transparent 1.6px) 0 50%/7px 3px}
.er-arm.no{visibility:hidden}
.er-n{all:unset;flex:none;display:flex;flex-direction:column;align-items:center;box-sizing:border-box;width:58px;text-align:center;cursor:pointer}
.er-n>em{display:grid;place-items:center;box-sizing:border-box;min-width:26px;height:26px;margin:calc((var(--h) - 26px)/2) 0;padding:0 6px;border:1px solid var(--line2);border-radius:var(--r-pill);color:var(--ink2);font:600 12.5px/1 var(--font)}
.er-n>small{color:var(--muted);font:400 12px/1.4 var(--font)}
.er-n:hover>small{text-decoration:underline}
.er-n:focus-visible{outline:2px solid var(--accent);border-radius:var(--r-m)}
.er-must{margin:10px 0 0;color:var(--muted);font:400 13.5px/1.45 var(--font)}
.er-must>a{color:var(--ink2);text-underline-offset:3px}

/* The steps out: this epic, its neighbors, its program, every program. */
.em .ep-h{margin:0 0 10px}
.em-z{display:grid;grid-template-columns:repeat(4,1fr);gap:2px;box-sizing:border-box;margin-bottom:16px;padding:3px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--sunken)}
.em-z>button{all:unset;display:flex;align-items:center;gap:10px;box-sizing:border-box;min-width:0;padding:7px 12px;border-radius:calc(var(--r-l) - 3px);color:var(--ink2);cursor:pointer}
.em-z>button>span{min-width:0}
.em-z b{display:block;font:600 13px/1.3 var(--font)}
.em-z small{display:block;overflow:hidden;color:var(--muted);font:400 12px/1.35 var(--font);white-space:nowrap;text-overflow:ellipsis}
.em-z svg{flex:none;width:18px;height:18px;fill:var(--faint);opacity:.75}
.em-z .mine{fill:var(--accent)}
.em-z>button:hover{background:color-mix(in srgb,var(--ink) 5%,transparent)}
.em-z>button:focus-visible{outline:2px solid var(--accent)}
.em-z>button[aria-pressed=true]{background:var(--accent-soft);color:var(--ink);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 45%,transparent)}
.em-z>button[aria-pressed=true] small{color:var(--accent-ink)}
.em-z>button[aria-pressed=true] svg{opacity:1}

/* The plan, wide: a column for each epic, a row for each area. */
.em-b{font-family:var(--font)}
.em-b i,.em-k i{width:var(--s,11px);height:var(--s,11px);border-radius:var(--r,3px)}
.em-b i.off{opacity:.4}
.em-b u{display:flex;flex-wrap:wrap;gap:var(--g,3px);text-decoration:none}
.em-g{position:relative}
.em-l{position:absolute;inset:0;pointer-events:none}
.em-me{position:absolute;border-radius:var(--r-ml);background:var(--accent-soft);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 45%,transparent)}
.em-c{position:absolute;z-index:1;display:flex;flex-direction:column;align-items:center;color:var(--muted);text-align:center;text-decoration:none}
.em-c>.em-ring{flex:none}
.em-c:not(.on)>.em-ring{opacity:.4}
.em-c>b{max-width:100%;margin-top:7px;font:500 12px/1.3 var(--font);overflow-wrap:break-word;text-wrap:balance}
.em-c>small{color:var(--muted);font-size:12px;line-height:1.5}
.em-c>small.full{max-width:190px;margin:1px 0 2px;line-height:1.35;text-wrap:balance}
.em-c.on>b{color:var(--ink2)}
.em-c.here>b{margin-top:1px;color:var(--ink);font-weight:650}
.em-c.here>s{margin-top:5px;color:var(--accent-ink);font:600 12px/1.3 var(--font);text-decoration:none;white-space:nowrap}
a.em-c:hover>b{text-decoration:underline}
:is(.em-c,.em-many)>em{box-sizing:border-box;min-width:22px;height:22px;padding:0 5px;border:1px solid var(--line2);border-radius:var(--r-pill);background:var(--bg);color:var(--muted);font:600 12px/20px var(--font);text-align:center}
.em-ar{position:absolute;left:0;color:var(--muted);font:400 12px/1.3 var(--font)}
.em-r{position:absolute;left:0;box-sizing:border-box;border-top:1px solid var(--line)}
.em-r>span{display:flex;flex-direction:column;justify-content:center;box-sizing:border-box;width:88px;height:100%;padding:4px 4px 4px 0;color:var(--muted);font:500 12.5px/1.3 var(--font)}
.em-r.on{background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--accent) 11%,transparent) 90px)}
.em-r.on>span{color:var(--ink);font-weight:650}
.em-q{position:absolute;z-index:1;display:flex;flex-wrap:wrap;align-content:center;justify-content:center;gap:var(--g,3px);box-sizing:border-box;padding:6px 5px}
.em-q.named{flex-flow:column nowrap;align-items:flex-start;justify-content:center;gap:5px;padding:7px 12px}
.em-q.named>div{display:flex;align-items:baseline;gap:8px;color:var(--ink2);font-size:12.5px;line-height:1.3}
.em-q.named u{flex:none;transform:translateY(1px)}
.em-q.named u:has(+span){max-width:120px}

/* Every program: a row each, a square for each epic. */
.far .em-r>span{width:148px;padding:8px 0 9px}
.far .em-r.rel>span{color:var(--ink)}
.far .em-r small{display:block;color:var(--muted);font-size:12px;font-weight:400;line-height:1.35}
.em-e{position:absolute;z-index:1;display:flex;flex-wrap:wrap;align-items:center;gap:5px;box-sizing:border-box;padding:10px 0}
.em-b .em-sq{position:relative;display:block;box-sizing:border-box;opacity:.5}
.em-sq::after{content:"";position:absolute;inset:-3px}
.em-b .em-sq.lit{opacity:1}
.em-sq.shipped{background:var(--path-emerald)}
.em-sq.working{background:var(--accent)}
.em-sq.later{border:1.5px solid var(--faint)}
.em-sq.here{margin:0 3px;box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--accent)}
.em-nm{position:absolute;z-index:1;max-width:100%;color:var(--ink);font:650 12.5px/1.3 var(--font)}
.em-x{position:absolute;z-index:1;display:grid;gap:8px;box-sizing:border-box;padding:8px 12px 8px 0}
.em-x>a{display:grid;grid-template-columns:auto 1fr;column-gap:9px;align-items:start;color:var(--ink);text-decoration:none}
.em-x>a>i{grid-row:1/3;margin-top:3px}
.em-x b{display:block;text-wrap:balance;font:500 12.5px/1.35 var(--font)}
.em-x>a:hover>b{text-decoration:underline}
.em-x small{color:var(--muted);font-size:12px;line-height:1.35}
.em-x>a>small{grid-column:2}
.em-x>small{padding-left:20px}

/* The plan down a phone: one line through what is linked. */
.em-t{position:relative;margin:0;padding:0;list-style:none}
.em-t>li{position:relative;min-height:30px;padding:0 0 12px}
.em-t>li.side{padding-left:30px}
.em-t>li.here{margin:0 -8px 10px;padding:6px 8px 10px;border-radius:var(--r-ml);background:var(--accent-soft);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 45%,transparent)}
.em-t>li>:is(a,.em-many){position:relative;display:grid;grid-template-columns:28px 1fr;gap:0 10px;align-items:center;min-height:28px;color:var(--muted);text-decoration:none}
.em-t :is(a,.em-many)>:is(.em-ring,em){justify-self:center;background:var(--bg)}
.em-t a>.em-ring{border-radius:50%}
.em-t li.here .em-ring{background:transparent}
.em-t li.side:not(.on) .em-ring{opacity:.4}
.em-t b{font:500 14px/1.35 var(--font);text-wrap:balance}
.em-t li.on b{color:var(--ink)}
.em-t li.here b{font-weight:650}
.em-t a>small{grid-column:2;color:var(--muted);font-size:12.5px}
.em-p{display:flex;flex-wrap:wrap;gap:5px 14px;padding:3px 8px 0 38px}
.em-p>div{display:flex;align-items:center;gap:6px;color:var(--muted);font-size:12.5px}
.em-p span{white-space:nowrap}
.em-p span.on{color:var(--ink);font-weight:600}

/* What the marks mean, and the way to the whole map. */
.em-0{margin:10px 0 0;color:var(--muted);font-size:13px}
.em-k{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:10px;color:var(--muted);font:400 12.5px/1.5 var(--font)}
.em-k>span{display:inline-flex;align-items:center;gap:7px}
.em-map{display:inline-block;margin-block:-3px;margin-left:auto;padding:3px 0;color:var(--ink2);text-underline-offset:3px}

/* The card over an epic: its whole name, and what ties it to this one. */
.em-card{position:fixed;z-index:60;box-sizing:border-box;width:300px;padding:12px 14px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow3);color:var(--ink2);font:400 13px/1.45 var(--font);pointer-events:none}
.em-card>b{display:block;color:var(--ink);font-weight:600;text-wrap:pretty}
.em-card>p{margin:3px 0 0;color:var(--muted);font-size:12.5px}
.em-card>h4{margin:10px 0 4px;padding-top:9px;border-top:1px solid var(--line);color:var(--muted);font:500 12px/1.3 var(--font)}
.em-card>ul{display:grid;gap:5px;margin:0;padding:0;list-style:none}
.em-card li{display:grid;grid-template-columns:11px 1fr;gap:8px;align-items:start}
.em-card li>i{width:10px;height:10px;margin-top:4px;border-radius:var(--r-2xs)}
.em-card li.more{display:block}
.em-ring{display:block;flex:none;overflow:visible}
.em-ring .b{fill:var(--bg);stroke:var(--faint);stroke-width:1.8}
.em-ring.working .b{stroke:color-mix(in srgb,var(--accent) 45%,var(--bg))}
.em-ring.shipped .b{fill:var(--path-emerald);stroke:var(--path-emerald)}
.em-ring .p{fill:none;stroke:var(--accent);stroke-width:2.4}
.em-ring .d{fill:var(--accent)}
.em-ring .ck{fill:none;stroke:var(--bg);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}

.em.phone .em-z>button{flex-direction:column;gap:4px;padding:8px 2px;text-align:center}
.em.phone .em-z b{font-size:12.5px}
.em.phone .em-z small{max-width:78px}
.em.phone .far .em-r>span{flex-direction:row;align-items:baseline;justify-content:flex-start;gap:8px;width:auto;height:auto;padding:6px 0 0}
.em.phone .far .em-r small{display:inline}
@container main (max-width:640px){
.er-n{width:30px}
.er-n>em{min-width:24px;padding:0 4px}
.er-l{flex:1 1 8px;min-width:8px}
.er-s>b{font-size:12px}
.em-map{min-height:24px}
}
`;
