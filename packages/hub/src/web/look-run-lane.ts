/** One lane of runs (VAN-5059 point 8), as Today, Builders, and an item draw it: a bar per run, its state's color, a waiting run striped. */
export const RUN_LANE_CSS = `
.rl{position:relative;flex:none}
.rl-fit{width:100%;margin:2px 0 10px}
.rl-run{position:absolute;z-index:2;display:flex;align-items:center;height:16px;min-width:6px;padding:0;border:0;background:none;color:inherit;text-decoration:none;cursor:pointer}
.rl-run i{position:absolute;inset:1px 0;border-radius:var(--r-xs);background:color-mix(in srgb,var(--k) 24%,var(--panel));box-shadow:inset 3px 0 0 var(--k)}
.rl-run[data-state=working]{--k:var(--run-work)}.rl-run[data-state=finished]{--k:var(--run-done)}.rl-run[data-state=stopped]{--k:var(--run-stop)}.rl-run[data-state=waiting]{--k:var(--run-wait)}
.rl-run[data-state=stopped] i{box-shadow:inset 3px 0 0 var(--k),inset -3px 0 0 var(--k)}
.rl-run[data-state=waiting] i{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--run-wait) 30%,var(--panel)) 0 4px,color-mix(in srgb,var(--run-wait-deep) 30%,var(--panel)) 4px 8px)}
.rl-run span{position:relative;padding:0 8px 0 9px;overflow:hidden;font:var(--w-medium) var(--fs-xs)/16px var(--font);color:var(--ink);white-space:nowrap;text-overflow:ellipsis}
.rl-run:hover i,.rl-run[aria-expanded=true] i{box-shadow:inset 3px 0 0 var(--k),0 0 0 2px var(--ink)}
.rl-run:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
/* On a phone a bar takes a finger: its box grows to 24px about the same 14px bar, the lane's rows unmoved. */
@media (max-width:640px){.rl-run{height:24px;margin-top:-4px}.rl-run i{inset:5px 0}}
`;
