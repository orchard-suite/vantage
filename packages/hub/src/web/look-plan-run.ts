/**
 * Orchestrate's Plan look (the app's plan-run.tsx): the running plan's
 * strip, the builders' line, its rows in a grid of fixed columns, the start
 * ask that floats over the rows under the one it asks about, and the line
 * that opens every other order. The narrow rules come last, so they win.
 */
export const PLAN_RUN_CSS = `
.pr{display:flex;flex-direction:column;padding:14px 16px 16px;container-type:inline-size}
.pr-none{color:var(--muted);font-size:var(--fs-m);margin:8px 0 16px}
.pr-ph{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:12px 16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--raise)}
.pr-name{font:400 26px/1 var(--display);color:var(--ink);text-decoration:none}
.pr-name:hover{text-decoration:underline;text-underline-offset:4px}
.pr-meta{color:var(--muted);font-size:var(--fs-m)}
.pr-ph select{height:26px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--raise);color:var(--ink2);font:inherit;font-size:12.5px;padding:0 6px}
.pr-burn{margin-left:auto;display:flex;align-items:center;flex-wrap:wrap;gap:10px;color:var(--muted);font-size:12.5px}
.pr-bar{width:150px;height:8px;border-radius:var(--r-xs);background:var(--sunken);overflow:hidden;display:flex}
.pr-bar i{display:block;height:100%}
.pr-bar i.ok{background:var(--leaf)}
.pr-bar i.acc{background:var(--accent)}
.pr-fit{display:inline-flex;align-items:center;gap:6px;color:var(--ok-ink)}
.pr-fit.over{color:var(--warn-ink)}
.pr-fit.none{color:var(--muted)}
.pr-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:currentColor;flex:none}
.pr-dot.ok{background:var(--leaf)}
.pr-dot.warn{background:var(--warning)}
.pr-slots{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:14px;color:var(--muted);font-size:12.5px}
.pr-lbl{font-family:var(--mono);font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--faint);font-weight:var(--w-strong)}
.pr-slot{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:var(--r-m);padding:4px 9px;background:var(--raise);color:var(--ink2);text-decoration:none}
.pr-counts b{color:var(--ink)}
.pr-list{margin-top:12px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--raise);position:relative}
.pr-r{display:grid;grid-template-columns:22px 56px 64px minmax(0,1fr) 160px 76px 190px 62px;gap:10px;align-items:center;min-height:48px;box-sizing:border-box;padding:10px 14px;border-bottom:1px solid var(--line);font-size:13.5px}
.pr-r:last-child{border-bottom:0}
.pr-r.hot{background:var(--accent-soft)}
.pr-r.done{color:var(--muted)}
.pr-r>:nth-child(9){grid-column:1/-1}
.pr-rk{font-family:var(--mono);font-size:var(--fs-s);color:var(--faint);text-align:right}
.pr-key{font-family:var(--mono);font-size:var(--fs-s);color:var(--muted);text-decoration:none}
.pr-ti{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:var(--w-medium);color:inherit;text-decoration:none;min-width:0}
.pr-key:hover,.pr-ti:hover{text-decoration:underline;text-underline-offset:3px}
.pr-who{font-size:12.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pr-act{display:flex;justify-content:flex-end}
.pr-pill{display:inline-flex;justify-content:center;align-items:center;height:22px;padding:0 8px;border-radius:var(--r-s);font-size:var(--fs-s);font-weight:var(--w-medium);border:1px solid var(--line2);background:var(--raise);color:var(--ink2);white-space:nowrap}
.pr-pill.ok,.pr-pill.run{background:var(--ok-bg);border-color:var(--ok-line);color:var(--ok-ink)}
.pr-pill.acc{background:var(--accent-soft);border-color:color-mix(in srgb,var(--accent) 30%,transparent);color:var(--accent-ink)}
.pr-pill.warn{background:var(--warn-bg);border-color:var(--warn-line);color:var(--warn-ink)}
.pr-anchor{position:relative;height:0;z-index:3}
.pr-pop{position:absolute;right:14px;top:-4px;width:470px;max-width:calc(100% - 28px);background:var(--raise);border:1px solid var(--line2);border-radius:var(--r-l);box-shadow:var(--shadow3);padding:14px 16px}
.pr-pop h4{margin:0 0 2px;font-size:15px}
.pr-pops{color:var(--muted);font-size:12.5px;margin-bottom:10px}
.pr-w{display:grid;grid-template-columns:22px 1fr;gap:10px;padding:10px 0;border-top:1px solid var(--line)}
.pr-i{width:20px;height:20px;border-radius:50%;background:var(--warn-bg);border:1px solid var(--warn-line);color:var(--warn-ink);font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center}
.pr-w p{margin:0 0 7px;font-size:13px;color:var(--ink2)}
.pr-acts{display:flex;flex-wrap:wrap;gap:8px}
.pr-wall{margin-top:4px;padding:9px 11px;border-radius:var(--r-m);background:var(--bg);border:1px solid var(--line);font-size:12.5px;color:var(--ink2);display:grid;grid-template-columns:auto 1fr 1fr;gap:6px 16px;align-items:start}
.pr-wall b{font-weight:var(--w-strong)}
.pr-foot{display:flex;gap:10px;margin-top:10px;justify-content:flex-end}
.pr-out{margin-top:12px;color:var(--muted);font-size:var(--fs-m)}
.pr-out summary{cursor:pointer;list-style:none}
.pr-out summary::-webkit-details-marker{display:none}
.pr-out[open] summary{margin-bottom:10px}
@container (max-width:820px){.pr-burn{margin-left:0}.pr-r{grid-template-columns:22px 56px minmax(0,1fr) 76px 62px}.pr-r>.pr-key,.pr-r>.pl-feat,.pr-r>.pr-who{display:none}.pr-pop{left:14px;right:14px;width:auto}}
`;
