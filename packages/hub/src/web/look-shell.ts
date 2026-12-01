/**
 * The frame on a phone (frame.ts): a tab bar with search on its own round
 * button, in a strip of its own at the foot of the screen. The page scrolls
 * in the space above that strip, so the bar never covers what the reader
 * reads. The sidebar opens from its Spaces tab as a drawer.
 */
export const SHELL_PHONE_CSS = `
.tabbar{display:none}
.bar:has(.crumbs>[aria-current]:only-child):not(:has(.tools>a)){display:none}
@media (max-width:760px){
.menu-btn,.bar-jump{display:none!important}
.tabbar{display:flex;gap:10px;position:fixed;z-index:25;left:12px;right:12px;bottom:max(12px,env(safe-area-inset-bottom))}
.tabbar nav{flex:1;display:flex;align-items:center;justify-content:space-around;height:56px;padding:0 6px;border-radius:var(--r-pill);background:var(--raise);-webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4);box-shadow:var(--shadow2)}
.tabbar nav>a,.tabbar nav>button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:60px;height:48px;padding:0 6px;border:0;border-radius:var(--r-l);background:none;color:var(--muted);font:var(--w-medium) var(--fs-s)/1 var(--font);text-decoration:none;cursor:pointer;-webkit-tap-highlight-color:transparent}
.tabbar nav>a[aria-current],.tabbar nav>button.on{background:color-mix(in srgb,var(--accent) 22%,var(--raise));color:var(--accent-ink)}
.tab-find{flex:none;display:grid;place-items:center;width:56px;height:56px;padding:0;border:0;border-radius:50%;background:var(--raise);-webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4);box-shadow:var(--shadow2);color:var(--ink);cursor:pointer}
body:has(.tabbar){overflow:hidden}
.app{height:100dvh}
.app-main{height:calc(100dvh - 80px - env(safe-area-inset-bottom));min-height:0;overflow-y:auto;overscroll-behavior:contain;padding-bottom:16px}
.tabbar::before{content:"";position:fixed;z-index:-1;left:0;right:0;bottom:0;height:calc(80px + env(safe-area-inset-bottom));background:var(--panel);border-top:1px solid var(--line);pointer-events:none}
.bar .crumbs>*{display:none}.bar .crumbs>:nth-last-child(-n+3){display:inline-flex}.bar .crumbs>:nth-last-child(3):is(.sep,svg){display:none}
.nav-open~.tabbar{visibility:hidden}
.bar:has(.crumbs>[aria-current]:only-child){display:none}
.bar .tools>a.btn:not(.primary){display:none}
}
`;
