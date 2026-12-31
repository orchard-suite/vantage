/**
 * The grammar's look (grammar.ts): the key chip, the mark tile and page
 * header with its hairline (VAN-5045), the faces, the menu button, the segmented control, the hover
 * card, the peek, and the Display popover. Families tint a face through the
 * kit's `.fam-*` slots, so a name keeps its color everywhere.
 */
export const GRAMMAR_CSS = `
.key,a.key{font-family:var(--mono);font-size:var(--fs-s);font-weight:400;color:var(--muted);white-space:nowrap;text-decoration:none}
a.key{cursor:pointer}
a.key:hover{text-decoration:underline;text-underline-offset:2px;color:var(--ink2)}
.v-key,.ref{white-space:nowrap}
.phead{display:grid;grid-template-columns:28px minmax(min(260px,45%),1fr) auto;gap:4px 12px;align-items:start;padding-bottom:12px;border-bottom:1px solid var(--line)}
/* The title keeps room to be read, however many controls stand beside it; they wrap. The line above the title takes a row of its own, so the tile and the controls sit on the title's row however tall that line is. */
.phead.above>.pmain{display:contents}
.phead.above>.pmain>*{grid-column:2;min-width:0}
.phead.above>:is(.ptile,.pacts){grid-row:2}
.phead.lead{grid-template-columns:auto minmax(0,1fr) auto;align-items:center}
.phead.bare{grid-template-columns:minmax(0,1fr) auto}
.plead{display:flex;min-width:0}
.pmain{display:flex;flex-direction:column;gap:4px;min-width:0}
.pabove{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;min-height:22px;color:var(--muted);font-size:var(--fs-s)}
.ptitle{display:flex;align-items:center;gap:6px;min-width:0}
.pmode{margin-left:auto;flex:none;display:flex;gap:8px}
.phead h1{margin:0;min-width:0;font:400 var(--fs-3xl)/1.1 var(--display);letter-spacing:-.01em;overflow-wrap:anywhere}
.ptitle>form{flex:1 1 auto;display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.ptitle>form .field{flex:1 1 240px;min-width:0;max-width:none;font:400 var(--fs-2xl)/1.2 var(--display)}
.ptile{width:28px;height:28px;border-radius:var(--r-m);display:grid;place-items:center;background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line);color:var(--muted);margin-top:2px}
.ptile .ring{width:16px;height:16px}
.ptile.ptile-space{background:var(--f-fill);color:var(--f-text);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--f-stroke) 35%,transparent);font:600 14px/1 var(--font)}
.ptile.face{background:none;box-shadow:none}
.psub{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;color:var(--muted);font-size:var(--fs-s)}
.psub>span{display:inline-flex;align-items:center;gap:6px}
.pwait{margin:6px 0 0;color:var(--muted);font-size:var(--fs-s);line-height:1.45;text-wrap:pretty}
.pwait>svg{display:inline-block;margin-right:6px;vertical-align:-2px;color:var(--accent-ink)}
.pwait.ask{color:var(--ink)}
.pwait-act{margin-left:8px;white-space:nowrap;color:var(--accent-ink);font-weight:var(--w-medium);text-decoration:underline 1px;text-underline-offset:3px}
.pacts{grid-column:3;grid-row:1;display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end}
.help-at{flex:none}
.help-b{color:var(--faint)}
.help-b:hover,.help-b[aria-expanded=true]{color:var(--ink2)}
.help-at>.help-pop{left:0;right:auto;width:360px;padding:12px 14px;color:var(--ink2);line-height:1.5;text-wrap:pretty}
.help-pop p{margin:0}.help-pop p+p{margin-top:8px}
/* Facts too long to stand beside the controls take the whole width under both. */
.phead.long>.pmain{display:contents}
.phead.long>.pmain>.ptitle{grid-column:2;grid-row:1}
.phead.long>.pmain>.psub{grid-column:2/-1;grid-row:2}
.phead.long>.pacts{flex-wrap:nowrap}
/* A page's views on its title line: they keep one line, and the title keeps its own. */
.phead:has(>.pacts>.vtabs-at)>.pacts{flex-wrap:nowrap}
.phead:has(>.pacts>.vtabs-at) h1{white-space:nowrap}
.pacts>.vtabs-at{margin:0;min-width:0}
/* One line of a page's controls that is not on its title line. On a phone it scrolls sideways, and its find is an icon until it is used. */
.pline{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.pline .pop p{margin:0;line-height:1.5}
.pacts>.vtabs-at .vtabs{flex-wrap:nowrap;gap:0;margin:0;padding:0;border:0}
.pacts>.vtabs-at .vtab{padding-inline:7px;white-space:nowrap}
/* A line of controls that scrolls sideways fades at its right edge while more of it is off screen. The fade takes no room: it lies over the line's end and shows only while the line can still scroll, which the scroll itself tells it. A mask would hide the menus the line opens, so the fade is a part of its own. A line turns it on by giving it content. */
.ctl::after,.pacts::after{position:sticky;right:0;flex:none;align-self:stretch;width:24px;margin-left:-32px;background:linear-gradient(to right,transparent,var(--panel));pointer-events:none;opacity:0}
@keyframes more-off-screen{from,99%{opacity:1}to{opacity:0}}
@supports (animation-timeline:scroll()){.ctl::after,.pacts::after{animation:more-off-screen linear both;animation-timeline:scroll(inline nearest)}}
/* On a phone the facts are one line that opens whole on a press. The line above the title and the controls keep to one line each, which scroll sideways; a menu opened from the controls rises from the foot (VAN-5067). */
@media (max-width:640px){:is(.pabove,.pacts,.pline){flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;white-space:nowrap}:is(.pabove,.pacts,.pline)>*{flex:none;margin-inline:0}.pacts::after{content:""}:is(.pacts,.pline) .vt-seg{flex-wrap:nowrap;width:auto}:is(.pacts,.pline) .vt-seg>:is(button,a){flex:none}.pline .sp{display:none}.phead{grid-template-columns:28px minmax(0,1fr);gap:4px 12px;padding:0;border:0}.pacts{grid-column:1/-1;grid-row:auto;justify-content:flex-start}.phead.above>.pacts{grid-row:auto}.ptitle{position:relative}.ptitle>.help-at{position:static}.help-at>.help-pop{left:-40px;top:calc(100% + 6px);width:calc(100vw - 32px)}
.psub{font-size:var(--fs-m)}.psub:not(.whole){display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.psub:not(.whole)>span{display:inline}.psub>span+span::before{content:"·";margin:0 5px}
.phead.long>.pmain{display:block}
.phead.said{display:flex;flex-direction:column;align-items:stretch;gap:10px}
.phead.said :is(h1,.pabove){position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.phead.said :is(.ptitle>.help-at,.pmain:not(:has(.psub,.ov-line,.pwait,.pmode,.ptitle>form))){display:none}
.phead.said>.pacts{min-height:44px;justify-content:flex-start}
.phead.said>.pacts:empty{display:none}
.pline .find-ic:not(:focus-within,:has(input:not(:placeholder-shown))){width:44px;min-width:44px;height:44px;padding:0;flex:none;justify-content:center;position:relative}
.pline .find-ic:not(:focus-within,:has(input:not(:placeholder-shown))) input{position:absolute;inset:0;width:100%;height:100%;opacity:0}
.phead.said:not(:has(.psub,.ov-line,.pwait,.pmode,.pacts:not(:empty),.plead)){display:none}}
/* A line's views and filter bar keep the line's own height and rule nothing off; the filter a button opens is as wide as what it holds. */
.pline>.wv-at{flex:0 1 auto;border-bottom:0}
.pline>.wv-at .wv a{padding-block:7px 8px;margin-bottom:0}
.pline>:is(.work-bar,.wf){flex:1 1 320px;min-width:0;margin:0;padding:0;border:0}
.pline>.bv-bar{margin:0;padding:0;border:0}
.fpop{display:inline-flex}
.fpop .pop{width:min(520px,calc(100cqw - 48px));padding:12px;left:0;right:auto}
.fpop-in{display:grid;gap:10px;min-width:0}
.fpop-in .wk-facets{flex-wrap:wrap;overflow:visible;mask-image:none}
@media (max-width:640px){:is(.pline,.pacts)>.wv-at{flex:none}:is(.pline,.pacts)>.wv-at .wv-ph{padding:0}:is(.pline,.pacts)>.wv-at :is(.select,.selbtn){width:auto}.pline :is(.selbtn,.btn){min-height:44px}.pline .fpop .pop{width:auto}.fpop.bare .pop-at>button{width:44px;padding:0;justify-content:center;font-size:0;gap:0}.fpop-in .wk-facets>.select:has(b){order:0}}
/* A page's controls (ControlLine): their own rows on a wide screen, one line that scrolls sideways on a phone (VAN-5067). */
.ctl{display:contents}
@container main (max-width:640px){
.ctl{position:relative;display:flex;flex-wrap:nowrap;align-items:center;gap:8px;overflow-x:auto;scrollbar-width:none;min-width:0}
.ctl>*,.ctl .work-bar>*,.ctl .wk-tools>*,.ctl .wv-at>*{flex:none}
.ctl::after{content:""}
.ctl :is(.wv-at,.work-bar,.wk-tools){display:flex;flex:none;flex-wrap:nowrap;gap:8px;margin:0;padding:0;border:0}
.ctl .wv-ph{padding:0}
.ctl .wv-ph :is(.select,.selbtn){width:auto}
.ctl>.work-bar{flex:1 0 auto}
.ctl .wf{flex:1 0 auto;min-width:min(240px,62vw)}
.ctl .wq{flex-wrap:nowrap}
.ctl .wq-t{white-space:nowrap}
.ctl .wq-in{flex:1 0 96px}
.ctl .wk-facets{overflow:visible;mask-image:none}
.ctl :is(.menu,.pop){position:fixed;left:8px;right:8px;top:auto;bottom:calc(72px + env(safe-area-inset-bottom));width:auto;max-height:60vh;transform:none}
}
.metas{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px}
.avatar.face{width:20px;height:20px;font-size:11px;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--f-stroke,var(--line2)) 35%,transparent);letter-spacing:-.03em}
.avatar.face.sm{width:16px;height:16px;font-size:8px;letter-spacing:-.04em}
.avatar.face.lg{width:28px;height:28px}
.avatar.face.row{width:24px;height:24px}
.ag-mark{position:relative;width:20px;height:20px;display:inline-grid;place-items:center;flex:none}
.ag-mark.sm{width:16px;height:16px}.ag-mark.row{width:24px;height:24px}.ag-mark.lg{width:28px;height:28px}
.ag-mark>.avatar.face{width:100%;height:100%}
.ag-bee{display:block;width:100%;height:100%}
.ag-badge,.ag-alone{display:grid;place-items:center;border-radius:var(--r-pill);background:var(--sunken);color:var(--ink)}
.ag-badge{position:absolute;right:-24%;bottom:-16%;width:60%;height:60%;box-shadow:0 0 0 2px var(--panel)}
.ag-alone{width:100%;height:100%;color:var(--ink2)}
.ag-badge>*{width:76%;height:76%}.ag-alone>*{width:62%;height:62%}
.ai-logo{display:block;background:currentColor;mask:var(--ai) center/contain no-repeat}
.ai-openai{--ai:url(/assets/brand/ai-openai.svg)}.ai-grok{--ai:url(/assets/brand/ai-grok.svg)}.ai-cursor{--ai:url(/assets/brand/ai-cursor.svg)}.ai-copilot{--ai:url(/assets/brand/ai-copilot.svg)}
.ai-claude{background:url(/assets/brand/ai-claude.svg) center/contain no-repeat;mask:none}.ai-gemini{background:url(/assets/brand/ai-gemini.svg) center/contain no-repeat;mask:none}
.ag-tile{position:relative;width:20px;height:20px;border-radius:var(--r-s);display:inline-grid;place-items:center;flex:none;background:var(--sunken);color:var(--ink2);box-shadow:inset 0 0 0 1px var(--line)}
.ag-tile.lg{width:28px;height:28px;border-radius:var(--r-m)}.ag-tile.bee{background:none;box-shadow:none}
.ag-tile>:not(.ag-bee){width:62%;height:62%}
:is(.ag-mark,.ag-tile).live::after{content:"";position:absolute;right:-3px;top:-2px;width:7px;height:7px;border-radius:var(--r-pill);background:var(--path-emerald);box-shadow:0 0 0 2px var(--panel)}
.ag-line{display:inline-flex;align-items:flex-start;gap:12px;min-width:0;text-align:left}
.ag-who{display:flex;flex-direction:column;min-width:0;line-height:24px}
.ag-place{display:inline-flex;align-items:flex-start;gap:6px;color:var(--muted);font-size:var(--fs-s);line-height:20px;font-weight:400}
.ag-place>svg{flex:none;margin-top:3px}
.ag-note{color:var(--muted);font-size:var(--fs-s);line-height:20px}
.sysface{width:20px;height:20px;border-radius:var(--r-s);display:inline-grid;place-items:center;flex:none;font:600 11px/1 var(--mono);letter-spacing:-.04em;color:var(--ink2);border:1.5px solid var(--faint);background:transparent}
.sysface.sm{width:18px;height:18px;border-radius:var(--r-xs)}
.sysface.lg{width:28px;height:28px;border-radius:var(--r-m)}
.face-none{width:20px;height:20px;border-radius:var(--r-pill);border:1.5px dashed var(--line2);display:inline-block;flex:none}
.face-none.sm{width:16px;height:16px}.face-none.row{width:24px;height:24px}.face-none.lg{width:28px;height:28px}
.nobody{color:var(--muted)}
.who-line{display:inline-flex;align-items:center;gap:6px}
/* A face of the size an agent's mark has leaves room for its badge, so every name beside one starts at one place. */
.who-line:has(>:is(.avatar,.face-none,.ag-mark).row){gap:12px}
.spacetile{width:20px;height:20px;border-radius:var(--r-xs);display:inline-grid;place-items:center;flex:none;font:600 11px/1 var(--font);background:var(--f-fill,var(--hover));color:var(--f-text,var(--muted));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--f-stroke,var(--line2)) 35%,transparent)}
.spacetile.sm{width:18px;height:18px}.spacetile.none{background:var(--press);color:var(--muted);box-shadow:none}.spacetile.chief{background:var(--leaf);color:var(--panel);box-shadow:none}
/* The emoji of a chat's kind: a pale one keeps an edge on a light page. */
.kindmark{filter:drop-shadow(0 0 .5px light-dark(color-mix(in srgb,var(--ink) 69%,transparent),transparent))}
.select{position:relative;display:inline-flex;min-width:0;max-width:100%}
.selbtn{min-width:0;max-width:100%;height:28px;padding:0 8px 0 10px;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--panel);display:inline-flex;align-items:center;gap:6px;font:var(--w-medium) var(--fs-s) var(--font);color:var(--ink);white-space:nowrap;cursor:pointer}
.selbtn:hover{background:var(--hover)}
.selbtn>svg{color:var(--muted)}
/* A closed select shows its pick in the room it has; the open menu holds every name whole. */
.selbtn>.lbl{min-width:0;overflow:hidden;text-overflow:ellipsis}
.select .menu{position:absolute;right:0;top:calc(100% + 4px);min-width:180px;max-height:min(360px,60vh);overflow-y:auto;display:none;flex-direction:column;z-index:60;padding:4px}
.select.left .menu{right:auto;left:0}
.select .menu.open{display:flex}
.select .menu [role^=menuitem]{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;height:auto;padding:6px 10px;border:0;border-radius:var(--r-s);background:none;font:400 var(--fs-s) var(--font);text-align:left;color:var(--ink2);white-space:nowrap;text-decoration:none;cursor:pointer}
.select .menu [role^=menuitem]:hover,.select .menu [role^=menuitem]:focus-visible{background:var(--hover);color:var(--ink)}
.select .menu [aria-checked=true]{color:var(--ink);font-weight:var(--w-medium)}
.select .menu [aria-checked=true]::after{content:"";margin-left:auto;width:8px;height:4px;border:solid currentColor;border-width:0 0 1.5px 1.5px;transform:rotate(-45deg) translateY(-2px)}
/* On a phone a menu of a line of controls rises from the foot: the line scrolls sideways and would cut it off. */
@media (max-width:640px){:is(.pacts,.pline) :is(.select .menu,.pop-at .pop){position:fixed;white-space:normal;left:8px;right:8px;top:auto;bottom:calc(72px + env(safe-area-inset-bottom));width:auto;max-height:60vh;overflow-y:auto;transform:none}}
.pk .selbtn{max-width:min(320px,100%)}
.pk-l{color:var(--muted);font-weight:400}
.pk .lbl{min-width:0;overflow:hidden;text-overflow:ellipsis}
.select .pk-menu{width:280px;max-width:calc(100vw - 24px);max-height:none;overflow:visible;gap:4px}
.pk-find{width:100%;height:30px}
.pk-list{display:flex;flex-direction:column;max-height:min(320px,55vh);overflow-y:auto}
.pk-t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.pk-n{flex:none;color:var(--faint);font:400 var(--fs-xs)/1 var(--mono);font-variant-numeric:tabular-nums}
.select .pk-menu [aria-checked=true]::after{margin-left:6px}
.pk-none{margin:0;padding:8px 10px;color:var(--muted);font-size:var(--fs-s)}
.pk-g{margin:0;padding:10px 10px 3px;font:var(--w-medium) var(--fs-xs)/1.2 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--faint)}
.pk-note{flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis;color:var(--faint);font-size:var(--fs-xs)}
.pk-tally{flex:none;padding:1px 5px;border-radius:var(--r-xs);background:var(--sunken);color:var(--muted);font:400 var(--fs-xs)/1.3 var(--mono);font-variant-numeric:tabular-nums}
.pk.bare .selbtn{height:32px;padding:0 9px;font-size:var(--fs-m)}
.pk-foot{display:flex;flex-direction:column;gap:2px;margin-top:2px;padding-top:4px;border-top:1px solid var(--line)}
.vt-seg{flex-wrap:nowrap;width:max-content;max-width:100%}
.vt-seg>button,.vt-seg>a{white-space:nowrap;justify-content:center}
.vt-seg>:has(>.seg-n){flex-direction:column;gap:0;height:auto;min-height:44px;padding:4px 12px;line-height:1.25}
.vt-seg .seg-n{font:var(--w-medium) var(--fs-m)/1.2 var(--font);font-variant-numeric:tabular-nums;color:var(--ink2)}
.hcard{position:fixed;z-index:80;max-width:320px;padding:10px 12px;border-radius:var(--r-m);background:var(--raise);box-shadow:var(--shadow3);display:flex;flex-direction:column;gap:4px;pointer-events:none}
.hcard .hc-h{display:flex;align-items:center;gap:6px}
.hcard b{font-weight:var(--w-medium);line-height:1.35}
.hcard p{margin:0;color:var(--muted);font-size:var(--fs-s)}
.work-split{display:grid;grid-template-columns:minmax(0,1fr);align-items:start}
.work-split.peek-on{grid-template-columns:minmax(0,1fr) 440px}
[data-peek]{cursor:pointer}
[data-peek][aria-current=true]{background:var(--accent-soft);box-shadow:inset 2px 0 0 var(--accent)}
.peek{display:none;position:sticky;top:var(--topbar);height:calc(100vh - var(--topbar));height:calc(100dvh - var(--topbar));overflow-y:auto;border-left:1px solid var(--line);background:var(--panel);flex-direction:column}
.work-split.peek-on .peek{display:flex}
.peek-h{display:flex;align-items:center;gap:6px;padding:8px 12px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--panel);z-index:2}
.peek-h .sp{flex:1}
.peek-b{padding:16px;display:flex;flex-direction:column;gap:14px;container:main/inline-size}
.peek-b[aria-busy=true]{opacity:.6}
.pop-at{position:relative;display:inline-flex}
.pop{position:absolute;right:0;top:calc(100% + 6px);width:340px;max-width:calc(100vw - 32px);background:var(--raise);border-radius:var(--r-l);box-shadow:var(--shadow3);z-index:40;padding:6px 0;display:none;font-size:var(--fs-s)}
.pop.open{display:block}
@container main (max-width:1000px){.work-split.peek-on{grid-template-columns:minmax(0,1fr)}}
@media (max-width:1100px){.work-split.peek-on .peek{position:fixed;right:0;top:0;bottom:0;width:min(460px,100vw);height:auto;z-index:40;box-shadow:var(--shadow3)}}
@media (max-width:640px){
.vt-seg{display:flex;width:100%}.vt-seg>button,.vt-seg>a{flex:1 1 0;min-height:44px}
.selbtn{height:44px}
.select .menu [role^=menuitem]{min-height:44px}
.avatar.face,.sysface,.spacetile{font-size:12px}
.avatar.face.sm,.ag-mark.sm,.sysface.sm,.face-none.sm{width:20px;height:20px}
.work-split.peek-on .peek{left:0;width:auto;bottom:calc(64px + env(safe-area-inset-bottom));z-index:45}
.wrap a.key,.wrap .ref>a,.wrap td>a,.wrap a.link{display:inline-flex;align-items:center;min-height:24px}
.wrap label>input[type=checkbox],.wrap label>input[type=radio]{min-width:24px;min-height:24px}
.wrap .btn,.wrap .field,.wrap .selbtn{min-height:44px}
}
`;
