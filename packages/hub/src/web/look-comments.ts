/**
 * A person's comments on a page (VAN-5068): the words they marked, lit
 * with the browser's highlight API so the page's markup never changes, a
 * numbered badge at the end of each, and the count on the page's header
 * line. A comment not sent is lit warm; a sent one takes its result's
 * color once Sprout sets it. A thread everyone reads (VAN-3048) has a mark
 * of its own shape, solid while an edit in it waits. Nothing moves on its own.
 */
export const COMMENTS_CSS = `
::highlight(comment-mark){background:var(--warn-bg);color:var(--ink);text-decoration:underline 2px var(--warn-line);text-underline-offset:3px}
::highlight(comment-open){background:var(--accent-soft);color:var(--ink)}
::highlight(comment-changed){background:var(--ok-bg);color:var(--ink)}
::highlight(comment-answered){text-decoration:underline 2px var(--line2);text-underline-offset:3px}
::highlight(comment-needs-you){background:var(--bad-bg);color:var(--ink)}
.cmark{position:fixed;z-index:35;display:inline-grid;place-items:center;min-width:18px;height:18px;padding:0 5px;border:0;border-radius:var(--r-pill);background:var(--warn-ink);color:var(--panel);font:var(--w-medium) var(--fs-xs)/1 var(--font);cursor:pointer;box-shadow:0 0 0 2px var(--panel);transform:translate(2px,-60%)}
.cmark[data-result=open]{background:var(--accent)}
.cmark[data-result=changed]{background:var(--ok-ink)}
.cmark[data-result=answered]{background:var(--muted)}
.cmark[data-result=needs-you]{background:var(--bad-ink)}
::highlight(comment-lit){background:var(--accent-soft);color:var(--ink);text-decoration:underline 2px var(--accent);text-underline-offset:3px}
::highlight(comment-shared){background:var(--accent-soft);color:var(--ink)}
.cmark[data-shared]{transform:translate(2px,-72%);display:inline-flex;align-items:center;gap:3px;height:20px;background:var(--panel);color:var(--accent-ink);box-shadow:0 0 0 1px var(--accent)}
.cmark[data-waits]{background:var(--accent);color:var(--panel)}
.cmark[data-lit=false],.v-cmark[data-lit=false]{opacity:.35}
.cmark:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
body:has(.v-scrim.show) .cmark{display:none}
@media (max-width:760px){.cmark,.cmark[data-shared]{min-width:24px;height:24px}}
.sdock-notsent{border-bottom:1px solid var(--line);padding:4px 8px}
.sdock-notsent-line{display:flex;align-items:center;gap:6px;width:100%;padding:4px 6px;border:0;border-radius:var(--r-s);background:none;color:var(--warn-ink);font:inherit;font-size:var(--fs-m);cursor:pointer;text-align:left}
.sdock-notsent-line span{flex:1}
.sdock-notsent-line:hover{background:var(--hover)}
.sdock-notsent-line[aria-expanded=true] svg:last-child{transform:rotate(180deg)}
.sdock-notsent-list{list-style:none;margin:2px 0 4px;padding:0}
.sdock-notsent-list a{display:flex;gap:8px;padding:5px 6px 5px 25px;border-radius:var(--r-s);color:var(--ink);text-decoration:none;font-size:var(--fs-m)}
.sdock-notsent-list a:hover{background:var(--hover)}
.sdock-notsent-list .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sdock-notsent-list .n{color:var(--muted)}
.ctray-btn{display:inline-flex;align-items:center;gap:6px}
.ctray-btn .n{display:inline-grid;place-items:center;min-width:18px;height:18px;padding:0 5px;border-radius:var(--r-pill);background:var(--warn-ink);color:var(--panel);font-size:var(--fs-xs);font-weight:var(--w-medium)}
.ctray-btn[data-sent] .n{background:var(--accent)}
.v-cmark{cursor:pointer}
.v-cmark circle{fill:var(--warn-ink);stroke:var(--panel);stroke-width:2}
.v-cmark text{fill:var(--panel);font-family:var(--font);font-weight:var(--w-medium);pointer-events:none}
.v-cmark[data-result=open] circle{fill:var(--accent)}
.v-cmark[data-result=changed] circle{fill:var(--ok-ink)}
.v-cmark[data-result=answered] circle{fill:var(--muted)}
.v-cmark[data-result=needs-you] circle{fill:var(--bad-ink)}
.v-cmark[data-shared] circle{fill:var(--panel);stroke:var(--accent)}
.v-cmark[data-shared] text{fill:var(--accent-ink)}
.v-cregion rect{fill:none;stroke:var(--warn-ink);stroke-width:1.5;vector-effect:non-scaling-stroke;pointer-events:none}
.v-cregion rect.area{stroke-dasharray:6 4}
.v-cregion[data-result=open] rect{stroke:var(--accent)}
.v-cregion[data-result=changed] rect{stroke:var(--ok-ink)}
.v-cregion[data-result=answered] rect{stroke:var(--muted)}
.v-cregion[data-result=needs-you] rect{stroke:var(--bad-ink)}
.v-cregion[data-shared] rect{stroke:var(--accent)}
.v-cregion[data-lit=true] rect{stroke:var(--accent);stroke-width:2}
.v-cregion[data-lit=false]{opacity:.35}
.v-cregion[data-lit=false] rect{stroke-width:1}
.v-cite-layer{position:fixed;z-index:60;cursor:crosshair;touch-action:none;user-select:none;-webkit-user-select:none}
.v-cite-part,.v-cite-band{position:absolute;box-sizing:border-box;border:2px solid var(--accent);border-radius:var(--r-s);pointer-events:none}
.v-cite-part.over{border-width:1.5px}
.v-cite-band{border-style:dashed;border-radius:var(--r-xs)}
.v-cite-name{position:absolute;left:0;top:-25px;max-width:320px;overflow:hidden;text-overflow:ellipsis;padding:2px 7px;border-radius:var(--r-s);background:var(--ink);color:var(--panel);font:var(--fs-s)/1.4 var(--font);white-space:nowrap}
.v-cite-name.end{left:auto;right:0}
.v-cite-whole{position:absolute;transform:translateY(calc(-100% - 5px));padding:2px 8px;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--panel);color:var(--ink2);font:var(--fs-s)/1.4 var(--font);white-space:nowrap;cursor:pointer}
.v-cite-whole.on{background:var(--ink);border-color:var(--ink);color:var(--panel)}
.v-cite-whole:focus-visible{outline:none;box-shadow:var(--ring)}
.v-cite-crop{display:block;flex:none;border:1px solid var(--line2);border-radius:var(--r-s);overflow:hidden}
.v-cite-crop{position:relative}
.v-cite-crop .v-slide-plane{position:absolute;left:0;top:0;transform-origin:0 0}
.v-cite-crop .v-slide-plane>svg{display:block;width:100%;height:100%}
.v-cite-crop .v-slide-live{position:absolute;left:0;top:0;border:0;transform-origin:0 0;pointer-events:none}
.v-cite-btn{margin-left:6px}
.v-cpast{display:flex;align-items:center;justify-content:flex-end;gap:8px;min-width:0}
.v-cpast[data-none]{visibility:hidden}
.v-cpast-h{color:var(--muted);font-size:var(--fs-s)}
.v-cpast-row{display:flex;gap:2px;min-width:0;overflow-x:auto;scrollbar-width:none}
.v-cpast .v-cpast-n{flex:none;display:grid;place-items:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--r-pill);background:none;color:var(--panel);font:var(--w-medium) var(--fs-xs)/1 var(--font);cursor:pointer;position:relative;z-index:0}
.v-cpast-n::before{content:'';position:absolute;inset:4px;z-index:-1;border-radius:var(--r-pill);background:var(--muted)}
.v-cpast-n[data-result=changed]::before{background:var(--ok-ink)}
.v-cpast .v-cpast-n:hover{background:var(--hover)}
.v-cpast .v-cpast-n[aria-pressed=true]{background:var(--accent-soft)}
.v-cpast-n:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.dcite{position:fixed;z-index:60}
`;
