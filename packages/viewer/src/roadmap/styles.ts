/**
 * The roadmap surface's look (VAN-3036). It reads only the shared tokens,
 * so it wears the viewer's colors on a document and the hub's on the Work
 * tab. A roadmap is read like a page: text keeps its size, the bar and the
 * names stay pinned, and on a phone a path reads top to bottom.
 */
export const RM_CSS = `
.rm{position:relative;display:flex;flex-direction:column;min-height:0;height:100%;background:var(--bg);color:var(--ink);font-size:var(--fs-s)}
.rm-seg{display:inline-flex;gap:2px;padding:2px;border:1px solid var(--line2);border-radius:var(--r-pill);background:var(--sunken)}
.rm-seg button{height:24px;padding:0 9px;font-size:var(--fs-xs);border:0;border-radius:var(--r-pill);background:none;color:var(--ink2);font:inherit;font-weight:590;cursor:pointer}
.rm-seg button[aria-pressed=true]{background:var(--panel);color:var(--accent-ink);box-shadow:var(--shadow)}
.rm-said:not(:empty){padding:8px 16px}
.rm-levels{flex:none;display:flex;align-items:center;gap:8px 14px;box-sizing:border-box;min-height:40px;padding:6px 16px;border-bottom:1px solid var(--line);background:var(--panel)}
.rm-levels:empty{display:none}
.rm-lv-trail{flex:0 1 auto;min-width:0;display:flex;align-items:center;gap:6px;overflow:hidden}
.rm-lv-trail>*{flex:0 1 auto;min-width:32px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rm-lv-trail a{color:var(--ink2);text-decoration:none}.rm-lv-trail a:hover{color:var(--ink);text-decoration:underline}
.rm-lv-trail i{flex:none;min-width:0;color:var(--faint);font-style:normal}
.rm-lv-trail b{font-weight:650}
.rm-lv-kinds{flex:0 1 auto;min-width:96px;overflow-x:auto;scrollbar-width:none}
.rm-lv-kinds button{flex:none;white-space:nowrap}
.rm-lv-trail a:focus-visible,.rm-lv-kinds button:focus-visible,.rm-menu summary:focus-visible{outline:2px solid var(--accent);outline-offset:-2px;border-radius:var(--r-s)}
.rm-levels .rm-menu-list{top:30px;bottom:auto;left:0;right:auto;z-index:8}
.rm-levels .rm-lv-into .rm-menu-list{left:auto;right:0}
.rm-levels a.rm-chip{text-decoration:none;cursor:pointer;box-sizing:border-box}
.rm-stage{flex:1;min-height:0;display:flex}
.rm-body{flex:1;min-width:0;min-height:0;overflow:auto;container-type:inline-size;-webkit-overflow-scrolling:touch}
.rm-dock{flex:none;width:340px;overflow:auto;border-left:1px solid var(--line);background:var(--panel)}
.rm-none{padding:32px 16px;color:var(--muted);text-align:center}
.rm-pill{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:var(--r-pill);background:var(--sunken);color:var(--ink2);font-size:var(--fs-xs);font-weight:590;white-space:nowrap}
.rm-t-in-progress{--tone:var(--accent)}.rm-t-done{--tone:var(--ok-ink)}.rm-t-not-started,.rm-t-parked{--tone:var(--faint)}
.rm-t-late{--tone:var(--bad-ink)}.rm-t-asking,.rm-t-quiet{--tone:var(--warn-ink)}
.rm-pill.rm-t-in-progress{background:var(--accent-soft);color:var(--accent-ink)}.rm-pill.rm-t-done{background:var(--ok-bg);color:var(--ok-ink)}
.rm-pill.bad{background:var(--bad-bg);color:var(--bad-ink)}.rm-pill.warn{background:var(--warn-bg);color:var(--warn-ink)}
.rm-key{font:590 var(--fs-xs) var(--mono);color:var(--muted);white-space:nowrap}

.rm-tabs{display:none}
.rm-cols{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(280px,1fr);gap:16px;padding:16px;align-items:start;min-width:min-content}
.rm-col{display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--sunken);min-height:120px}
.rm-col.drop-to{border-color:var(--accent)}
.rm-col h3{display:flex;justify-content:space-between;align-items:baseline;margin:2px 4px 4px;font-size:var(--fs-m);font-weight:650}
.rm-col h3 span{color:var(--muted);font-size:var(--fs-xs);font-weight:510}
.rm-card{position:relative;display:flex;flex-direction:column;gap:6px;padding:10px 12px 10px 15px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel);cursor:pointer}
.rm-card::before{content:"";position:absolute;left:0;top:10px;bottom:10px;width:3px;border-radius:var(--r-pill);background:var(--tone)}
.rm-card:hover{border-color:var(--line2)}
.rm-card:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.rm-card.rm-t-late,.rm-card.rm-t-asking{border-color:var(--tone)}
.rm-card.dim,.rm-card.rm-t-quiet{opacity:.62}
.rm-card.dragging{opacity:.4}.rm-card.drop-to{border-color:var(--accent)}
.rm-card[draggable=true]{cursor:grab}
.rm-card-head{display:flex;align-items:center;gap:8px}
.rm-card-head .rm-pill{margin-left:auto}
.rm-card b{font-size:var(--fs-m);font-weight:650;line-height:1.3}
.rm-note{color:var(--ink2);line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.rm-meter{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-xs)}
.rm-meter i{display:block;flex:0 0 96px;height:5px;border-radius:var(--r-pill);background:var(--line)}
.rm-meter i b{display:block;height:100%;border-radius:var(--r-pill);background:var(--tone)}
.rm-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;color:var(--muted);font-size:var(--fs-xs)}
.rm-meta .warn{color:var(--warn-ink);font-weight:590}.rm-meta .bad{color:var(--bad-ink);font-weight:590}
.rm-meta .end{margin-left:auto;color:var(--ink);font-weight:590}
.rm-move{display:flex;flex-wrap:wrap;gap:6px}
.rm-move button,.rm-shelf{height:26px;padding:0 10px;border:1px solid var(--line);border-radius:var(--r-pill);background:var(--panel);color:var(--ink2);font:inherit;font-size:var(--fs-xs);cursor:pointer}
.rm-move button:disabled{opacity:.45;cursor:default}
.rm-shelf{height:auto;min-height:32px;padding:6px 12px;border-style:dashed;border-radius:var(--r-m);background:none;text-align:left}
.rm-card:has(>.wb-pick){padding-right:34px}
.rm-card .wb-pick{position:absolute;right:6px;top:6px;width:24px;height:24px;margin:0}
.rm-tl-pick{position:absolute;z-index:1;width:16px;height:16px;margin:0}.rm-span.picks{padding-left:26px}

.rm-tl{display:grid;min-width:min-content;position:relative}
.rm-tl-corner,.rm-tl-axis{position:sticky;top:0;z-index:3;height:32px;background:var(--panel);border-bottom:1px solid var(--line)}
.rm-tl-corner{left:0;z-index:4;display:flex;align-items:center;padding:0 6px;color:var(--muted);font-size:var(--fs-xs);border-right:1px solid var(--line)}
.rm-tl-tick{position:absolute;bottom:7px;color:var(--muted);font-size:var(--fs-xs);white-space:nowrap;transform:translateX(4px)}
.rm-tl-head{position:sticky;left:0;z-index:2;display:flex;flex-direction:column;justify-content:flex-start;gap:3px;min-width:0;padding:6px 10px 6px 12px;border:0;border-right:1px solid var(--line);border-bottom:1px solid var(--line);background:var(--panel);box-shadow:inset 3px 0 0 var(--hue);text-align:left;font:inherit;color:inherit}
button.rm-tl-head{cursor:pointer}button.rm-tl-head:hover{background:var(--hover)}
.rm-tl-head:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.rm-tl-head b{font-size:var(--fs-s);font-weight:650;line-height:1.3;overflow-wrap:anywhere}
.rm-tl-head span{color:var(--muted);font-size:var(--fs-xs)}.rm-tl-head em{font-style:normal;white-space:nowrap}
.rm-tl-meter{display:block;height:4px;border-radius:var(--r-pill);background:var(--line)}
.rm-tl-meter b{display:block;height:100%;border-radius:var(--r-pill);background:var(--hue)}
.rm-tl-track{position:relative;border-bottom:1px solid var(--line)}
.rm-tl-line{position:absolute;top:0;bottom:0;border-left:1px solid var(--line)}
.rm-tl-today{position:absolute;top:0;bottom:0;border-left:2px solid var(--accent)}
.rm-tl-flag{position:absolute;bottom:5px;z-index:1;padding:1px 8px;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);font-size:var(--fs-xs);font-weight:700;transform:translateX(-50%)}
.rm-tl-ms{position:absolute;top:0;bottom:0;border-left:1px dashed var(--ink2)}
.rm-tl-ms.risk{border-left-color:var(--bad-ink)}
.rm-tl-wrap{display:flex;flex-direction:column;width:max-content;min-width:100%;min-height:100%}
.rm-tl-wrap>.rm-tl{flex:1 0 auto;align-content:start}
.rm-tl-wrap>.rm-nav{margin-top:auto}
.rm-tl-plan{position:absolute;top:2px;bottom:2px;background:var(--hue-soft);opacity:.55}
.rm-tl-band{position:absolute;top:2px;bottom:2px;background:repeating-linear-gradient(45deg,var(--hue-line) 0 2px,transparent 2px 6px);opacity:.5}
.rm-load{position:absolute;left:0;right:0;bottom:4px}
.rm-load-week{position:absolute;bottom:0;border-radius:var(--r-xs) var(--r-xs) 0 0;background:var(--hue-line)}
.rm-load-week i,.rm-load-week b{position:absolute;left:0;right:0;border-radius:inherit}
.rm-load-week i{bottom:0;background:var(--hue)}
.rm-load-week b{top:0;background:var(--bad-ink)}
.rm-load-week em{position:absolute;left:0;right:0;overflow:hidden;color:var(--muted);font-size:var(--fs-xs);font-style:normal;line-height:16px;text-align:center;white-space:nowrap}
.rm-load-week.over em,.rm-tl-head .rm-load-facts.over{color:var(--bad-ink);font-weight:650}
.rm-load-line{position:absolute;border-top:1.5px solid var(--ink)}
.rm-tl-stone{position:absolute;bottom:2px;width:9px;height:9px;background:var(--ink2);transform:translateX(-50%) rotate(45deg)}
.rm-tl-stone.risk{background:var(--bad-ink)}
.rm-tl-waits{position:absolute;top:0;left:0;z-index:1;pointer-events:none;overflow:visible}
.rm-tl-waits path{fill:none;stroke:var(--muted);stroke-width:1.2;stroke-dasharray:3 3}
.rm-tl-waits path.late{stroke:var(--bad-ink);stroke-width:1.6;stroke-dasharray:none}
.rm-chip{display:flex;align-items:baseline;gap:8px;width:100%;min-height:26px;padding:3px 8px;border:0;border-radius:var(--r-s);background:none;text-align:left;color:var(--ink);font:inherit;font-size:var(--fs-xs);cursor:grab}
.rm-chip:hover{background:var(--hover)}.rm-lanes-by .rm-chip{cursor:pointer}.rm-chip[aria-pressed=true]{background:var(--accent-soft);color:var(--accent-ink);font-weight:590}
.rm-chip b{flex:none;font-weight:650;color:var(--ink2);white-space:nowrap}.rm-chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rm-ghost{position:fixed;z-index:50;width:auto;max-width:320px;border:1px solid var(--line2);background:var(--panel);pointer-events:none;box-shadow:var(--shadow2);cursor:grabbing}
.rm-ghost[data-day]:not([data-day=""])::after{content:attr(data-day);margin-left:6px;color:var(--accent);font-weight:650}
.rm-nav{position:sticky;left:0;bottom:0;z-index:5;display:flex;align-items:center;gap:6px;box-sizing:border-box;padding:4px 8px;border-top:1px solid var(--line);background:var(--panel)}
.rm-nav-strip{position:relative;flex:1;display:flex;align-items:flex-end;height:20px;border-radius:var(--r-s);background:var(--line);cursor:pointer;touch-action:none;overflow:hidden}
.rm-nav-strip i{flex:1;height:100%;background:var(--accent)}
.rm-nav-view{position:absolute;top:0;bottom:0;border:2px solid var(--ink2);border-radius:var(--r-s);background:transparent;pointer-events:none}
.rm-nav-zoom{width:24px;height:24px;border:1px solid var(--line);border-radius:var(--r-pill);background:var(--panel);color:var(--ink2);font:inherit;font-weight:650;cursor:pointer}
.rm-nav-zoom:disabled{opacity:.4;cursor:default}
.rm-span{position:absolute;z-index:1;display:flex;align-items:center;gap:6px;height:26px;padding:0 8px;overflow:visible;border:1px solid var(--hue-line);border-radius:var(--r-s);background:var(--hue-soft);color:var(--ink);font:inherit;font-size:var(--fs-xs);font-weight:560;white-space:nowrap;cursor:pointer;text-align:left}
.rm-span.planned{border-style:dashed;background:var(--panel)}
.rm-span.opens{font-weight:700}
.rm-span:hover{border-color:var(--hue)}
.rm-span:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.rm-span>span{position:relative;padding:0 4px;margin:0 -4px;border-radius:var(--r-s);background:color-mix(in srgb,var(--panel) 82%,transparent)}
.rm-span.done{overflow:hidden;opacity:.62}
.rm-span.done:hover,.rm-span.done:focus-visible{opacity:1}
.rm-span.done>span{overflow:hidden;text-overflow:ellipsis;background:none}
.rm-span-solid,.rm-span-window{position:absolute;top:0;bottom:0;border-radius:inherit;pointer-events:none}
.rm-span-solid{background:color-mix(in srgb,var(--hue) 38%,transparent)}
.rm-span.done .rm-span-solid{background:color-mix(in srgb,var(--hue) 24%,transparent)}
.rm-span-window{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--hue) 45%,transparent) 0 3px,transparent 3px 7px)}
.rm-span-wait{position:relative;flex:0 0 8px;height:8px;border-radius:var(--r-pill);background:var(--bad-ink)}
.rm-span-agent{position:relative;flex:0 0 auto;width:14px;height:14px;border-radius:var(--r-xs);background:var(--accent);box-shadow:inset 0 0 0 3px var(--accent),inset 0 0 0 5px var(--on-accent)}
.rm-span-you{position:relative;flex:0 0 auto;padding:0 6px;border-radius:var(--r-pill);background:var(--warn-ink);color:var(--warn-bg);font-style:normal;font-size:var(--fs-xs);font-weight:700;line-height:16px}
.rm-span-grade{position:absolute;top:2px;right:2px;width:6px;height:6px;border-radius:var(--r-pill)}
.rm-span-grade.proven{background:var(--ok-ink)}.rm-span-grade.approved{background:var(--accent)}.rm-span-grade.attested{box-shadow:inset 0 0 0 1.5px var(--muted)}
.no-waits .rm-tl-waits,.no-load .rm-load,.no-milestones .rm-tl-ms,.no-milestones .rm-tl-stone,.no-milestones .rm-tl-foot.ms,.no-agents .rm-span-agent,.no-yours .rm-span-you,.no-done .rm-span.done,.no-gaps .rm-gap{display:none}
i.rm-gap{position:relative;flex:0 0 auto;width:8px;height:8px;border-radius:var(--r-pill);box-shadow:0 0 0 2px var(--warn-ink)}
.rm-menu{position:relative;flex:none}
.rm-menu summary{display:flex;align-items:center;gap:6px;height:24px;padding:0 10px;border:1px solid var(--line);border-radius:var(--r-pill);background:var(--panel);color:var(--ink2);font-size:var(--fs-xs);font-weight:590;list-style:none;white-space:nowrap;cursor:pointer}
.rm-menu summary::-webkit-details-marker{display:none}
.rm-menu summary b{color:var(--ink)}
.rm-menu[open] summary{border-color:var(--line2);background:var(--hover)}
.rm-menu-list{position:absolute;right:0;bottom:30px;z-index:6;display:flex;flex-direction:column;gap:2px;box-sizing:border-box;width:max-content;min-width:200px;max-width:min(520px,calc(100vw - 32px));max-height:min(60vh,520px);padding:6px;overflow:auto;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel);box-shadow:var(--shadow2);font-size:var(--fs-xs)}
.rm-menu-note{margin:2px 8px 4px;color:var(--muted)}
.rm-layers .rm-menu-list label{display:flex;align-items:center;gap:6px;padding:3px 6px;white-space:nowrap;cursor:pointer}
.rm-flight{position:sticky;left:0;box-sizing:border-box;display:flex;flex-direction:column;gap:6px;padding:12px 16px;border-bottom:1px solid var(--line)}
.rm-flight h3{margin:0;font-size:var(--fs-m);font-weight:650}
.rm-flight-stream{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.rm-flight-name{min-width:140px;color:var(--muted);font-size:var(--fs-xs);font-weight:590}
.rm-flight-item{display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:4px 8px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel);color:var(--ink);font:inherit;cursor:pointer}
.rm-flight-item:hover{border-color:var(--line2)}
.rm-flight-why{color:var(--muted);font-size:var(--fs-xs)}
.rm-flight-why.over{color:var(--bad-ink);font-weight:590}
.rm-flight-item>span:nth-child(2){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rm-gaps-one{display:flex;align-items:baseline;gap:8px;padding:3px 8px;white-space:nowrap}
.rm-gaps-one em{flex:none;color:var(--warn-ink);font-style:normal;font-weight:590}
.rm-gaps-one>*:last-child{overflow:hidden;text-overflow:ellipsis;color:inherit}
.rm-tl-foot{grid-column:1 / -1;padding:10px 0;color:var(--muted);font-size:var(--fs-xs)}
.rm-tl-foot>span{position:sticky;left:16px;z-index:2}
.rm-nav .rm-tl-earlier{flex:none;height:24px;padding:0 10px;font-size:var(--fs-xs)}
.rm-tl-foot.risk{color:var(--bad-ink);font-weight:590}

.rm-flow{width:max-content;min-width:100%;padding:8px 0 24px}
.rm-flow svg{display:block}
.rm-flow [data-id]{cursor:pointer}
.rm-path{box-sizing:border-box;width:max-content;min-width:100%;padding:16px 24px 32px}
.rm-path-head{position:sticky;left:0;z-index:1;display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;width:max-content;max-width:calc(100vw - 48px);margin-bottom:28px}
.rm-back,.rm-path-open{height:30px;padding:0 12px;border:1px solid var(--line);border-radius:var(--r-pill);background:var(--panel);color:var(--ink2);font:inherit;font-weight:590;cursor:pointer}
.rm-back:hover,.rm-path-open:hover{border-color:var(--line2);background:var(--hover)}
.rm-path-open{font-family:var(--mono);font-size:var(--fs-xs)}
.rm-place{width:auto;max-width:none;margin:0;padding:4px 8px;gap:10px;border-bottom:1px solid var(--line);background:var(--panel)}
.rm-place .rm-back{height:24px;padding:0 10px;font-size:var(--fs-xs)}
.rm-place .rm-path-title b{font-size:var(--fs-m)}
.rm-place .rm-path-title{border-left-color:var(--line2)}
.rm-path-title{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;padding-left:12px;border-left:3px solid var(--hue)}
.rm-path-title b{font-size:var(--fs-l);font-weight:650}
.rm-path-title span{color:var(--muted)}
.rm-metro{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(132px,1fr);margin:0;padding:24px 0 0;list-style:none;min-width:min-content}
.rm-stop{position:relative;display:flex;justify-content:center}
.rm-stop::before{content:"";position:absolute;top:13px;left:50%;right:-50%;height:4px;background:repeating-linear-gradient(90deg,var(--hue-line) 0 8px,transparent 8px 13px)}
.rm-stop.travelled::before{background:var(--hue)}
.rm-stop:last-child::before{display:none}
.rm-stop>*{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;max-width:150px;padding:0 6px;border:0;background:none;color:inherit;font:inherit;text-align:center}
.rm-stop>button{cursor:pointer}
.rm-stop>button:hover b{text-decoration:underline}
.rm-stop>button:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:var(--r-s)}
.rm-stop i{box-sizing:border-box;width:20px;height:20px;margin-top:5px;border:3px solid var(--hue);border-radius:var(--r-pill);background:var(--panel)}
.rm-stop.done i{background:var(--hue)}
.rm-stop.blocked i{border-color:var(--bad-ink)}
.rm-stop.here i{width:30px;height:30px;margin-top:0;border-width:5px}
.rm-stop b{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;font-size:var(--fs-s);font-weight:590;line-height:1.3;overflow-wrap:anywhere}
.rm-stop.done b{color:var(--muted);font-weight:510}
.rm-stop.here b{font-weight:700}
.rm-stop span{color:var(--muted);font-size:var(--fs-xs)}
.rm-stop.blocked span{color:var(--bad-ink)}
.rm-stop em{position:absolute;top:-24px;padding:1px 8px;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);font-size:var(--fs-xs);font-style:normal;font-weight:700;white-space:nowrap}
.rm-terminus i{width:30px;height:30px;margin-top:0;border-width:5px;background:radial-gradient(circle,var(--hue) 0 5px,var(--panel) 6px)}
.rm-terminus.done i{background:var(--hue)}
.rm-terminus span{color:var(--ink);font-weight:650}

.rm-sheet{position:absolute;top:0;right:0;bottom:0;z-index:6;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;width:min(380px,100%);padding:16px;overflow:auto;border-left:1px solid var(--line2);background:var(--panel);box-shadow:var(--shadow3)}
.rm-sheet[hidden]{display:none}
.rm-sheet-head{display:flex;align-items:center;gap:8px}
.rm-sheet-head button{margin-left:auto;height:28px;padding:0 10px;border:1px solid var(--line);border-radius:var(--r-pill);background:none;color:var(--ink2);font:inherit;cursor:pointer}
.rm-sheet h2{margin:0;font-size:var(--fs-l);line-height:1.3}
.rm-sheet dl{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;margin:0}
.rm-sheet dt{color:var(--muted)}.rm-sheet dd{margin:0}
.rm-sheet ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
.rm-sheet li>*{display:flex;gap:8px;align-items:baseline;color:inherit;text-decoration:none}
.rm-sheet li>a{margin:-4px -6px;padding:4px 6px;border-radius:var(--r-s)}.rm-sheet li>a:hover{background:var(--hover)}
.rm-sheet a.rm-open{align-self:flex-start;color:var(--accent-ink);font-weight:590;text-decoration:none}

@media (max-width:720px){
  .rm-sheet a.rm-open{display:inline-flex;align-items:center;min-height:44px}
  .rm-tabs{display:flex;gap:6px;padding:8px 12px 0;overflow-x:auto}
  .rm-tabs button{flex:0 0 auto;height:30px;padding:0 12px;border:1px solid var(--line);border-radius:var(--r-pill);background:var(--panel);color:var(--ink2);font:inherit;font-weight:590}
  .rm-tabs button[aria-current=true]{border-color:var(--accent);color:var(--accent-ink);background:var(--accent-soft)}
  .rm-cols{grid-auto-columns:100%;gap:0;padding:8px 0;overflow-x:auto;scroll-snap-type:x mandatory;min-width:0;scrollbar-width:none}
  .rm-col{scroll-snap-align:start;box-sizing:border-box;margin:0;border:0;padding:4px 12px;background:none}
  .rm-col h3{display:none}
  .rm-levels{gap:8px;padding:6px 12px}
  .rm-lv-trail>*:not(:nth-last-child(3)):not(:nth-last-child(2)):not(:last-child){display:none}
  .rm-lv-kinds{flex:1 1 auto}.rm-lv-kinds button{height:30px}
  .rm-tl{--rm-name:minmax(132px,150px)}
  .rm-tl-head{padding:8px 10px 8px 12px}
  .rm-path{width:auto;padding:12px 16px 24px}
  .rm-metro{grid-auto-flow:row;grid-auto-columns:auto;padding:0;min-width:0}
  .rm-stop{justify-content:flex-start;min-height:64px}
  .rm-stop::before{top:24px;bottom:-24px;left:14px;right:auto;width:4px;height:auto;background:repeating-linear-gradient(180deg,var(--hue-line) 0 8px,transparent 8px 13px)}
  .rm-stop>*{flex-direction:row;align-items:flex-start;flex-wrap:wrap;gap:2px 12px;max-width:none;padding:0;text-align:left}
  .rm-stop i,.rm-stop.here i,.rm-terminus i{flex:0 0 auto;margin:0 0 0 0;align-self:flex-start}
  .rm-stop i{margin-left:5px}
  .rm-stop b{display:block;-webkit-line-clamp:none;flex:1 1 60%;padding-top:4px}
  .rm-stop span{flex:1 0 100%;padding-left:42px}
  .rm-stop em{position:static;order:3;margin-left:42px}
  .rm-sheet{top:auto;left:0;width:100%;max-height:75%;border-left:0;border-top:1px solid var(--line2);border-radius:var(--r-xl) var(--r-xl) 0 0}
}
`;
