/**
 * The lanes of Your day's ribbon (`look-ribbon.ts` draws the box, the axis,
 * and the marks every lane shares). A thing that sat is a line as long as
 * it sat, and its end says how it ended: green is settled or reached, red
 * is missed, stopped, or declined, the accent waits on the person. A dashed
 * line is owed and still runs. Words sit on the panel's own ground, so a
 * line never crosses them. Under each lane's name one or two short lines
 * say what needs the person; a word there takes a color only when it does.
 */
export const DAY_LANES_CSS = `
.t-acc{color:var(--accent-ink)!important}.t-bad{color:var(--bad-ink)!important}.t-warn{color:var(--warn-ink)!important}.t-ok{color:var(--ok-ink)!important}.t-pink{color:color-mix(in srgb,var(--path-pink) 60%,var(--ink))!important}
.dk-phone{--k:var(--path-amber)}.dk-missed{--k:var(--path-red)}.dk-r-working{--k:var(--run-work)}.dk-r-waiting{--k:var(--run-wait)}.dk-r-stopped{--k:var(--run-stop)}.dk-r-finished{--k:var(--run-done)}
.rb-grid>.rb-track:not(.rb-axis){overflow:clip}
.rb-lab{position:absolute;z-index:3;padding:1px 4px;overflow:hidden;background:var(--panel);color:var(--muted);font:var(--w-medium) var(--fs-xs)/14px var(--font);white-space:nowrap;text-overflow:ellipsis;pointer-events:none}
.rb-lab b{font-weight:var(--w-strong)}.rb-lab em{font-style:normal;font-weight:400;color:var(--muted)}
.rb-lab.t-acc,.rb-lab.t-bad{font-weight:var(--w-strong)}
.rb-cnt{padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer}
.rb-cnt[class*=' t-']{font-weight:var(--w-strong)}
.rb-cnt:hover,.rb-cnt[aria-expanded=true]{text-decoration:underline;text-underline-offset:3px}
.rb-free{position:absolute;height:26px;display:grid;place-items:center;border:1px dashed var(--line2);border-radius:var(--r-s);color:var(--muted);font:var(--w-medium) var(--fs-xs)/1 var(--font);white-space:nowrap}
.rb-clash{position:absolute;z-index:3;border-radius:var(--r-xs);background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--path-amber) 42%,transparent) 0 3px,transparent 3px 8px);pointer-events:none}
.rb-clw{position:absolute;color:var(--warn-ink);font:var(--w-strong) var(--fs-xs)/16px var(--font);white-space:nowrap}
.rb-while-n{position:absolute;z-index:2;height:20px;display:flex;align-items:center;gap:7px;padding:0 6px;border:0;border-radius:var(--r-s);background:var(--sunken);color:var(--ink2);font:var(--w-medium) var(--fs-xs)/1 var(--mono);cursor:pointer}
.rb-while-n span{display:inline-flex;align-items:center;gap:3px}.rb-while-n svg{color:var(--muted)}
.rb-while-n:hover,.rb-while-n[aria-expanded=true]{color:var(--ink);background:var(--hover)}
.rb-ev.owes{border-style:dashed;background:var(--panel)}
.rb-reply{font-style:normal;font-weight:var(--w-strong);color:var(--accent-ink)}
.rb-mf.out{box-shadow:0 0 0 2px var(--path-amber)}
.rb-talk{position:absolute;z-index:2;height:18px;display:flex;align-items:center;justify-content:space-between;padding:0 8px 0 1px;border:0;border-radius:var(--r-pill);background:color-mix(in srgb,var(--k) 18%,var(--panel));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--k) 60%,transparent);color:var(--ink);font:var(--w-medium) var(--fs-xs)/1 var(--mono);cursor:pointer}
.rb-talk .rb-mf{width:16px;height:16px;box-shadow:none;font-size:7px}
.rb-talk:hover,.rb-talk[aria-expanded=true]{box-shadow:inset 0 0 0 1px var(--k),0 0 0 1px var(--k)}
.rb-owes{position:absolute;height:0;border-top:1.5px dashed var(--accent)}
.rb-ln{position:absolute;z-index:2;height:18px;padding:0;border:0;background:none;color:var(--ink2);text-align:left;cursor:pointer}
.rb-ln::after{content:'';position:absolute;inset:-3px -10px}
.rb-ln>i:first-child,.rb-ln-l{position:absolute;left:0;right:0;top:8px;height:3px;border-radius:var(--r-2xs);background:color-mix(in srgb,var(--path-emerald) 50%,var(--panel))}
.rb-ln-l{right:auto}
.rb-ln.s-declined>i:first-child,.rb-ln-l.s-declined{background:color-mix(in srgb,var(--path-red) 40%,var(--panel))}
.rb-ln.s-open>i:first-child{background:var(--accent)}
.rb-ln>.rb-lab{top:1px;color:var(--ink2)}.rb-ln>.rb-lab b{color:var(--ink)}
.rb-ln .rb-end{position:absolute;right:-8px;top:1px;z-index:3;width:16px;height:16px;margin:0;box-shadow:0 0 0 1.5px var(--panel);color:var(--panel);background:var(--path-emerald)}
.rb-ln.s-declined .rb-end{background:var(--path-red)}
.rb-ln.s-open .rb-end{background:var(--accent);color:var(--on-accent)}
.rb-ln-n{position:absolute;left:calc(100% + 10px);top:2px;padding:0 2px;background:var(--panel);font:var(--w-strong) var(--fs-xs)/14px var(--font);color:var(--ink)}
.rb-ln:hover .rb-end,.rb-ln[aria-expanded=true] .rb-end{box-shadow:0 0 0 1.5px var(--panel),0 0 0 3px var(--ink2)}
.rb-led{position:absolute;inset:0;overflow:visible;pointer-events:none;fill:none;stroke:var(--path-slate);stroke-width:1.5;stroke-dasharray:3 2}
.rb-led-w{position:absolute;z-index:2;display:flex;align-items:center;gap:4px;padding:0 3px;background:var(--panel);color:var(--ink2);font:var(--w-medium) var(--fs-xs)/16px var(--font);white-space:nowrap;text-decoration:none}
.rb-led-w:hover{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
.rb-made{height:36px}
.rb-mp{position:absolute;z-index:3;top:7px;height:22px;display:flex;align-items:center;gap:5px;padding:0 6px;border:0;border-radius:var(--r-s);background:color-mix(in srgb,var(--path-pink) 18%,var(--panel));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--path-pink) 60%,transparent);color:var(--ink);font:var(--w-medium) var(--fs-xs)/1 var(--font);white-space:nowrap;cursor:pointer}
.rb-mp svg{flex:none;color:var(--path-pink)}.rb-mp>span{min-width:0;overflow:hidden;line-height:1.3;text-overflow:ellipsis}.rb-mp b{flex:none;font-weight:var(--w-strong)}
.rb-mp.hand{background:var(--panel)}
.rb-mp.m-new::after{content:'';position:absolute;top:-3px;right:-3px;width:8px;height:8px;border-radius:50%;background:var(--accent);box-shadow:0 0 0 1.5px var(--panel)}
.rb-mp.miss{background:var(--bad-bg);box-shadow:inset 0 0 0 1px var(--bad-line);color:var(--bad-ink)}.rb-mp.miss svg{color:var(--path-red)}
.rb-mp.due{background:none;box-shadow:none;border:1px dashed var(--path-pink);color:var(--muted)}
.rb-mp:hover,.rb-mp[aria-expanded=true]{box-shadow:inset 0 0 0 1px var(--path-pink),0 0 0 1px var(--path-pink)}
.rb-rng{position:absolute;top:17px;height:2px;background:color-mix(in srgb,var(--path-pink) 50%,var(--panel))}
.rb-tk{position:absolute;top:12px;width:3px;height:12px;border-radius:var(--r-2xs);background:var(--path-pink)}
.rb-jobs{position:absolute;left:0;right:0}
.rb-jl{position:absolute;left:0;top:8px;height:1px;background:var(--line2)}
.rb-jt{position:absolute;top:4px;width:3px;height:9px;padding:0;border:0;border-radius:var(--r-2xs);background:color-mix(in srgb,var(--path-slate) 65%,var(--panel));cursor:pointer}
.rb-jt::after{content:'';position:absolute;inset:-4px -2px}
.rb-jt.made{width:4px;background:var(--path-pink)}
.rb-jt.bad{top:2px;z-index:2;width:14px;height:14px;margin-left:-7px;display:grid;place-items:center;border-radius:50%;background:var(--run-stop);color:var(--panel)}
.rb-jt:hover,.rb-jt[aria-expanded=true]{outline:1.5px solid var(--ink);outline-offset:1px}
.rb-pulse{position:absolute;left:0;display:block;overflow:visible}
.rb-pulse rect{fill:var(--path-slate);cursor:pointer}
.rb-pulse rect:hover,.rb-pulse rect[aria-expanded=true]{fill:var(--ink)}
.rb-pulse rect:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.rb-call,.rb-owed{position:absolute;z-index:2;height:18px;padding:0;border:0;background:none;color:var(--ink);text-align:left;cursor:pointer}
.rb-call::after,.rb-owed::after{content:'';position:absolute;inset:-1px -9px}
.rb-call-d,.rb-miss,.rb-back-ok{position:absolute;left:0;top:1px;z-index:3;box-sizing:border-box;width:16px;height:16px;margin-left:-8px;padding:0;display:grid;place-items:center;border:0;border-radius:50%;font:var(--w-strong) var(--fs-xs)/1 var(--font)}
.rb-call-d{background:var(--path-amber);box-shadow:0 0 0 1.5px var(--panel);color:var(--on-amber)}
.rb-call-l{position:absolute;left:0;top:7px;height:4px;border-radius:var(--r-2xs);background:var(--path-amber)}
.rb-call .rb-lab{top:1px;color:var(--ink)}
.rb-call.peer .rb-call-d,.rb-call-d.peer{background:var(--panel);box-shadow:inset 0 0 0 1.5px var(--line2);color:var(--muted)}
.rb-call.peer .rb-lab{color:var(--muted)}
.rb-again{position:absolute;left:5px;top:-4px;z-index:4;min-width:12px;height:12px;border-radius:var(--r-s);background:var(--path-red);box-shadow:0 0 0 1.5px var(--panel);color:var(--panel);font:var(--w-strong) 9px/12px var(--font);font-style:normal;text-align:center}
.rb-miss{background:var(--panel);box-shadow:inset 0 0 0 2px var(--path-red);color:var(--path-red)}
.rb-miss.none{border:1.5px dashed var(--path-red);box-shadow:none}
.rb-back-ok{background:var(--path-emerald);box-shadow:0 0 0 1.5px var(--panel);color:var(--panel)}
.rb-miss.sm,.rb-back-ok.sm{width:12px;height:12px;margin-left:-6px}
.rb-owed-l{position:absolute;height:0;border-top:1.5px dashed var(--line2)}.rb-owed-l.on{border-color:var(--path-red)}
.rb-owed .rb-lab{top:1px}
.rb-queue{height:40px}.rb-queue .rb-mid{top:19px}
.rb-qk{position:absolute;top:7px;z-index:2;width:4px;height:9px;margin-left:-2px;padding:0;border:0;border-radius:var(--r-2xs);background:var(--path-amber);cursor:pointer}
.rb-qk::after{content:'';position:absolute;inset:-5px -2px}
.rb-gap{position:absolute;top:3px;height:13px;border-radius:var(--r-2xs);background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--path-red) 30%,var(--panel)) 0 3px,var(--panel) 3px 7px)}
.rb-queue :is(.rb-miss,.rb-back-ok){cursor:pointer}
:is(.rb-call,.rb-owed):is(:hover,[aria-expanded=true]) :is(.rb-call-d,.rb-miss,.rb-back-ok),.rb-queue :is(.rb-miss,.rb-back-ok,.rb-qk):is(:hover,[aria-expanded=true]){outline:1.5px solid var(--ink);outline-offset:1px}
:is(.rb-cnt,.rb-while-n,.rb-talk,.rb-ln,.rb-led-w,.rb-mp,.rb-jt,.rb-call,.rb-owed,.rb-miss,.rb-back-ok,.rb-qk,.rb-pick,.dd-ro):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.rb-kg{width:100%}.rb-kg>p{margin:0 0 5px;color:var(--muted);font:var(--w-medium) var(--fs-xs)/1.3 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase}
.rb-kg>div{display:flex;flex-wrap:wrap;gap:6px 14px}
.rb-kg :is(.rb-mf,.rb-clash,.rb-while-n,.rb-owes,.rb-call-d,.rb-miss,.rb-back-ok,.rb-ln,.rb-pin,.rb-mp,.rb-jt){position:relative;left:auto;top:auto;flex:none;margin:0;font-style:normal;cursor:default}
.rb-kg .rb-mf{--k:var(--path-violet)}.rb-kg .rb-clash{width:18px;height:16px}.rb-kg .rb-owes,.rb-kg .rb-ln{width:20px}.rb-kg .rb-ln{margin-right:8px}
.rb-ka{flex:none;width:20px;height:14px;border-radius:var(--r-xs);background:color-mix(in srgb,var(--k) 34%,var(--panel));--k:var(--run-done)}
.rb-ka.s-working{--k:var(--run-work)}.rb-ka.s-stopped{--k:var(--run-stop)}
.rb-ka.s-waiting{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--run-wait) 34%,var(--panel)) 0 5px,color-mix(in srgb,var(--run-wait) 16%,var(--panel)) 5px 10px)}
.rb-ka.thin{height:2px;border-radius:0;background:color-mix(in srgb,var(--k) 60%,var(--panel))}
.rb-facts{display:flex;flex-direction:column;margin:0 0 6px;padding:0;list-style:none}
.rb-fact{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:baseline;gap:8px;padding:4px 0;color:var(--ink2);font-size:var(--fs-s);line-height:1.35}
.rb-fact>.rb-mono:first-child{min-width:34px}
.rb-fact.i{grid-template-columns:14px minmax(0,1fr) auto}.rb-fact>svg{align-self:center;color:var(--muted)}
.rb-fact.bad>span:nth-child(2){color:var(--bad-ink);font-weight:var(--w-strong)}
.rb-fact a{color:inherit;text-decoration-color:var(--line2);text-underline-offset:3px}.rb-fact a:hover{color:var(--ink)}
.rb-last{margin-top:10px;padding-top:8px;border-top:1px solid var(--line)}
.rb-lt{margin:0 0 2px;color:var(--ink);font:var(--w-medium) var(--fs-s)/1.4 var(--font)}
.rb-up{display:inline-flex;align-items:center;gap:4px;margin:0 0 8px;font-size:var(--fs-s)}
.rb-picks{display:flex;flex-direction:column;margin:6px 0 0}
.rb-pick{width:100%;display:grid;grid-template-columns:16px minmax(0,1fr) auto;align-items:center;gap:8px;padding:7px 8px;border:0;border-radius:var(--r-s);background:none;color:var(--ink);font:var(--w-medium) var(--fs-s)/1.2 var(--font);text-align:left;cursor:pointer}
.rb-pick em{color:var(--muted);font-style:normal;font-weight:400}.rb-pick i{width:9px;height:9px;margin-left:1px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--line2)}
.rb-pick:hover{background:var(--hover)}.rb-pick[aria-checked=true]{background:color-mix(in srgb,var(--path-blue) 12%,var(--panel))}.rb-pick svg{color:var(--path-blue)}
.rb-find{width:100%;margin:6px 0 0}
.dd-ro{padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}.dd-ro:hover{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
@media (pointer:coarse){.rb-pick{min-height:44px}}
`;
