/**
 * Your day's ribbon (`day-ribbon.tsx`): the lines over it, the elastic
 * axis, its lanes, and the card a mark opens over it. A stretch that holds
 * nothing is a hatched sliver and the ends of the day a cap; the hours
 * since the person last looked carry a faint wash of the accent up to now.
 * Each kind keeps its color from `look-day.ts` (`dk-<kind>`): a mark's
 * color is its fill or its edge, and words stay in ink. A calendar entry's
 * strip says how it shows the person's time: out of office hatched, busy
 * solid, tentative an outline. A mail's dot says where it came from: a ring
 * from outside, a small dot sorted into Other, an amber halo from the
 * manager, a red corner marked important, struck through when deleted or
 * archived since. A Teams chat is a speech bubble, its tail toward the
 * line, and a channel's post a bubble with #. Each lane's name is one line
 * that ends in a small funnel, which opens what the lane shows; it takes
 * the accent and a dot once the person changed it. Over the ribbon, one
 * strip: the day's name, now, since, the key, and the day's controls.
 */
export const RIBBON_CSS = `
.rb-box{position:relative;border-radius:var(--r-l);background:var(--panel);box-shadow:inset 0 0 0 1px var(--line)}
.rb-box>.wg-h{flex-wrap:nowrap;gap:4px 14px;min-height:40px;padding:5px 8px 5px 14px;border-bottom:1px solid var(--line)}
.rb-box>.wg-h>.wg-g{flex:0 0 0}
.rb-box>.wg-h>:first-child{flex:none}
.rb-box>.wg-h .wg-hint{flex:0 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rb-head{flex:1 1 0;display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;min-width:min(440px,50%)}
.rb-nn{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;min-width:0;max-width:100%}
.rb-head .rb-slot,.rb-head .rb-since{min-height:28px;padding:0 0 0 14px;border-radius:0;background:none;box-shadow:inset 1px 0 0 var(--line)}
.rb-head .rb-slot.s-unseen{box-shadow:inset 1px 0 0 var(--line)}
.rb-slot{display:inline-flex;align-items:center;gap:8px;min-height:34px;max-width:100%;padding:4px 6px 4px 12px;border-radius:var(--r-ml);background:var(--sunken);font-size:var(--fs-m);color:var(--ink)}
.rb-slot,.rb-slot>.rb-mono{min-width:0}
.rb-slot>.rb-mono{overflow:hidden;text-overflow:ellipsis}
.rb-slot small{font:var(--w-medium) var(--fs-xs)/1 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--muted);white-space:nowrap}
.rb-slot b{font-weight:var(--w-medium)}
.rb-sw{flex:none;width:10px;height:10px;border-radius:var(--r-2xs);background:var(--k,var(--path-slate))}
.rb-slot.s-oof .rb-sw{background:repeating-linear-gradient(135deg,var(--path-violet) 0 2px,transparent 2px 4px);box-shadow:inset 0 0 0 1px var(--path-violet)}
.rb-slot.s-unseen{background:none;box-shadow:inset 0 0 0 1px var(--warn-line);color:var(--warn-ink)}
.rb-slot.s-unseen .rb-sw{background:none;box-shadow:inset 0 0 0 1px var(--warn-line)}
.rb-slot.s-free .rb-sw{background:none;box-shadow:inset 0 0 0 1px var(--line2)}
.rb-slot.s-tentative .rb-sw{background:none;box-shadow:inset 0 0 0 1.5px var(--path-slate)}
.rb-sb{min-width:0;max-width:300px;padding:0;border:0;background:none;color:var(--ink);font:var(--w-medium) var(--fs-m)/1.3 var(--font);text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
.rb-sb:hover{text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--line2)}
.rb-mono{font:400 var(--fs-s)/1.2 var(--mono);color:var(--muted);white-space:nowrap}
.rb-slot .btn.sm{height:26px}
.rb-since{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;font-size:var(--fs-m);color:var(--ink2)}
.rb-since b{font-weight:var(--w-medium);color:var(--ink)}
.rb-sl{padding:0;border:0;border-bottom:1px solid var(--line2);background:none;color:var(--ink2);font:inherit;cursor:pointer}
.rb-sl:hover{color:var(--ink);border-bottom-color:var(--ink2)}
.rb-scroll{--name:232px;overflow-x:auto;overflow-y:hidden;border-radius:0 0 var(--r-l) var(--r-l);scrollbar-width:thin}
.rb-box>.rb-scroll:first-child{border-radius:var(--r-l)}
.rb-grid{position:relative;display:grid;grid-template-columns:var(--name) auto;min-width:100%}
.rb-name{position:sticky;left:0;z-index:6;display:flex;align-items:center;gap:7px;min-width:0;min-height:30px;padding:0 6px 0 14px;background:var(--panel);border-right:1px solid var(--line);border-bottom:1px solid var(--line)}
.rb-name b{display:flex;align-items:center;gap:6px;font:var(--w-medium) var(--fs-s)/1 var(--font);color:var(--ink2);white-space:nowrap}
.rb-name b svg{flex:none;color:var(--k)}
.rb-name>.rb-n{min-width:0;overflow:hidden;text-overflow:ellipsis;font:400 var(--fs-xs)/1.3 var(--mono);color:var(--muted);white-space:nowrap}
.rb-more{color:var(--muted)}
.rb-more:hover{color:var(--ink)}
.rb-corner{align-items:center;justify-content:flex-start;min-height:0}
.rb-back{display:inline-flex;align-items:center;gap:3px;height:20px;padding:0 9px;border:0;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);font:var(--w-medium) var(--fs-s)/1 var(--font);cursor:pointer}
.rb-track{position:relative;border-bottom:1px solid var(--line)}
.rb-grid>.rb-track:last-child,.rb-grid>.rb-name:nth-last-child(2){border-bottom:0}
.rb-bg{position:absolute;top:0;bottom:0;left:var(--name);pointer-events:none}
.rb-seg{position:absolute;top:0;bottom:0;border-left:1px solid var(--line)}
.rb-seg.part{border-left:0}
.rb-seg.g-fold{background:repeating-linear-gradient(90deg,transparent 0 3px,color-mix(in srgb,var(--line) 60%,transparent) 3px 4px)}
.rb-seg.g-cap{background:color-mix(in srgb,var(--sunken) 60%,transparent)}
.rb-wash{position:absolute;top:0;bottom:0;background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--accent) 7%,transparent) 40%);border-left:1px dashed color-mix(in srgb,var(--accent) 45%,transparent)}
.rb-now{position:absolute;top:0;bottom:0;z-index:4;width:2px;margin-left:-1px;background:var(--accent)}
.rb-axis{height:26px}
.rb-hl{position:absolute;top:7px;padding-left:6px;font:400 var(--fs-s)/1 var(--mono);color:var(--ink2);white-space:nowrap}
.rb-hl.dim{color:var(--faint)}
.rb-cap{position:absolute;top:0;bottom:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:0 4px;border:0;background:none;color:var(--muted);font:var(--w-medium) var(--fs-xs)/1 var(--font);white-space:nowrap;cursor:pointer}
.rb-cap em{font-style:normal;font-weight:400;color:var(--faint)}
.rb-cap:hover{color:var(--ink)}
.rb-cap.sliver{padding:0;color:var(--faint)}
.rb-cap.sliver:hover{color:var(--ink);background:var(--hover)}
.rb-fold{position:absolute;top:3px;z-index:5;display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 8px;border:0;border-radius:var(--r-pill);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line2);color:var(--ink2);font:var(--w-medium) var(--fs-xs)/1 var(--font);cursor:pointer}
.rb-nowl{position:absolute;top:4px;z-index:5;transform:translateX(-50%);padding:2px 8px;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);font:var(--w-medium) var(--fs-xs)/16px var(--font);white-space:nowrap}
.rb-st{position:absolute;top:5px;height:18px;display:flex;align-items:center;padding:0 8px;border:0;border-radius:var(--r-xs);color:var(--ink);font:var(--w-medium) var(--fs-xs)/16px var(--font);white-space:nowrap;overflow:hidden;cursor:pointer}
.rb-st span{overflow:hidden;text-overflow:ellipsis}
.rb-st.s-oof{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--path-violet) 38%,var(--panel)) 0 6px,color-mix(in srgb,var(--path-violet) 20%,var(--panel)) 6px 12px)}
.rb-st.s-busy{background:color-mix(in srgb,var(--path-slate) 30%,var(--panel))}
.rb-st.s-tentative{background:none;box-shadow:inset 0 0 0 1px var(--path-slate);color:var(--ink2)}
.rb-st.s-free{background:none;box-shadow:inset 0 0 0 1px var(--line2);color:var(--muted)}
.rb-st.s-elsewhere{background:color-mix(in srgb,var(--path-teal) 22%,var(--panel))}
.rb-ev{position:absolute;z-index:2;height:44px;display:flex;flex-direction:column;justify-content:center;gap:3px;padding:0 10px;border:1px solid color-mix(in srgb,var(--k) 55%,transparent);border-radius:var(--r-m);background:color-mix(in srgb,var(--k) 15%,var(--panel));color:var(--ink);text-align:left;cursor:pointer}
.rb-ev:hover{background:color-mix(in srgb,var(--k) 24%,var(--panel))}
.rb-ev.later{background:var(--panel);border-style:dashed}
.rb-ev.tent{border-style:dashed}
.rb-r1{display:flex;align-items:center;gap:6px;min-width:0;font:var(--w-medium) var(--fs-s)/1.2 var(--font);white-space:nowrap}
.rb-r1>svg{flex:none;color:var(--k)}
.rb-et{min-width:0;overflow:hidden;text-overflow:ellipsis}
.rb-r2{font:400 var(--fs-xs)/1.2 var(--font);color:var(--muted);white-space:nowrap}
.rb-join{flex:none;margin-left:auto;height:20px;padding:0 9px;border-radius:var(--r-pill);background:var(--k);color:var(--panel);font:var(--w-strong) var(--fs-xs)/20px var(--font)}
.rb-ev{overflow:hidden}
.rb-ev.mid{padding:0 7px}
.rb-ev.tiny{padding:0 3px;align-items:center}
.rb-r2 .rb-join{display:inline-block;margin:0;height:18px;padding:0 8px;line-height:18px}
.rb-faces{flex:none;display:flex;align-items:center}
.rb-mf{flex:none;box-sizing:border-box;width:22px;height:22px;margin-left:-6px;display:grid;place-items:center;overflow:hidden;border-radius:50%;background:color-mix(in srgb,var(--k) 30%,var(--panel));box-shadow:0 0 0 2px var(--panel);color:var(--ink);font:var(--w-strong) 9px/1 var(--font);font-style:normal;letter-spacing:.02em}
.rb-mf:first-child{margin-left:0}
.rb-mf img{width:100%;height:100%;object-fit:cover}
.rb-more{flex:none;margin-left:4px;font:var(--w-strong) var(--fs-xs)/1 var(--font);color:var(--ink2)}
.rb-tx{flex:none;display:grid;place-items:center;width:18px;height:18px;margin-left:auto;border-radius:50%;background:var(--ok-bg);box-shadow:inset 0 0 0 1px var(--ok-line);color:var(--ok-ink)}
.rb-mail{overflow:visible}
.rb-mid{position:absolute;left:0;right:0;height:1px;background:var(--line2)}
.rb-arcs{position:absolute;inset:0;overflow:visible;pointer-events:none;fill:none;stroke:var(--path-teal);stroke-width:1.5;stroke-dasharray:3 3}
.rb-dot{position:absolute;z-index:2;width:12px;height:12px;margin-left:-6px;padding:0;border:0;border-radius:50%;background:var(--k);cursor:pointer}
.rb-dot::after{content:'';position:absolute;inset:-6px}
.rb-dot.m-ext{background:var(--panel);box-shadow:inset 0 0 0 2px var(--k)}
.rb-dot.m-small{width:8px;height:8px;margin:2px 0 0 -4px;background:color-mix(in srgb,var(--k) 45%,var(--panel))}
.rb-dot.m-face{width:16px;height:16px;margin:-2px 0 0 -8px;display:grid;place-items:center;background:color-mix(in srgb,var(--k) 30%,var(--panel));box-shadow:0 0 0 1.5px var(--panel);color:var(--ink);font:var(--w-strong) 7px/1 var(--font);letter-spacing:.02em}
.rb-dot.m-face img{width:100%;height:100%;border-radius:50%;object-fit:cover}
.rb-dot.m-bell{width:16px;height:16px;margin:-2px 0 0 -8px;display:grid;place-items:center;background:color-mix(in srgb,var(--path-slate) 30%,var(--panel));box-shadow:0 0 0 1.5px var(--panel);color:var(--ink)}
.rb-dot.m-face{box-shadow:0 0 0 1.5px var(--panel),0 0 0 3px var(--k)}
.rb-way{position:absolute;right:-5px;bottom:-5px;width:10px;height:10px;border-radius:50%;display:grid;place-items:center;background:var(--k);box-shadow:0 0 0 1.5px var(--panel);color:var(--panel);font:var(--w-strong) 8px/1 var(--font);font-style:normal}
.rb-boss{position:absolute;left:-4px;top:-4px;width:9px;height:9px;border-radius:50%;background:var(--path-amber);box-shadow:0 0 0 1.5px var(--panel)}
.rb-boss::before{content:'';position:absolute;left:2px;top:3px;width:3px;height:3px;border:solid var(--panel);border-width:1.5px 1.5px 0 0;transform:rotate(-45deg)}
.rb-also{position:absolute;left:calc(100% + 4px);top:50%;transform:translateY(-50%);color:var(--ink2);font:var(--w-medium) 9px/1 var(--mono);font-style:normal;white-space:nowrap}
.rb-dot.m-imp::before{content:'';position:absolute;top:-3px;right:-3px;width:6px;height:6px;border-radius:50%;background:var(--path-red);box-shadow:0 0 0 1.5px var(--panel)}
.rb-dot.m-gone{opacity:.4}
.rb-dot.m-gone::after{inset:auto -2px;top:50%;height:1.5px;background:var(--ink2);transform:rotate(-35deg)}
.rb-dot:hover,.rb-dot[aria-expanded=true]{outline:2px solid var(--ink);outline-offset:2px}
.rb-many{position:absolute;z-index:2;height:16px;min-width:22px;margin-left:-11px;padding:0 2px;border:0;border-radius:var(--r-pill);background:color-mix(in srgb,var(--k) 22%,var(--panel));box-shadow:inset 0 0 0 1px var(--k);color:var(--ink);font:var(--w-medium) var(--fs-xs)/16px var(--mono);cursor:pointer}
.rb-ask{position:absolute;z-index:2;height:20px;display:flex;align-items:center;gap:6px;padding:0 3px 0 9px;border:0;border-radius:var(--r-pill);font:var(--w-medium) var(--fs-xs)/16px var(--font);color:var(--ink);white-space:nowrap;cursor:pointer}
.rb-ask.open{background:linear-gradient(90deg,color-mix(in srgb,var(--accent) 16%,var(--panel)),color-mix(in srgb,var(--accent) 34%,var(--panel)));box-shadow:inset 0 0 0 1px var(--accent)}
.rb-ask.done{background:color-mix(in srgb,var(--path-slate) 16%,var(--panel));box-shadow:inset 0 0 0 1px var(--line2);color:var(--ink2)}
.rb-aw{position:sticky;left:calc(var(--name) + 6px);overflow:hidden;text-overflow:ellipsis}
.rb-end{flex:none;display:grid;place-items:center;width:15px;height:15px;margin-left:auto;border-radius:50%;background:var(--accent);color:var(--on-accent)}
.rb-ask.s-approved .rb-end,.rb-ask.s-answered .rb-end{background:var(--path-emerald);color:var(--panel)}
.rb-ask.s-declined .rb-end{background:var(--path-red);color:var(--panel)}
.rb-ask:hover,.rb-ask[aria-expanded=true]{box-shadow:inset 0 0 0 1px var(--ink2)}
.rb-pin{position:absolute;z-index:2;width:22px;height:22px;margin-left:-11px;display:grid;place-items:center;padding:0;border:0;border-radius:var(--r-s);background:color-mix(in srgb,var(--k) 20%,var(--panel));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--k) 60%,transparent);color:var(--k);cursor:pointer}
.rb-pin b{font:var(--w-strong) var(--fs-xs)/1 var(--mono);color:var(--ink)}
.rb-pin:has(b){width:auto;min-width:38px;margin-left:-19px;display:flex;align-items:center;justify-content:center;gap:3px;padding:0 4px}
.rb-pin:hover,.rb-pin[aria-expanded=true]{box-shadow:inset 0 0 0 1px var(--k),0 0 0 2px var(--k)}
.rb-made{height:36px}
.rb-runs .rl-run span{position:sticky;left:calc(var(--name) + 6px)}
.rb-pulse{display:block;overflow:visible}
.rb-pulse rect{fill:var(--path-slate);cursor:pointer}
.rb-pulse rect:hover,.rb-pulse rect[aria-expanded=true]{fill:var(--ink)}
.rb-pulse rect:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.rb-ev:focus-visible,.rb-st:focus-visible,.rb-dot:focus-visible,.rb-many:focus-visible,.rb-ask:focus-visible,.rb-pin:focus-visible,.rb-cap:focus-visible,.rb-fold:focus-visible,.rb-back:focus-visible,.rb-sb:focus-visible,.rb-sl:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.rb-key{position:relative;flex:none;color:var(--muted);font-size:var(--fs-s)}
.rb-key summary{display:inline-flex;align-items:center;height:28px;padding:0 10px;border-radius:var(--r-pill);color:var(--ink2);list-style:none;cursor:pointer}
.rb-key summary:hover,.rb-key[open] summary{background:var(--hover);color:var(--ink)}
.rb-key summary::-webkit-details-marker{display:none}
.rb-keys{position:absolute;right:0;top:calc(100% + 6px);z-index:31;width:min(560px,calc(100vw - 48px));display:flex;flex-wrap:wrap;gap:6px 14px;padding:10px 12px;border-radius:var(--r-ml);background:var(--raise);box-shadow:var(--shadow3)}
.rb-keys span{display:inline-flex;align-items:center;gap:8px}
.rb-key .rb-dot{position:relative;margin:0;cursor:default;flex:none}
.rb-key .rb-dot::after{content:none}
.rb-key .rb-dot.m-gone::after{content:''}
.rb-tip{position:absolute;z-index:31;max-width:min(360px,90%);padding:5px 9px;transform:translate(-50%,-100%);border-radius:var(--r-s);background:var(--ink);color:var(--bg);font:var(--fs-s)/1.35 var(--font);pointer-events:none;text-wrap:balance}
.rb-pop{position:absolute;z-index:30;width:380px;max-width:calc(100% - 16px);padding:14px 16px;border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow3),inset 0 0 0 1px var(--line2)}
.rb-pop::before{content:'';position:absolute;top:-6px;left:var(--ax);width:12px;height:12px;background:var(--raise);transform:rotate(45deg);box-shadow:-1px -1px 0 var(--line2)}
.rb-pop.up::before{top:auto;bottom:-6px;box-shadow:1px 1px 0 var(--line2)}
.rb-px{position:absolute;top:8px;right:8px}
.rb-pk{display:flex;align-items:center;gap:6px;margin:0 0 4px;padding-right:30px;color:var(--ink2);font:var(--w-medium) var(--fs-xs)/1.3 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase}
.rb-pk svg{flex:none;color:var(--k)}
.rb-pkt{font:400 var(--fs-xs)/1 var(--mono);letter-spacing:0;text-transform:none;color:var(--muted)}
.rb-pt{margin:0 0 6px;font:var(--w-medium) var(--fs-l)/1.3 var(--font);color:var(--ink);overflow-wrap:anywhere;text-wrap:pretty}
.rb-pm{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:0 0 8px;font-size:var(--fs-s);color:var(--muted)}
.rb-pm:empty{display:none}
.rb-pa{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
.rb-pa:empty{display:none}
.rb-pop .dd-ppl{margin:4px 0 10px;padding-top:10px}
.rb-pop .dd-list{max-height:260px;margin:6px 0 0}
.rb-while{margin:10px 0 0;font-size:var(--fs-s);color:var(--muted)}
.rb-dot.m-said{border-radius:50% 50% 50% 0}
.rb-dot.m-said.m-out{border-radius:0 50% 50% 50%}
.rb-dot.m-said.m-face{border-radius:var(--r-s) var(--r-s) var(--r-s) 0}
.rb-dot.m-said.m-out.m-face{border-radius:0 var(--r-s) var(--r-s) var(--r-s)}
.rb-dot.m-said.m-face img{border-radius:inherit}
.rb-dot.m-chan:not(.m-face){width:16px;height:16px;margin:-2px 0 0 -8px;display:grid;place-items:center;color:var(--panel);font:var(--w-strong) 9px/1 var(--font)}
.rb-hash{position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:var(--r-xs);display:grid;place-items:center;background:var(--k);box-shadow:0 0 0 1.5px var(--panel);color:var(--panel);font:var(--w-strong) 7px/1 var(--font);font-style:normal}
.rb-filt{position:relative;flex:none;display:inline-grid;place-items:center;width:24px;height:24px;margin-left:auto;padding:0;border:0;border-radius:var(--r-s);background:none;color:var(--faint);cursor:pointer}
.rb-filt:hover,.rb-filt[aria-expanded=true]{background:var(--hover);color:var(--ink)}
.rb-filt.on{background:var(--accent-soft);color:var(--accent-ink)}
.rb-filt.on::after{content:'';position:absolute;top:3px;right:3px;width:5px;height:5px;border-radius:50%;background:var(--accent)}
.rb-filt:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.lf-pop{width:360px;max-height:min(560px,80vh);overflow:auto}
.lf-pop::before{content:none}
.lf-g{padding:10px 0;border-top:1px solid var(--line)}
.lf-g:first-of-type{border-top:0;padding-top:4px}
.lf-gt{display:flex;justify-content:space-between;margin:0 0 6px;color:var(--muted);font:var(--w-medium) var(--fs-xs)/1.3 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase}
.lf-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:4px 0}
.lf-l{display:flex;flex-direction:column;gap:2px;min-width:0;color:var(--ink);font-size:var(--fs-s)}
.lf-l small{color:var(--muted);font-size:var(--fs-xs);line-height:1.35}
.lf-src{display:inline-flex;align-items:center;gap:7px}
.lf-src svg{color:var(--muted)}
.lf-hash{width:13px;text-align:center;color:var(--muted);font-weight:var(--w-strong)}
.lf-off .lf-src{color:var(--faint)}
.lf-seg{flex:none;flex-wrap:nowrap}
.lf-seg>button{height:22px;padding:0 9px;font-size:var(--fs-xs)}
.lf-seg>button:disabled{cursor:default;opacity:.5}
.lf-chips{display:flex;flex-wrap:wrap;gap:5px;padding:3px 0}
.lf-chip{height:24px;padding:0 10px;border:0;border-radius:var(--r-pill);background:var(--panel);box-shadow:inset 0 0 0 1px var(--line2);color:var(--muted);font:var(--w-medium) var(--fs-xs)/1 var(--font);cursor:pointer}
.lf-chip[aria-pressed=true]{background:var(--accent-soft);box-shadow:inset 0 0 0 1px var(--accent);color:var(--accent-ink)}
.lf-chip:disabled{cursor:default}
.lf-line{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:3px 0;color:var(--ink);font-size:var(--fs-s)}
.lf-radios{display:flex;flex-direction:column;gap:2px}
.lf-radio{display:flex;align-items:flex-start;gap:9px;padding:5px 0;border:0;background:none;color:var(--ink);font:inherit;font-size:var(--fs-s);text-align:left;cursor:pointer}
.lf-radio i{flex:none;width:14px;height:14px;margin-top:2px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--line2)}
.lf-radio[aria-checked=true] i{box-shadow:inset 0 0 0 4px var(--accent)}
.lf-radio span{display:flex;flex-direction:column;gap:2px}
.lf-radio small{color:var(--muted);font-size:var(--fs-xs)}
.lf-hid{margin:2px 0 0;padding:9px 10px;border-radius:var(--r-m);background:var(--sunken);color:var(--ink2);font-size:var(--fs-xs);line-height:1.45}
.lf-show{padding:0;border:0;background:none;color:var(--accent-ink);font:inherit;font-weight:var(--w-medium);text-decoration:underline;cursor:pointer}
.lf-foot{display:flex;justify-content:space-between;gap:8px;margin-top:10px;padding-top:10px;border-top:1px solid var(--line)}
.lf-pop button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.rb-said{display:flex;flex-direction:column;gap:6px;max-height:240px;overflow:auto;margin:8px 0 0;padding:10px 0 0;border-top:1px solid var(--line);list-style:none}
.rb-said li{display:grid;grid-template-columns:auto 1fr;gap:1px 8px;font-size:var(--fs-s);line-height:1.4}
.rb-said li .rb-mono{grid-row:span 2;color:var(--muted);font-size:var(--fs-xs)}
.rb-said li b{color:var(--ink);font-weight:var(--w-medium)}
.rb-said li>span:last-child{color:var(--ink2);overflow-wrap:anywhere;white-space:pre-line}
.rb-said li.me b{color:var(--k)}
.rb-said .rb-said-none{display:block;color:var(--muted)}
.dd-chip.c-mgr{background:color-mix(in srgb,var(--path-amber) 18%,var(--panel));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--path-amber) 50%,transparent);color:var(--ink)}
.dd-chip.c-imp{background:var(--bad-bg);box-shadow:none;color:var(--bad-ink)}
.dd-chip.c-ext{background:none}
.dd-chip.c-bell{background:color-mix(in srgb,var(--path-slate) 18%,var(--panel));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--path-slate) 50%,transparent);color:var(--ink)}
.rb-from{display:flex;align-items:center;gap:8px}
.rb-face{flex:none;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;overflow:hidden;background:color-mix(in srgb,var(--path-blue) 26%,var(--panel));color:var(--ink);font:normal var(--w-strong) var(--fs-xs)/1 var(--font)}
.rb-face img{width:100%;height:100%;object-fit:cover}
.dd-chip.c-gone{background:none;box-shadow:none;color:var(--faint);text-decoration:line-through}
.dd-chip.c-ok{background:var(--ok-bg);box-shadow:none;color:var(--ok-ink)}
.dd-chip.c-warn{background:var(--warn-bg);box-shadow:none;color:var(--warn-ink)}
.dd-chip.c-acc{background:var(--accent-soft);box-shadow:none;color:var(--accent-ink)}
.rb-box.narrow .rb-scroll{--name:52px}
.rb-box.narrow .rb-name{gap:2px;padding:0 2px 0 8px}
.rb-box.narrow .rb-name b span,.rb-box.narrow .rb-name>.rb-n{display:none}
.rb-box.narrow .rb-name b svg{width:16px;height:16px}
.rb-box.narrow .rb-slot .btn.sm,.rb-box.narrow .rb-pa .btn{min-height:44px}
.rb-box.narrow>.wg-h{flex-wrap:wrap;padding:6px 6px 6px 12px}
.rb-box.narrow>.wg-h>.wg-g{flex:1}
.rb-box.narrow .rb-head{order:9;flex-basis:100%}
.rb-box.narrow .rb-head :is(.rb-slot,.rb-since){padding-left:0;box-shadow:none}
.rb-box.narrow .rb-ev,.rb-box.narrow .rb-st,.rb-box.narrow .rb-ask,.rb-box.narrow .rb-hl,.rb-box.narrow .rb-cap,.rb-box.narrow .rb-nowl{font-size:var(--fs-s)}
`;
