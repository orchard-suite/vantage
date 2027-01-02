/**
 * One lane of runs (VAN-5059 point 8), as Today, Builders, and an item draw
 * it: a line per piece of work in its state's color, tall where an agent
 * worked, thin where it was only open, striped where it waits on its person,
 * with its busy minutes, its words, and its big moments on it. Below it,
 * one agent's own work with its waits folded (VAN-5106): the pulse on an
 * item, in its builder's chat, and beside a line that says where it stands.
 */
export const RUN_LANE_CSS = `
.rl{position:relative;flex:none}
.rl-fit{width:100%;margin:2px 0 10px}
.rl-rest{margin:0;padding:2px 0;border:0;background:none;font:var(--w-medium) var(--fs-xs)/16px var(--font);color:var(--ink2);cursor:pointer}.rl-rest:hover{color:var(--ink);text-decoration:underline}
.rl-run{position:absolute;z-index:2;height:20px;min-width:6px;padding:0;border:0;background:none;color:inherit;text-align:left;text-decoration:none;cursor:pointer}
.rl-run[data-state=working]{--k:var(--run-work)}.rl-run[data-state=finished]{--k:var(--run-done)}.rl-run[data-state=stopped]{--k:var(--run-stop)}.rl-run[data-state=waiting]{--k:var(--run-wait)}
.rl-run i{position:absolute;top:0;height:20px;border-radius:var(--r-xs);background:color-mix(in srgb,var(--k) 20%,var(--panel))}
.rl-run .rl-quiet{top:9px;height:2px;border-radius:0;background:color-mix(in srgb,var(--k) 60%,var(--panel))}
.rl-run .rl-wait{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--run-wait) 34%,var(--panel)) 0 5px,color-mix(in srgb,var(--run-wait) 16%,var(--panel)) 5px 10px)}
.rl-bars{position:absolute;inset:0;overflow:visible;pointer-events:none;fill:none;stroke:color-mix(in srgb,var(--k) 46%,transparent);stroke-width:2}
.rl-tt,.rl-w{position:relative;z-index:3;display:inline-block;max-width:none;padding:2px 0 0 6px;overflow:hidden;font:var(--w-medium) var(--fs-xs)/16px var(--font);color:var(--ink2);white-space:nowrap;text-overflow:ellipsis;text-shadow:0 0 3px var(--panel),0 0 3px var(--panel),0 0 2px var(--panel),0 0 2px var(--panel)}
.rl-tt b{font-weight:var(--w-strong);color:var(--ink)}.rl-tt em{font-style:normal;color:var(--muted)}
.rl-w{position:absolute;top:0;padding-left:0;color:var(--warn-ink);font-weight:var(--w-strong)}
.rl-m{position:absolute;z-index:4;top:2px;width:16px;height:16px;margin-left:-8px;display:grid;place-items:center;border-radius:50%;background:var(--run-done);box-shadow:0 0 0 1.5px var(--panel);color:var(--panel);font:var(--w-strong) 11px/1 var(--font)}
.rl-m.m-asked{background:var(--run-wait-deep)}.rl-m.m-shipped{background:var(--run-work)}.rl-m.m-stopped{background:var(--run-stop)}
.rl-e{position:absolute;top:3px;font:var(--w-medium) var(--fs-xs)/14px var(--font);color:var(--muted);white-space:nowrap}
.rl-run:hover i,.rl-run[aria-expanded=true] i{box-shadow:0 0 0 1px var(--k)}
.rl-run:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
/* On a phone a line takes a finger: its press reaches past its 20px, the lane's rows unmoved. */
@media (max-width:640px){.rl-run::after{content:'';position:absolute;inset:-2px 0}}
.fl-fit{width:100%;min-width:0;min-height:22px}
.fl{--on:var(--panel);font-family:var(--font)}
.fl-l{position:relative;height:22px}
.fl-s{position:absolute;top:1px;height:20px;overflow:hidden;border-radius:var(--r-xs);background:color-mix(in srgb,var(--run-work) 20%,var(--on))}
.fl-s.now{box-shadow:0 0 0 1.5px var(--run-work)}
.fl-s i{position:absolute;bottom:0;width:3px;border-radius:calc(var(--r-2xs)/2);background:var(--run-work)}
.fl-long{position:absolute;inset:0 0 0 auto;background:color-mix(in srgb,var(--run-work) 41%,var(--on))}
.fl-w{position:absolute;top:1px;height:20px;border-radius:var(--r-xs);display:grid;place-items:center}
.fl-w b{z-index:1;padding:0 4px;background:var(--on);color:var(--muted);font-size:11.5px;font-weight:600;line-height:16px;white-space:nowrap}
.fl-w:not(.you)::before{content:'';position:absolute;left:0;right:0;top:9px;height:2px;background:color-mix(in srgb,var(--run-done) 60%,var(--on))}
.fl-w.you{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--run-wait) 34%,var(--on)) 0 5px,color-mix(in srgb,var(--run-wait) 16%,var(--on)) 5px 10px)}
.fl-w.you b{padding:0;background:none;color:var(--warn-ink)}
.fl-x{position:relative;height:17px;margin-top:3px;color:var(--muted);font-size:11.5px;line-height:17px}
.fl-x span{position:absolute;white-space:nowrap}
/* The pulse is a press that lists what it shows. */
.pu{display:block;width:100%;margin:0;padding:0;border:0;border-radius:var(--r-s);background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.pu:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.pu-sum{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 10px;margin-top:4px;color:var(--muted);font-size:13px;line-height:1.45}
.pu-sum b{color:var(--ink);font-weight:560}
.pu-list{display:grid;grid-template-columns:10px minmax(0,1fr) auto;gap:8px;width:min(34rem,calc(100vw - 48px));margin:0;padding:10px 12px;color:var(--ink);font-size:13px;line-height:1.45;list-style:none}
.pu-list>li{display:grid;grid-column:1/-1;grid-template-columns:subgrid}
.pu-list>li>span:last-child{color:var(--muted);white-space:nowrap}
.pu-says{width:min(34rem,calc(100vw - 48px));margin:0;padding:8px 12px 10px;border-top:1px solid var(--line);color:var(--muted);font-size:13px;line-height:1.45}
.pu-k{width:10px;height:10px;margin-top:4px;border-radius:calc(var(--r-s)/2);background:color-mix(in srgb,var(--run-work) 41%,var(--panel))}
.pu-k.you{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--run-wait) 60%,var(--panel)) 0 3px,color-mix(in srgb,var(--run-wait) 16%,var(--panel)) 3px 6px)}
.pu-k.other{height:2px;margin-top:8px;border-radius:0;background:color-mix(in srgb,var(--run-done) 60%,var(--panel))}
`;
