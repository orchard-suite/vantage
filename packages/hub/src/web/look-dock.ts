/**
 * Sprout's dock, pill, and face (VAN-5042, VAN-5025). On a wide screen the
 * dock is a column of the frame beside the page, 400px or as wide as the
 * person dragged it; at 1100px and below it
 * lays over the page; on a phone it is a sheet over the page, above the tab
 * bar. The pill rides the foot of the page's content. The face, and the
 * light on a passage Sprout marks, are the suite's (`@orchard-suite/ui`), in
 * this hub's colors. Nothing of Sprout shows while a diagram presents.
 * In a pane inside an Office app, or in the panel beside another app's page
 * (VAN-5030), the dock is the whole pane, at any width.
 */
export const DOCK_CSS = `
:root{--oui-sprout-muted:var(--muted);--oui-sprout-leaf:var(--leaf);--oui-sprout-ok:var(--ok-ink);--oui-sprout-bad:var(--bad-ink);--oui-sprout-mark:var(--accent-soft);--oui-sprout-mark-ink:var(--ink)}
.shell.dock-open{grid-template-columns:var(--rail) minmax(0,1fr) auto}
.shell.dock-open.panel-open{grid-template-columns:var(--rail) 256px minmax(0,1fr) auto}
.sdock{position:relative;min-height:0;width:var(--dock-w,400px);display:flex;flex-direction:column;min-width:0;border-left:1px solid var(--line);background:var(--panel);z-index:36}
.sdock-grip{position:absolute;top:0;bottom:0;left:-4px;width:8px;z-index:2;cursor:col-resize;touch-action:none}
.sdock-grip::after{content:"";position:absolute;top:0;bottom:0;left:3px;width:2px;background:transparent;transition:background var(--d-1) var(--ease)}
.sdock-grip:hover::after,.sdock-grip:active::after{background:var(--accent)}
.sdock-head{display:flex;align-items:center;gap:6px;min-height:48px;padding:6px 8px 6px 12px;border-bottom:1px solid var(--line)}
.sdock-face{display:inline-grid;place-items:center;flex:none}
.sdock-title{display:inline-flex;flex-direction:column;align-items:flex-start;min-width:0;padding:4px 6px;margin-left:-2px;border:0;border-radius:var(--r-s);background:none;color:var(--muted);font:inherit;cursor:pointer}
.sdock-title b{color:var(--ink);font-weight:var(--w-medium);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sdock-name{display:flex;align-items:center;gap:4px;max-width:100%;min-width:0}
.sdock-name>svg{flex:none}
.sdock-mark{display:flex;flex-wrap:wrap;align-items:center;gap:0 5px;max-width:100%;margin-top:1px;font-size:var(--fs-s);line-height:17px;white-space:nowrap}
/* A builder's pulse, under its title and over the line that ends the header. */
:is(.sdock-head,[data-chat-header]):has(+.sdock-pulse){border-bottom:0}
.sdock-pulse{display:flex;flex-direction:column;gap:9px;flex:none;padding:3px 12px 10px;border-bottom:1px solid var(--line)}
[data-chat-view]>.sdock-pulse{padding:0 20px 10px}[data-chat-view]>.sdock-pulse>.pu{max-width:560px}
.sdock-head .btn.sm{padding-inline:9px}
.sdock-title:hover{background:var(--hover)}
.sdock-acts{margin-left:auto;display:flex;align-items:center;gap:2px;flex:none}
.sdock-acts .chief{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:4px;width:auto;min-width:28px;padding:0 6px;color:var(--leaf)}
.chief-n{min-width:16px;padding:0 4px;border-radius:var(--r-pill);background:var(--warn-fill);color:light-dark(var(--ink),var(--bg));font-size:var(--fs-s);font-weight:var(--w-strong);line-height:16px;text-align:center}
.chief-new{position:absolute;top:calc(50% - 10px);left:calc(50% + 4px);width:8px;height:8px;border:1.5px solid var(--panel);border-radius:var(--r-pill);background:var(--leaf)}
.to-chief>svg{flex:none;color:var(--leaf)}
.to-chief:is(.p,.primary)>svg{color:inherit}
.rb .chief-new{top:6px;left:auto;right:9px}
.tab-face{position:relative;display:inline-grid}
.tab-face .chief-new{top:-2px;left:auto;right:-4px}
.sdock-chat{position:relative;display:flex;flex-direction:column;flex:1;min-height:0}
.sdock .chat-lane{padding-inline:.75rem}
.rb[aria-current=page] .sface,.rb[aria-pressed=true] .sface{color:inherit}
.rb[aria-pressed=true] .ri{background:var(--press)}
body:has(.v-present) .sdock{display:none}
body:has(.v-present) .shell.dock-open{grid-template-columns:var(--rail) minmax(0,1fr)}
body:has(.v-present) .shell.dock-open.panel-open{grid-template-columns:var(--rail) 256px minmax(0,1fr)}
@media (max-width:1100px){
.shell.dock-open,.shell.dock-open.panel-open{grid-template-columns:var(--rail) minmax(0,1fr)}
.sdock{position:fixed;right:0;top:0;bottom:0;width:min(400px,100vw);height:auto;box-shadow:var(--shadow3);z-index:46}
.sdock-grip{display:none}
}
@media (max-width:640px){
.shell.dock-open,.shell.dock-open.panel-open{grid-template-columns:minmax(0,1fr)}
.sdock{left:0;right:0;width:auto;top:auto;bottom:calc(64px + env(safe-area-inset-bottom));height:min(78dvh,calc(100dvh - 120px));border-left:0;border-top:1px solid var(--line);border-radius:var(--r-xl) var(--r-xl) 0 0;--dock-inset:0px}
:root:not([data-window~=sm]) .sdock-head{gap:2px}
:root:not([data-window~=sm]) .sdock-head .ib{width:40px;height:44px}
:root:not([data-window~=sm]) .sdock-head .chief{width:auto;min-width:40px}
}
.spane{height:100vh;height:100dvh;display:flex;flex-direction:column;background:var(--panel)}
.spane .sdock{position:static;inset:auto;flex:1;width:auto;height:auto;min-height:0;border:0;border-radius:0;box-shadow:none}
.spane-out{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.75rem;padding:1.5rem;text-align:center;color:var(--ink)}
.spane-out h2{margin:0;font-size:var(--fs-l)}
.spane-out p{margin:0;color:var(--muted);font-size:var(--fs-s)}
`;
