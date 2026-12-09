/**
 * Sprout's dock, pill, and face (VAN-5042, VAN-5025). On a wide screen the
 * dock is a column of the frame beside the page; at 1100px and below it
 * lays over the page; on a phone it is a sheet over the page, above the tab
 * bar. The pill rides the foot of the page's content. The face moves once
 * when its state changes and then is still; with less motion asked for, it
 * changes without moving. Nothing of Sprout shows while a diagram presents.
 * In a pane inside an Office app (VAN-5030) the dock is the whole pane, at
 * any width.
 */
export const DOCK_CSS = `
.shell.dock-open{grid-template-columns:56px minmax(0,1fr) 400px}
.shell.dock-open.panel-open{grid-template-columns:56px 256px minmax(0,1fr) 400px}
.sdock{position:sticky;top:0;height:100vh;height:100dvh;display:flex;flex-direction:column;min-width:0;border-left:1px solid var(--line);background:var(--panel);z-index:36}
.sdock-head{display:flex;align-items:center;gap:6px;min-height:48px;padding:6px 8px 6px 12px;border-bottom:1px solid var(--line)}
.sdock-face{display:inline-grid;place-items:center;flex:none}
.sdock-title{display:inline-flex;align-items:center;gap:4px;min-width:0;padding:4px 6px;margin-left:-2px;border:0;border-radius:var(--r-s);background:none;color:var(--muted);font:inherit;cursor:pointer}
.sdock-title b{color:var(--ink);font-weight:var(--w-medium);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sdock-title:hover{background:var(--hover)}
.sdock-acts{margin-left:auto;display:flex;gap:2px;flex:none}
.sdock-chat{position:relative;display:flex;flex-direction:column;flex:1;min-height:0}
.sdock .chat-lane{padding-inline:.75rem}
::highlight(sprout-mark){background:var(--accent-soft);color:var(--ink)}
.spill-row{position:sticky;bottom:0;height:0;display:flex;justify-content:center;overflow:visible;z-index:34;pointer-events:none}
.spill{pointer-events:auto;transform:translateY(calc(-100% - 16px));display:inline-flex;align-items:center;gap:8px;max-width:min(420px,calc(100% - 32px));height:36px;padding:0 14px 0 10px;border:1px solid var(--line2);border-radius:var(--r-pill);background:var(--raise);color:var(--ink2);box-shadow:var(--shadow2);font:var(--w-medium) var(--fs-s) var(--font);cursor:pointer}
.spill:hover{border-color:var(--accent);color:var(--ink)}
.spill-t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.spill-t b{font-weight:var(--w-strong);color:var(--ink)}
.sface{display:block;color:var(--muted);overflow:visible}
.sface .sf-plant{transform-origin:12px 22px;transition:transform var(--d-2) var(--ease)}
.sface .sf-l{transform-origin:12px 15px;transition:transform var(--d-2) var(--ease)}
.sface .sf-r{transform-origin:12px 12px;transition:transform var(--d-2) var(--ease)}
.sface .sf-bud{opacity:0;transition:opacity var(--d-2) var(--ease)}
.sface[data-state=opened],.sface[data-state=turned],.sface[data-state=working]{color:var(--accent)}
.sface[data-state=opened] .sf-l{transform:rotate(14deg)}
.sface[data-state=opened] .sf-r{transform:rotate(-10deg)}
.sface[data-state=turned] .sf-plant{transform:rotate(-14deg)}
.sface[data-state=working] .sf-l{transform:rotate(38deg) scale(.82)}
.sface[data-state=working] .sf-r{transform:rotate(-30deg) scale(.82)}
.sface[data-state=working] .sf-bud{opacity:1}
.sface[data-state=done]{color:var(--ok-ink)}
.sface[data-state=done] .sf-l{transform:rotate(-8deg) scale(1.08)}
.sface[data-state=done] .sf-r{transform:rotate(8deg) scale(1.08)}
.sface[data-state=failed]{color:var(--bad-ink)}
.sface[data-state=failed] .sf-l{transform:rotate(-42deg)}
.sface[data-state=failed] .sf-r{transform:rotate(56deg)}
.rb[aria-current=page] .sface{color:var(--ink)}
@media (prefers-reduced-motion:reduce){.sface .sf-plant,.sface .sf-l,.sface .sf-r,.sface .sf-bud{transition:none}}
body:has(.v-present) .sdock,body:has(.v-present) .spill-row{display:none}
body:has(.v-present) .shell.dock-open{grid-template-columns:56px minmax(0,1fr)}
body:has(.v-present) .shell.dock-open.panel-open{grid-template-columns:56px 256px minmax(0,1fr)}
@media (max-width:1100px){
.shell.dock-open,.shell.dock-open.panel-open{grid-template-columns:56px minmax(0,1fr)}
.sdock{position:fixed;right:0;top:0;bottom:0;width:min(400px,100vw);height:auto;box-shadow:var(--shadow3);z-index:46}
}
@media (max-width:640px){
.shell.dock-open,.shell.dock-open.panel-open{grid-template-columns:minmax(0,1fr)}
.sdock{left:0;right:0;width:auto;top:auto;bottom:calc(64px + env(safe-area-inset-bottom));height:min(78dvh,calc(100dvh - 120px));border-left:0;border-top:1px solid var(--line);border-radius:var(--r-xl) var(--r-xl) 0 0;--dock-inset:0px}
.sdock-head .ib{width:44px;height:44px}
.spill-row{bottom:calc(64px + env(safe-area-inset-bottom))}
.spill{height:44px}
}
.spane{height:100vh;height:100dvh;display:flex;flex-direction:column;background:var(--panel)}
.spane .sdock{position:static;inset:auto;flex:1;width:auto;height:auto;min-height:0;border:0;border-radius:0;box-shadow:none}
.spane-out{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.75rem;padding:1.5rem;text-align:center;color:var(--ink)}
.spane-out h1{margin:0;font-size:var(--fs-l)}
.spane-out p{margin:0;color:var(--muted);font-size:var(--fs-s)}
`;
