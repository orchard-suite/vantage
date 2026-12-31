/**
 * The frame's look (frame.ts, VAN-5017): the rail, the Spaces panel, the
 * top bar, the phone's bottom bar, the palette, and create. Wide screens
 * keep the panel beside the page; at 1100px and below it lays over the
 * page; on a phone the rail gives way to the bottom bar and the panel opens
 * as a sheet above it. The page itself is a container named main, so a
 * page lays itself out by the room it has, not by the window.
 *
 * The window never scrolls. The shell is exactly the window's size and clips
 * what passes it; .main is the one box a page scrolls in, so the rail, the
 * panel, and the dock stay whole beside it at any depth of the page.
 */
export const FRAME_CSS = `
:root{--topbar:0px}
.shell{--rail:68px;display:grid;grid-template-columns:var(--rail) minmax(0,1fr);grid-template-rows:minmax(0,1fr);height:100vh;height:100dvh;overflow:clip;background:var(--bg)}
.shell.panel-open{grid-template-columns:var(--rail) 256px minmax(0,1fr)}
.main{position:relative;min-width:0;min-height:0;overflow:auto;scroll-padding-top:var(--topbar);background:var(--panel);container:main/inline-size;display:flex;flex-direction:column}
.main:focus{outline:0;box-shadow:none}
@media print{.shell{display:block;height:auto;overflow:visible}.main{overflow:visible}}
.rail{min-height:0;display:flex;flex-direction:column;align-items:center;gap:2px;padding:10px 0 12px;border-right:1px solid var(--line);background:var(--bg);z-index:35}
.rail>*{flex:none}
.rail .logo{width:32px;height:32px;border-radius:var(--r-m);display:grid;place-items:center;margin-bottom:10px}
.rb{display:flex;flex-direction:column;align-items:center;gap:1px;padding:0;border:0;background:none;color:var(--muted);text-decoration:none;cursor:pointer;font:inherit;list-style:none;user-select:none;touch-action:manipulation}
.rb::-webkit-details-marker{display:none}
.rb .ri{width:40px;height:36px;border-radius:var(--r-m);display:grid;place-items:center;transition:background-color var(--d-1) var(--ease)}
.rb:hover{color:var(--ink)}.rb:hover .ri{background:var(--hover)}
.rb[aria-current=page]{color:var(--ink)}.rb[aria-current=page] .ri{background:var(--press)}
.rb[aria-pressed=true]:not([aria-current]){color:var(--ink)}
.rb .lbl{font-size:var(--fs-xs);line-height:1.2;color:var(--faint);margin-bottom:6px}
.rb[aria-current=page] .lbl{color:var(--ink2)}
.rail .foot{margin-top:6px;display:flex;flex-direction:column;align-items:center;gap:6px}
.rail .foot .ri{height:40px}
.rail-scroll{width:100%;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;display:flex;flex-direction:column;align-items:center;gap:2px}
.rail-scroll::-webkit-scrollbar{display:none}
.rail-scroll[data-more]{-webkit-mask-image:linear-gradient(var(--ink) calc(100% - 24px),transparent);mask-image:linear-gradient(var(--ink) calc(100% - 24px),transparent)}
.rail>.rail-more{flex:0 1 auto;margin-top:4px;padding-top:8px;background:linear-gradient(var(--line),var(--line)) center top/32px 1px no-repeat}
.rail-mid{display:flex;flex-direction:column;align-items:center;gap:14px;padding:22px 0;margin:6px 0;width:100%;background:linear-gradient(var(--line),var(--line)) center top/32px 1px no-repeat,linear-gradient(var(--line),var(--line)) center bottom/32px 1px no-repeat}
.rail-mid .rb .ri{width:48px;height:42px;border-radius:var(--r-l);background:var(--hover);color:var(--ink2);box-shadow:inset 0 0 0 1px var(--line)}
.rail-mid .rb:hover .ri{background:var(--press)}
.rail-mid .rb .lbl{color:var(--ink2);font-weight:var(--w-medium);margin-bottom:0}
.rail-mid .rb{--lit:var(--accent)}.rail-mid .rb[data-rail=sprout]{--lit:var(--leaf)}
.rail-mid .rb:is([data-lit],[aria-current=page],[aria-pressed=true]) .ri{color:var(--lit);background:color-mix(in srgb,var(--lit) 14%,var(--bg));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--lit) 45%,transparent)}
.rail-mid .rb:is([data-lit],[aria-current=page],[aria-pressed=true]) .lbl{color:var(--ink)}
.rail>.rail-recent{flex:1 1 0;min-height:76px;display:flex;flex-direction:column;align-items:center;width:100%}
.rail>.rail-rest{flex:1 1 0}
.rail-caps{margin:10px 0 4px;font:var(--w-medium) 9.5px/1 var(--font);letter-spacing:.06em;text-transform:uppercase;color:var(--faint)}
.rail-recent .rail-scroll{flex:1 1 auto}
.rv{display:flex;flex-direction:column;align-items:center;gap:3px;width:60px;padding:4px 0;border-radius:var(--r-m);color:var(--muted);text-decoration:none;flex:none}
.rv:hover{background:var(--hover);color:var(--ink)}
.rv[aria-current=page]{color:var(--ink)}
.rv[aria-current=page] .rv-g{box-shadow:inset 0 0 0 1.5px var(--accent)}
.rv-g{position:relative;width:30px;height:26px;border-radius:var(--r-s);display:grid;place-items:center;background:var(--panel);box-shadow:inset 0 0 0 1px var(--line)}
.rv-dot{position:absolute;right:-3px;bottom:-3px;width:9px;height:9px;border-radius:var(--r-xs);background:var(--f-stroke,var(--muted));box-shadow:0 0 0 1.5px var(--bg)}
.rv-l{max-width:58px;font-size:9.5px;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rv-l.rv-key{font-family:var(--mono);font-size:10.5px}
.rv-tip{display:flex;flex-direction:column;gap:2px}
.rv-tip>span{opacity:.75;font-weight:400}
.me-menu{position:relative}
.me-pop{position:absolute;left:calc(100% + 8px);bottom:0;z-index:60;width:260px}
.me-sub{margin-right:-6px;padding-right:6px}
.me-sub>[role=menuitem] .k{margin-left:auto}
.me-fly{display:none;position:absolute;left:100%;bottom:0;width:250px;max-height:calc(100dvh - 24px);overflow-y:auto;z-index:61}
.me-sub:hover>.me-fly,.me-sub:focus-within>.me-fly{display:block}
.me-fly .caps{font-size:var(--fs-xs);color:var(--muted)}
.me-who{display:flex;flex-direction:column;padding:6px 10px 8px}
.me-who b{font-weight:var(--w-medium)}.me-who span{font-size:var(--fs-s);color:var(--muted);overflow-wrap:anywhere}
.spaces{display:none;min-height:0;overflow-y:auto;overscroll-behavior:contain;border-right:1px solid var(--line);background:var(--bg);padding:10px 8px 16px;flex-direction:column;gap:1px;z-index:30}
.shell.panel-open .spaces{display:flex}
.shell.panel-over .spaces{display:flex;position:fixed;left:var(--rail);top:0;bottom:0;width:272px;height:auto;box-shadow:var(--shadow3);z-index:45}
.spaces>*{flex:none}
.spx-head{display:flex;align-items:center;gap:6px;padding:2px 4px 8px 8px}
.spx-head b{font-weight:var(--w-strong);font-size:var(--fs-l)}
.spx-close{margin-left:auto}
.spx-filter{display:flex;align-items:center;gap:6px;height:30px;margin:0 2px 6px;padding:0 8px;border:1px solid var(--line);border-radius:var(--r-s);background:var(--panel);color:var(--muted)}
.spx-filter input{border:0;outline:0;background:transparent;color:var(--ink);font:inherit;font-size:var(--fs-s);min-width:0;flex:1}
.spx-sec{font-size:var(--fs-xs);font-weight:var(--w-medium);color:var(--muted);padding:12px 8px 4px}
.spx-sec.rule{border-top:1px solid var(--line);margin-top:8px}
.spx-beyond>summary{display:flex;align-items:center;gap:6px;cursor:pointer;list-style:none}
.spx-beyond>summary::-webkit-details-marker{display:none}
.spx-beyond>summary .t{flex:1}
.spx-beyond>summary .ct{font-variant-numeric:tabular-nums}
.spx-list{display:flex;flex-direction:column;gap:1px}
.spaces .nv{display:flex;align-items:flex-start;gap:7px;min-height:28px;width:100%;padding:5px 8px;border:0;border-radius:var(--r-s);background:none;color:var(--ink2);font:400 var(--fs-m)/1.35 var(--font);text-align:left;text-decoration:none;cursor:pointer;list-style:none}
.spaces .nv::-webkit-details-marker{display:none}
.spaces .nv:hover{background:var(--hover);color:var(--ink)}
.spaces .nv[aria-current=page]{background:var(--press);color:var(--ink);font-weight:var(--w-medium)}
.spaces .nv>svg,.spaces .nv>.seal,.spaces .nv>.spacetile,.spaces .nv>.ring{flex:none;margin-top:1px;color:var(--muted)}
.spaces .nv .t{flex:1;min-width:0;overflow-wrap:anywhere}
.spaces .nv .key{font-size:var(--fs-xs);margin-right:5px}
.spaces .nv .ct{color:var(--muted);font-size:var(--fs-xs);font-variant-numeric:tabular-nums;margin-top:1px;white-space:nowrap}
.spaces .nv.add{color:var(--muted)}
.spaces .tw{flex:none;color:var(--muted);margin-top:2px;transition:transform var(--d-1) var(--ease)}
.spaces details[open]>summary .tw{transform:rotate(90deg)}
.spaces details:not([open])>:not(summary){display:none}
.spaces .tree{margin-left:11px;padding-left:3px;border-left:1px solid var(--line);display:flex;flex-direction:column;gap:1px}
.side-row{position:relative}
.side-row>.nv{padding-right:30px}
.sp-act{position:absolute;right:4px;top:3px;width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;padding:0;border:0;border-radius:var(--r-s);background:none;color:var(--faint)}
.sp-star{opacity:0;cursor:pointer}
.side-row:hover>.sp-star,.sp-star:focus-visible,.sp-star[aria-pressed=true]{opacity:1}
.sp-star:hover{background:var(--hover);color:var(--ink)}
.sp-star[aria-pressed=true]{color:var(--ink2)}.sp-star[aria-pressed=true] svg{fill:currentColor}
.side-row.dragging{opacity:.5}
.side-row[data-drop=over]>.nv{background:var(--accent-soft);box-shadow:inset 0 0 0 1px var(--accent)}
.side-row.two>.nv{padding-right:52px}
.sp-hide{opacity:0;cursor:pointer}.side-row.two>.sp-hide{right:26px}
.side-row:hover>.sp-hide,.sp-hide:focus-visible{opacity:1}.sp-hide:hover{background:var(--hover);color:var(--ink)}
.spaces .sp-row .t{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spaces .sp-head .t{color:var(--ink);font-weight:var(--w-medium)}
.spaces .sp-you>.avatar{flex:none}
.spx-groups{gap:8px}
.spx-grp{display:flex;flex-direction:column;gap:1px}
.spx-scope{display:flex;align-items:center;gap:7px;min-height:28px;padding:5px 8px;color:var(--muted);font-size:var(--fs-m);font-weight:var(--w-medium)}
.spx-scope>svg{flex:none}.spx-scope .t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.grp-rows{margin-left:12px;display:flex;flex-direction:column;gap:1px}
@media (hover:none){.sp-hide{display:none}.spx-hidden .sp-hide{display:inline-flex;opacity:1}}
.side-hint{margin:0;padding:2px 8px 4px;color:var(--muted);font-size:var(--fs-xs)}
.sp-row .src-mark{flex:none;color:var(--muted);display:inline-flex;margin-top:1px}
.spx-foot{margin-top:auto;padding-top:12px;display:flex;flex-direction:column;gap:1px}
.spx-foot .nv>svg:last-child{margin-left:auto;transform:rotate(-90deg);transition:transform var(--d-1) var(--ease)}
.spx-foot details[open]>.nv>svg:last-child{transform:none}
.new-ws form{display:flex;flex-direction:column;align-items:flex-start;gap:8px;padding:8px 8px 4px}
.new-ws .f-hint{margin:0}
.top-pin{position:sticky;top:0;z-index:37;background:var(--panel)}
.topbar{display:flex;align-items:center;gap:8px;min-height:48px;padding:7px 16px;border-bottom:1px solid var(--line);background:var(--panel);flex-wrap:wrap}
.topbar .crumb{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;color:var(--muted);font-size:var(--fs-m)}
.topbar .crumb a{color:var(--muted);text-decoration:none}.topbar .crumb a:hover{color:var(--ink)}
.topbar .crumb b{color:var(--ink);font-weight:var(--w-medium)}
.topbar .crumb>svg{flex:none;color:var(--faint)}
.topbar .crumb .key,.crumb-ph .key{font-size:var(--fs-s)}
.topbar .crumb b .key,.crumb-ph b .key{color:var(--ink)}
.crumb-ph{display:none}
.topbar .sp{flex:1}
.topbar .acts{display:flex;gap:2px;align-items:center}
.ib{width:28px;height:28px;border-radius:var(--r-s);display:inline-grid;place-items:center;padding:0;border:0;background:none;color:var(--muted);flex:none;cursor:pointer;text-decoration:none}
.ib:hover{background:var(--hover);color:var(--ink)}
.kbtn{height:30px;padding:0 6px 0 9px;border-radius:var(--r-s);border:1px solid var(--line);background:var(--sunken);color:var(--muted);display:inline-flex;align-items:center;gap:8px;font:400 var(--fs-s) var(--font);min-width:220px;cursor:pointer}
.kbtn .sp{text-align:left}
.kbtn:hover{border-color:var(--line2);color:var(--ink2)}
.newbtn{height:30px;padding:0 8px 0 9px;border-radius:var(--r-s);font-size:var(--fs-s);gap:6px}
.kbtn kbd,.newbtn kbd{border-bottom-width:1px;padding:2px 5px}
.tabbar{display:none}
.pal,.create{padding:0;border:0;background:transparent;color:var(--ink);width:min(640px,calc(100vw - 32px));max-width:none;max-height:calc(100dvh - 24vh);margin:12vh auto auto;overflow:visible}
.create{width:min(720px,calc(100vw - 32px))}
.pal::backdrop,.create::backdrop{background:var(--scrim)}
.pal{display:none;flex-direction:column;background:var(--raise);border-radius:var(--r-xl);box-shadow:var(--shadow3);overflow:hidden}
.pal[open]{display:flex}
.pal .pin{display:flex;gap:10px;align-items:center;padding:12px 16px;border-bottom:1px solid var(--line);color:var(--muted)}
.pal .pin input{flex:1;min-width:0;border:0;outline:0;background:none;color:var(--ink);font:400 var(--fs-xl) var(--font)}
.pal .pin input::-webkit-search-cancel-button{display:none}
.pal .pin input:focus-visible,.create .tt:focus-visible,.create .desc:focus-visible{box-shadow:none}
.pal .res{padding:6px;overflow-y:auto;min-height:0;flex:1}
.pal .keep{padding:6px;border-top:1px solid var(--line)}
.pal .gh{font-size:var(--fs-xs);color:var(--muted);font-weight:var(--w-medium);padding:8px 10px 4px}
.pal .it{display:grid;grid-template-columns:20px minmax(0,1fr) auto;gap:10px;align-items:center;padding:7px 10px;border-radius:var(--r-s);cursor:pointer}
.pal .it.on{background:var(--hover);box-shadow:inset 2px 0 0 var(--accent)}
.pal .it .t{line-height:1.35;overflow-wrap:anywhere}
.pal .it .t small{display:block;color:var(--muted);font-size:var(--fs-s)}
.pal .it .r{color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.pal .it>.mk{display:grid;place-items:center;color:var(--muted)}
.pal .it>.mk.ask{color:var(--leaf)}
.pal .it>kbd.r{justify-self:end}
.pal p.none{margin:0;padding:12px 10px;color:var(--muted)}
.pal mark{background:var(--accent-soft);color:var(--accent-ink);border-radius:var(--r-2xs);padding:0 1px}
.pal .foot{border-top:1px solid var(--line);padding:8px 14px;display:flex;gap:14px;color:var(--muted);font-size:var(--fs-xs);flex-wrap:wrap}
.create .sheet{display:flex;flex-direction:column;background:var(--raise);border-radius:var(--r-xl);box-shadow:var(--shadow3);max-height:calc(100dvh - 24vh)}
.create .sh{display:flex;align-items:center;gap:8px;padding:12px 16px 0;flex-wrap:wrap}
.create .sp{flex:1}
.create .sh .crumb-sep{color:var(--faint);display:inline-flex}
.create .selbtn .lbl{display:inline-flex;align-items:center;gap:6px}
.create .tt,.create .desc{display:block;width:100%;resize:none;border:0;outline:0;background:transparent;color:var(--ink);field-sizing:content}
.create .tt{font:600 20px/1.3 var(--font);letter-spacing:var(--tight);padding:14px 16px 4px;min-height:44px}
.create .desc{font:400 var(--fs-m)/1.5 var(--font);color:var(--ink2);padding:2px 16px 10px;min-height:40px;overflow-y:auto}
.create .tt::placeholder,.create .desc::placeholder{color:var(--faint)}
.create .chips{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:0 16px 12px}
.create .chips:empty{display:none}
.create .who{border-top:1px solid var(--line);padding:12px 16px;display:flex;flex-direction:column;gap:8px}
.create .who .f-hint{margin:0}
.create .who-h{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.create .who-h b{font-weight:var(--w-medium);color:var(--ink2);margin-right:auto}
.whoseg{display:flex;gap:6px;flex-wrap:wrap}
.whoseg button{height:30px;padding:0 12px;border-radius:var(--r-s);border:1px solid var(--line2);background:var(--panel);display:inline-flex;gap:7px;align-items:center;font:var(--w-medium) var(--fs-s) var(--font);color:var(--muted);cursor:pointer}
.whoseg button[aria-pressed=true]{border-color:var(--accent);color:var(--ink);box-shadow:var(--halo)}
.create form:not([data-form=item]) .for-item,.create form:not([data-form=record]) .for-record,.create form:not([data-form=diagram]) .for-diagram,.create form:not([data-form=project]) .for-project,.create form[data-form=project] .desc{display:none}
.create [role=alert]{margin:0 16px 8px}
.create .sf{border-top:1px solid var(--line);padding:10px 16px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.create .sf kbd{margin-left:4px;background:transparent;color:inherit;border-color:var(--on-accent-line)}
@media (max-width:1100px){
.shell.panel-open{grid-template-columns:var(--rail) minmax(0,1fr)}
.shell.panel-open:not(.panel-over) .spaces{display:none}
}
@container main (max-width:900px){
.topbar .crumb{display:none}
.crumb-ph{display:flex;align-items:center;gap:4px;flex:1;min-width:0;font-size:var(--fs-m);color:var(--muted)}
.crumb-ph a{display:inline-grid;place-items:center;flex:none;width:28px;height:28px;border-radius:var(--r-s);color:var(--muted);text-decoration:none}
.crumb-ph a:hover{background:var(--hover);color:var(--ink)}
.crumb-ph b{color:var(--ink);font-weight:var(--w-medium);flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kbtn{min-width:0;width:30px;padding:0;justify-content:center}.kbtn .sp,.kbtn kbd{display:none}
.tb-name{display:flex;min-width:0;align-items:center}
.crumb-ph.whole b{white-space:normal;overflow-wrap:anywhere}
.crumb-ph .ptile{width:22px;height:22px;margin:0 4px 0 0}
.crumb-ph .ptile svg{width:13px;height:13px}
}
.tb-lead:empty,.tb-tail:empty.tb-tail,.tb-acts:empty,.ph-only{display:none}
@media (max-width:640px){
:root{--fs-xs:12px}
/* A page's own part of the bar: its picker lies over its name, and its main act is an icon. */
.crumb-ph{position:relative}
.tb-tail{display:inline-flex;align-items:center}
.tb-pick{display:inline-flex;align-items:center;gap:4px;margin-left:2px;color:var(--ink)}
.tb-pick .tally{font-family:var(--mono);font-size:var(--fs-xs)}
.tb-pick :is(select,button){position:absolute;inset:0;width:100%;height:100%;max-width:none;opacity:0;font-size:16px}
.crumb-ph>a{z-index:1}.crumb-ph>a~.tb-tail :is(select,button){left:44px;width:calc(100% - 44px)}
.crumb-ph:has(.tb-pick) .tb-lead{display:none}
.crumb-ph:has(.tb-pick :focus-visible){outline:2px solid var(--focus,var(--accent));outline-offset:-4px;border-radius:var(--r-m)}
.ph-only{display:inline}
.tb-acts{display:flex;flex:none}
.tb-acts :is(.btn,.selbtn){width:44px;min-width:44px;height:44px;min-height:44px;padding:0;border:0;background:none;box-shadow:none;color:var(--ink);font-size:0;gap:0;justify-content:center}
.tb-acts .btn svg{width:18px;height:18px}
.topbar:has(.tb-find) .kbtn{display:none}

.shell,.shell.panel-open{grid-template-columns:minmax(0,1fr)}
.rail{display:none}
.main{padding-bottom:calc(72px + env(safe-area-inset-bottom));--dock-inset:0px}
.main:has(>.wrap>.fills){padding-bottom:calc(61px + env(safe-area-inset-bottom))}
.shell.panel-over .spaces{left:0;right:0;width:auto;bottom:calc(64px + env(safe-area-inset-bottom));padding:12px 12px 20px}

.spaces .nv{min-height:44px;padding:11px 10px}
.spx-filter{height:44px}
.sp-act{top:0;right:0;width:44px;height:44px}.side-row.two>.sp-hide{right:44px}.side-row>.nv{padding-right:48px}.side-row.two>.nv{padding-right:92px}.spx-filter input{align-self:stretch}.spx-scope{min-height:44px}
.topbar{flex-wrap:nowrap;padding:4px 8px 4px 12px;min-height:52px}
.topbar .crumb{display:none}
.crumb-ph a{width:44px;height:44px}
.topbar .sp{display:none}
.newbtn{display:none}
.kbtn{width:44px;height:44px;border:0;background:none}
.ib{width:44px;height:44px}
kbd{display:none!important}
.tabbar{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(44px,1fr);align-items:center;position:fixed;left:0;right:0;bottom:0;z-index:50;background:var(--panel);border-top:1px solid var(--line);padding:6px 0 calc(6px + env(safe-area-inset-bottom))}
.tabbar>a,.tabbar>button,.tb-more>button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-height:48px;padding:4px 0;border:0;background:none;color:var(--muted);font:var(--w-medium) var(--fs-s)/1 var(--font);text-decoration:none;cursor:pointer;-webkit-tap-highlight-color:transparent;user-select:none;touch-action:manipulation}
.tabbar>[aria-current=page],.tb-more>button[aria-current=page],.tabbar>[aria-pressed=true]{color:var(--ink)}
.tb-more{position:relative;display:flex}
.tb-more>button{position:relative;width:100%}
.tb-more>button .rb-badge{top:0;right:auto;left:calc(50% + 4px)}
.tb-sheet{position:absolute;right:4px;bottom:calc(100% + 10px);min-width:220px}
.tb-sheet [role=menuitem]{min-height:44px;height:auto}
.tb-sheet [role=menuitem] .rb-badge{position:static;margin-left:auto;box-shadow:none}
.tb-sheet [aria-current=page]{background:var(--press)}
.pal,.create{width:100vw;max-width:100vw;height:100dvh;max-height:100dvh;margin:0;border-radius:0}
.pal{border-radius:0}.create .sheet{border-radius:0;height:100dvh;max-height:none;overflow-y:auto}
.pal .pin input{min-height:44px}
.pal .it{min-height:44px}
.create .typeseg{order:3;width:100%}
.create .typeseg button{flex:1 0 auto;justify-content:center;padding:0 6px}.create .typeseg button>*{display:none}
.create .whoseg button,.create .sf .btn{min-height:44px}
.create .sf .sp{display:none}.create .sf .btn{flex:1;justify-content:center}
}
`;
