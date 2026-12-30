/**
 * Your day's look (VAN-5056): a ribbon on Today and the full day it opens.
 * Each kind keeps one color everywhere (`dk-<kind>` sets `--k`): meetings
 * violet, calls amber, mail in blue, sent teal, closed emerald. The hours
 * outside the working day are hatched, and now is the accent line, as on
 * the Agents page. A kind's color marks an edge, an icon, or a fill; words
 * stay in ink, so they read on either theme. A calendar entry is slate, an
 * ask the accent, what was made for the person pink, and a run wears its
 * state's color (`dr-<state>`), as the Agents page draws it. The ribbon's
 * own look is `look-ribbon.ts`, and its lanes' `look-day-lanes.ts`.
 */
export const DAY_CSS = `
.dk-meeting{--k:var(--path-violet)}.dk-call{--k:var(--path-amber)}.dk-mail-in{--k:var(--path-blue)}.dk-mail-out{--k:var(--path-teal)}.dk-said-in{--k:var(--path-blue)}.dk-said-out{--k:var(--path-teal)}.dk-closed{--k:var(--path-emerald)}
.dk-entry{--k:var(--path-slate)}.dk-made{--k:var(--path-pink)}.dk-run{--k:var(--path-slate)}.dk-asked{--k:var(--accent)}
.td-day .td-arrows{align-items:center}
.dd-open{display:inline-flex;align-items:center;gap:6px;height:28px;margin-right:6px;padding:0 11px;border:0;border-radius:var(--r-pill);background:none;box-shadow:inset 0 0 0 1px var(--line2);color:var(--ink2);font:var(--w-medium) var(--fs-s)/1 var(--font);cursor:pointer;white-space:nowrap}
.dd-open:hover:not(:disabled){color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink2)}
.dd-open:disabled{color:var(--faint);cursor:default}
.dd-just{display:grid;grid-template-columns:16px minmax(0,1fr);align-items:start;gap:8px 12px;margin:0 0 10px;padding:12px 16px;border-radius:var(--r-m);background:var(--panel);box-shadow:inset 0 0 0 1px var(--line),inset 3px 0 0 var(--k)}
.dd-just>svg{margin-top:4px;color:var(--k)}
.dd-just>p{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;min-width:0;margin:0}
.dd-just>.dd-acts{grid-column:2}
.dd-jk{font:var(--w-medium) var(--fs-s)/1.4 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--accent-ink)}
.dd-just b{font:400 20px/1.25 var(--display);color:var(--ink);overflow-wrap:anywhere}
.dd-jw{font:400 var(--fs-s)/1.2 var(--mono);color:var(--muted)}
.dd-chip{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px;border-radius:var(--r-pill);background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line2);color:var(--ink2);font:var(--w-medium) var(--fs-s)/1 var(--font);white-space:nowrap}
.dd-chip.just{background:var(--accent-soft);box-shadow:none;color:var(--accent-ink)}
.dd-chip.ready{background:var(--ok-bg);box-shadow:inset 0 0 0 1px var(--ok-line);color:var(--ok-ink)}
.dd-chip.quiet{padding:0;background:none;box-shadow:none;color:var(--muted)}
.dd-acts{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.dd-said{font-size:var(--fs-s);color:var(--bad-ink)}
.dd-hl{position:absolute;top:9px;transform:translateX(-50%);font:400 var(--fs-s)/1 var(--mono);color:var(--muted);white-space:nowrap}
.dd-hl.dd-h0{transform:none;padding-left:6px}
.dd-hl.work{color:var(--ink2)}
.dd-off{position:absolute;top:0;bottom:0;background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--line) 60%,transparent) 0 1px,transparent 1px 10px)}
.dd-hr{position:absolute;top:0;bottom:0;width:1px;background:var(--line2)}
.dd-node:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.dd-now{position:absolute;top:0;bottom:0;z-index:3;pointer-events:none;width:2px;margin-left:-1px;background:var(--accent)}
.dr-working{--k:var(--run-work)}.dr-finished{--k:var(--run-done)}.dr-stopped{--k:var(--run-stop)}.dr-waiting{--k:var(--run-wait)}
.dr-stopped i{box-shadow:inset 3px 0 0 var(--k),inset -3px 0 0 var(--k)}
.dr-waiting i{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--run-wait) 30%,var(--panel)) 0 4px,color-mix(in srgb,var(--run-wait-deep) 30%,var(--panel)) 4px 8px)}
.dd-ct{margin:6px 0;font:400 var(--fs-2xl)/1.15 var(--display);color:var(--ink);overflow-wrap:anywhere;text-wrap:pretty}
.dd-cm{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:0;font-size:var(--fs-s);color:var(--muted)}
.dd-ppl{display:flex;align-items:center;gap:10px;margin-top:12px;padding-top:12px;border-top:1px solid var(--line);font-size:var(--fs-s);color:var(--ink2)}
.dd-faces{display:inline-flex;flex:none;gap:4px}
.dd-list{max-height:280px;margin:10px 0 0;padding:0;overflow:auto;list-style:none}
.dd-list.flat{max-height:none;margin:0;padding:2px 0}
.dd-row{display:grid;grid-template-columns:44px 16px minmax(0,1fr);align-items:baseline;gap:8px;padding:7px 0;border-top:1px solid var(--line);font-size:var(--fs-m)}
.dd-list.flat .dd-row{border-top:1px solid var(--line)}
.dd-row>svg{align-self:center;color:var(--k)}
.dd-rt{font:400 var(--fs-s)/1.4 var(--mono);color:var(--faint)}
.dd-rl{min-width:0;overflow-wrap:anywhere;color:var(--ink2)}
.dd-rl a{color:inherit;text-decoration:none}
.dd-rl a:hover{color:var(--ink);text-decoration:underline;text-underline-offset:3px}
.dd-rl small{display:block;font-size:var(--fs-s);color:var(--muted)}
.dd-full{width:calc(100vw - 32px);max-width:none;height:calc(100dvh - 32px);max-height:none;margin:16px;padding:0;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--bg);color:var(--ink);box-shadow:var(--shadow3)}
.dd-full::backdrop{background:var(--scrim)}
.dd-fd{display:flex;flex-direction:column;height:100%;min-height:0;overflow-y:auto}
.dd-fh{position:sticky;top:0;z-index:6;display:flex;align-items:flex-start;gap:12px;padding:18px 24px 14px;border-bottom:1px solid var(--line);background:var(--bg)}
.dd-fh>div{flex:1;min-width:0}
.dd-fh h2{margin:0;font:400 var(--fs-3xl)/1.1 var(--display)}
.dd-fc{margin:4px 0 0;font-size:var(--fs-m);color:var(--muted);text-wrap:balance}
.dd-lscroll{flex:none;overflow-x:auto;overflow-y:hidden;border-bottom:1px solid var(--line);background:var(--panel);scrollbar-width:thin}
.dd-line{position:relative}
.dd-line .dd-hl{top:10px}
.dd-axisline{position:absolute;left:0;right:0;top:var(--y);height:2px;margin-top:-1px;background:var(--line2)}
.dd-later{position:absolute;right:0;top:var(--y);height:2px;margin-top:-1px;background:repeating-linear-gradient(90deg,var(--line2) 0 6px,var(--panel) 6px 11px)}
.dd-now b{position:absolute;top:30px;left:6px;padding:2px 7px;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);font:var(--w-medium) var(--fs-s)/16px var(--font);white-space:nowrap}
.dd-band{position:absolute;bottom:0;height:4px;border-radius:var(--r-pill) var(--r-pill) 0 0;background:var(--accent)}
.dd-quiet{position:absolute;top:calc(var(--y) - 24px);transform:translateX(-50%);font:var(--w-medium) var(--fs-s)/1 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--faint);white-space:nowrap}
.dd-span{position:absolute;height:8px;margin-top:-4px;border-radius:var(--r-xs);background:var(--k)}
.dd-span.later{background:color-mix(in srgb,var(--k) 35%,transparent)}
.dd-node{position:absolute;z-index:3;display:grid;place-items:center;width:30px;height:30px;margin:-15px 0 0 -15px;padding:0;border:1.5px solid var(--k);border-radius:50%;background:color-mix(in srgb,var(--k) 16%,var(--panel));color:var(--k);cursor:pointer;transition:transform var(--d-1) var(--ease)}
.dd-node.talk{width:36px;height:36px;margin:-18px 0 0 -18px}
.dd-node:hover{transform:scale(1.1)}
.dd-node[aria-pressed=true]{box-shadow:0 0 0 3px var(--panel),0 0 0 5px var(--k)}
.dd-node.later{border-style:dashed;background:var(--panel)}
.dd-badge{position:absolute;top:-8px;right:-11px;min-width:20px;height:18px;padding:0 5px;border-radius:var(--r-pill);background:var(--raise);box-shadow:inset 0 0 0 1.5px var(--k);color:var(--ink);font:var(--w-strong) var(--fs-s)/18px var(--font);text-align:center}
.dd-pin,.dd-stem{position:absolute;z-index:1;width:1px;background:var(--line2)}
.dd-lab{position:absolute;z-index:2;display:flex;flex-direction:column;gap:3px;width:210px;padding:4px 8px;border:0;border-left:1px solid var(--line2);background:var(--panel);color:inherit;font:inherit;text-align:left;cursor:pointer}
.dd-lw{font:400 var(--fs-s)/1 var(--mono);color:var(--faint)}
.dd-lt{overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;font:var(--w-medium) var(--fs-m)/1.3 var(--font);color:var(--ink);overflow-wrap:anywhere}
.dd-lm{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;font-size:var(--fs-s);color:var(--muted)}
.dd-reel{flex:none;display:flex;align-items:flex-start;gap:14px;padding:18px 24px 24px;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x proximity;scroll-padding-inline:24px;scrollbar-width:thin}
.dd-chap{flex:none;width:320px;padding:14px 16px;border-radius:var(--r-l);background:var(--panel);box-shadow:inset 0 0 0 1px var(--line);scroll-snap-align:start}
.dd-chap.talk{width:380px;box-shadow:inset 0 0 0 1px var(--line),inset 3px 0 0 var(--path-violet)}
.dd-chap.later{background:none;box-shadow:inset 0 0 0 1px var(--line2)}
.dd-chap.on{box-shadow:inset 0 0 0 2px var(--ink2)}
.dd-chap.nowc{width:250px;background:var(--accent-soft);box-shadow:inset 0 0 0 1px var(--accent)}
.dd-cw{margin:0;font:400 var(--fs-s)/1.2 var(--mono);color:var(--muted)}
.nowc .dd-cw{color:var(--accent-ink)}
.dd-chap .dd-ct{font-size:20px}
.dd-talks{margin:8px 0 0;padding:0;list-style:none}
.dd-talks li{display:grid;grid-template-columns:18px minmax(0,1fr);gap:8px;padding:9px 0;border-top:1px solid var(--line)}
.dd-talks li>svg{margin-top:2px;color:var(--k)}
.dd-talks li>div{display:flex;flex-direction:column;gap:6px;min-width:0}
.dd-tn{font:var(--w-medium) var(--fs-l)/1.3 var(--font);color:var(--ink);overflow-wrap:anywhere}
.dd-during{margin-top:4px;padding-top:8px;border-top:1px solid var(--line)}
.dd-during>p{margin:0 0 2px;font:var(--w-medium) var(--fs-s)/1.4 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--faint)}
.dd-fr{display:grid;grid-template-columns:18px minmax(0,1fr);gap:8px;padding:8px 0;border-top:1px solid var(--line)}
.dd-during>p+.dd-fr,.dd-during>p+.dd-list .dd-row{border-top:0}
.dd-fr>svg{margin-top:4px;color:var(--k)}
.dd-op{min-height:24px;padding:0;border:0;background:none;color:var(--ink);font:var(--w-medium) var(--fs-l)/1.4 var(--font);text-align:left;text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:4px;cursor:pointer}
.dd-op:hover{text-decoration-color:var(--ink)}
.dd-op[aria-expanded=true]{text-decoration-color:var(--accent)}
.dd-fm{display:block;font-size:var(--fs-s);color:var(--muted);overflow-wrap:anywhere}
.dd-fold{display:grid;grid-template-rows:0fr;transition:grid-template-rows var(--d-3) var(--ease)}
.dd-fold.open{grid-template-rows:1fr}
.dd-fold>div{overflow:hidden}
.dd-fold .dd-list{max-height:none}
.dd-next{margin:8px 0 0;font-size:var(--fs-m);color:var(--ink2)}
@container main (max-width:599px){
.dd-just{padding:10px 12px}
.dd-just .btn.sm,.dd-open{min-height:44px}
.dd-op{min-height:44px}
.dd-rl a{display:inline-block;min-height:24px;padding:3px 0}
}
@media (max-width:640px){
.dd-full{width:100vw;height:100dvh;margin:0;border:0;border-radius:0}
.dd-fh{padding:12px 14px}
.dd-fh .td-arrow,.dd-fh .td-x{width:44px;height:44px}
.dd-reel{padding:14px}
.dd-chap{width:82vw}
.dd-chap.talk{width:86vw}
.dd-chap.nowc{width:62vw}
.dd-reel .btn.sm{min-height:44px}
.dd-full .dd-rl a{display:inline-block;min-height:24px;padding:3px 0}
}
`;
