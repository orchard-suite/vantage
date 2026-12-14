/**
 * Your day's look (VAN-5056): a ribbon on Today and the full day it opens.
 * Each kind keeps one color everywhere (`dk-<kind>` sets `--k`): meetings
 * violet, calls amber, mail in blue, sent teal, closed emerald. The hours
 * outside the working day are hatched, and now is the accent line, as on
 * the Agents page. A kind's color marks an edge, an icon, or a fill; words
 * stay in ink, so they read on either theme. An ask wears its lane's
 * color (`dl-<lane>`) and a run its state's (`dr-<state>`), as the Inbox
 * and the Agents page draw them.
 */
export const DAY_CSS = `
.dk-meeting{--k:var(--path-violet)}.dk-call{--k:var(--path-amber)}.dk-mail-in{--k:var(--path-blue)}.dk-mail-out{--k:var(--path-teal)}.dk-closed{--k:var(--path-emerald)}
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
.dd-box{position:relative}
.dd-strip{position:relative}
.dd-strip::after{content:'';position:absolute;inset:0;z-index:5;border-radius:var(--r-l);box-shadow:inset 0 0 0 1px var(--line);pointer-events:none}
.dd-scroll{--hour:160px;--name:104px;overflow-x:auto;overflow-y:hidden;border-radius:var(--r-l);background:var(--panel);scrollbar-width:thin}
.dd-grid{position:relative;display:grid;grid-template-columns:var(--name) calc(24 * var(--hour));width:max-content}
.dd-name{position:sticky;left:0;z-index:4;overflow:visible;display:flex;flex-direction:column;justify-content:center;gap:4px;min-width:0;padding:0 12px 0 16px;background:var(--panel);border-right:1px solid var(--line);border-bottom:1px solid var(--line)}
.dd-name::after{content:'';position:absolute;top:0;bottom:0;left:calc(100% + 1px);width:14px;background:linear-gradient(90deg,var(--panel),transparent);pointer-events:none}
.dd-name b{font:var(--w-medium) var(--fs-s)/1 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--ink2)}
.dd-name span{display:inline-flex;align-items:center;gap:5px;font:400 var(--fs-s)/1.2 var(--mono);color:var(--muted);white-space:nowrap}
.dd-name span[class*=dk-]::before{content:'';width:8px;height:8px;flex:none;border-radius:var(--r-2xs);background:var(--k)}
.dd-rk i{display:grid;place-items:center;width:14px;height:14px;flex:none;border-radius:50%;background:var(--ok-bg);box-shadow:inset 0 0 0 1px var(--ok-line);color:var(--ok-ink)}
.dd-track{position:relative;border-bottom:1px solid var(--line)}
.dd-grid>.dd-name:nth-last-child(2),.dd-grid>.dd-track:last-child{border-bottom:0}
.dd-axis{height:30px}
.dd-hl{position:absolute;top:9px;transform:translateX(-50%);font:400 var(--fs-s)/1 var(--mono);color:var(--muted);white-space:nowrap}
.dd-hl.dd-h0{transform:none;padding-left:6px}
.dd-hl.work{color:var(--ink2)}
.dd-nowl{position:absolute;top:5px;z-index:3;padding:2px 7px;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);font:var(--w-medium) var(--fs-s)/16px var(--font);white-space:nowrap}
.dd-bg{position:absolute;top:0;bottom:0;left:var(--name);width:calc(24 * var(--hour));pointer-events:none}
.dd-off{position:absolute;top:0;bottom:0;background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--line) 60%,transparent) 0 1px,transparent 1px 10px)}
.dd-hr{position:absolute;top:0;bottom:0;width:1px;background:var(--line2)}
.dd-now{position:absolute;top:0;bottom:0;z-index:3;pointer-events:none;width:2px;margin-left:-1px;background:var(--accent)}
.dd-bar{position:absolute;z-index:2;display:flex;align-items:flex-start;gap:6px;min-width:26px;height:48px;padding:6px 8px;border:1px solid color-mix(in srgb,var(--k) 55%,transparent);border-radius:var(--r-m);background:color-mix(in srgb,var(--k) 14%,var(--panel));color:var(--ink);font:var(--w-medium) var(--fs-s)/1.25 var(--font);text-align:left;cursor:pointer}
.dd-bh{position:relative;display:flex;align-items:flex-start;gap:6px;min-width:0}
.dd-bh>svg{flex:none;margin-top:1px;color:var(--k)}
.dd-len{position:absolute;left:3px;bottom:3px;height:3px;border-radius:var(--r-pill);background:var(--k);pointer-events:none}
.dd-bar:hover{background:color-mix(in srgb,var(--k) 24%,var(--panel))}
.dd-bar.later .dd-len{background:color-mix(in srgb,var(--k) 45%,transparent)}
.dd-bar[aria-expanded=true]{border-color:var(--k);box-shadow:0 0 0 1px var(--k)}
.dd-bar.later{border-style:dashed;background:var(--panel)}
.dd-bt{min-width:0;max-width:320px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere}
.dd-btx{position:absolute;top:-8px;right:3px;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--ok-bg);box-shadow:inset 0 0 0 1.5px var(--ok-line),0 0 0 2px var(--panel);color:var(--ok-ink)}
.dd-bar:focus-visible,.dd-bin:focus-visible,.dd-pill:focus-visible,.dd-node:focus-visible,.dd-back:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.dd-corner{align-items:flex-start}
.dd-back{display:inline-flex;align-items:center;gap:3px;height:26px;padding:0 9px;border:0;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);font:var(--w-medium) var(--fs-s)/1 var(--font);cursor:pointer}
.dd-mid{position:absolute;left:0;right:0;top:50%;height:1px;background:var(--line2)}
.dd-bin{position:absolute;z-index:2;padding:0;border:0;background:none;cursor:pointer}
.dd-bin.up{bottom:50%}
.dd-bin:not(.up){top:50%}
.dd-bin i{position:absolute;left:2px;right:2px;border-radius:var(--r-2xs);background:var(--k)}
.dd-bin.up i{bottom:0}
.dd-bin:not(.up) i{top:0}
.dd-bin:hover i{background:color-mix(in srgb,var(--k) 80%,var(--ink))}
.dd-bin[aria-expanded=true] i{box-shadow:0 0 0 2px var(--ink)}
.dd-bin em{position:absolute;left:50%;transform:translateX(-50%);font:var(--w-medium) var(--fs-s)/1 var(--mono);font-style:normal;color:var(--ink2);white-space:nowrap}
.dd-bin.up em{top:0}
.dd-bin:not(.up) em{bottom:0}
.dd-work{height:58px}
.dd-work .dd-ask{top:14px}
.dd-work .dd-pill{top:40px}
.dd-askn::before{content:'';width:8px;height:8px;flex:none;transform:rotate(45deg) scale(.8);border-radius:var(--r-2xs);background:var(--lane-answer)}
.dd-more{font:400 var(--fs-s)/1.2 var(--mono);color:var(--muted)}
.dd-more:hover{color:var(--ink)}
.dl-approve{--k:var(--lane-approve)}.dl-answer{--k:var(--lane-answer)}.dl-decide{--k:var(--lane-decide)}.dl-do{--k:var(--lane-do)}
.dd-ask{position:absolute;top:50%;z-index:2;display:grid;place-items:center;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:var(--r-s)}
.dd-ask i{width:11px;height:11px;transform:rotate(45deg);border-radius:var(--r-2xs);background:var(--k);box-shadow:0 0 0 2px var(--panel)}
.dd-ask:hover i,.dd-ask:focus-visible i{box-shadow:0 0 0 2px var(--panel),0 0 0 4px var(--k)}
.dr-working{--k:var(--run-work)}.dr-finished{--k:var(--run-done)}.dr-stopped{--k:var(--run-stop)}.dr-waiting{--k:var(--run-wait)}
.dd-run{position:absolute;z-index:2;display:flex;align-items:center;height:18px;min-width:0;container-type:inline-size;text-decoration:none}
.dd-run i{position:absolute;inset:1px 0;border-radius:var(--r-xs);background:color-mix(in srgb,var(--k) 24%,var(--panel));box-shadow:inset 3px 0 0 var(--k)}
.dr-stopped i{box-shadow:inset 3px 0 0 var(--k),inset -3px 0 0 var(--k)}
.dr-waiting i{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--run-wait) 30%,var(--panel)) 0 4px,color-mix(in srgb,var(--run-wait-deep) 30%,var(--panel)) 4px 8px)}
.dd-run span{position:sticky;left:calc(var(--name) + 6px);min-width:0;padding:0 8px 0 9px;font:var(--w-medium) var(--fs-xs)/1 var(--font);color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@container (max-width:56px){.dd-run span{display:none}.dd-run i{background:var(--k)}}
.dd-run:hover i,.dd-run:focus-visible i{box-shadow:inset 3px 0 0 var(--k),0 0 0 2px var(--ink)}
.dd-pill{position:absolute;top:50%;z-index:2;display:inline-flex;align-items:center;justify-content:center;gap:4px;min-width:28px;height:28px;margin-top:-14px;padding:0 8px;transform:translateX(-50%);border:1px solid color-mix(in srgb,var(--k) 55%,transparent);border-radius:var(--r-pill);background:color-mix(in srgb,var(--k) 14%,var(--panel));color:var(--ink);font:var(--w-medium) var(--fs-s)/1 var(--font);cursor:pointer}
.dd-pill>svg{color:var(--k)}
.dd-pill:hover{background:color-mix(in srgb,var(--k) 24%,var(--panel))}
.dd-pill[aria-expanded=true]{border-color:var(--k);box-shadow:0 0 0 1px var(--k)}
.dd-tip{position:absolute;z-index:31;max-width:min(360px,90%);padding:5px 9px;transform:translate(-50%,-100%);border-radius:var(--r-s);background:var(--ink);color:var(--bg);font:var(--fs-s)/1.35 var(--font);pointer-events:none;text-wrap:balance}
.dd-card{position:relative;z-index:30;margin-top:14px;padding:16px 18px;border-top:3px solid var(--k);border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow3),inset 0 0 0 1px var(--line2)}
.dd-card::before{content:'';position:absolute;top:-11px;left:var(--ax);width:14px;height:8px;margin-left:-7px;background:var(--k);clip-path:polygon(50% 0,100% 100%,0 100%)}
.dd-cx{position:absolute;top:8px;right:8px}
.dd-ck{display:flex;align-items:center;gap:6px;margin:0;padding-right:34px;font:var(--w-medium) var(--fs-s)/1.3 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--ink2)}
.dd-ck svg{flex:none;color:var(--k)}
.dd-ct{margin:6px 0;font:400 var(--fs-2xl)/1.15 var(--display);color:var(--ink);overflow-wrap:anywhere;text-wrap:pretty}
.dd-cm{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:0;font-size:var(--fs-s);color:var(--muted)}
.dd-ppl{display:flex;align-items:center;gap:10px;margin-top:12px;padding-top:12px;border-top:1px solid var(--line);font-size:var(--fs-s);color:var(--ink2)}
.dd-faces{display:inline-flex;flex:none;gap:4px}
.dd-card .dd-acts{margin-top:14px}
.dd-while{margin:12px 0 0;font-size:var(--fs-s);color:var(--muted)}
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
.dd-scroll{--hour:120px;--name:84px}
.dd-name{padding:0 8px}
.dd-just{padding:10px 12px}
.dd-just .btn.sm,.dd-card .btn,.dd-open{min-height:44px}
.dd-card{padding:14px}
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
