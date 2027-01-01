/**
 * The slide view (VAN-3033): a deck shown as slide software shows one, the
 * slide fitted whole beside a strip of every slide, the strip under it on a
 * phone. Nothing of the diagram canvas shows while a deck is open.
 */
import { COMPACT, SHORT } from './compact.ts';

export const SLIDE_STYLES = `
.v-slides{position:absolute;inset:0;z-index:1;display:none;gap:16px;padding:92px 16px 68px;background:var(--bg);min-width:0;min-height:0}
.v-slideshow .v-slides{display:flex}
.v-slideshow .v-canvas{visibility:hidden}
.v-slideshow .v-minimap,.v-slideshow .v-story,.v-slideshow .v-zoom,.v-slideshow .v-zoom+.v-sep,.v-slideshow .v-detail,.v-slideshow .v-sep-detail{display:none!important}
.v-slides-src{position:absolute;left:0;top:0;width:0;height:0;overflow:hidden}
.v-slides-strip{list-style:none;margin:0;padding:2px 6px 2px 2px;width:184px;flex:none;overflow-y:auto;display:flex;flex-direction:column;gap:12px}
.v-slides-pick{display:flex;gap:6px;align-items:flex-start;width:100%;padding:0;border:0;background:none;cursor:pointer;color:var(--muted);font:590 var(--fs-xs) var(--font)}
.v-slides-n{width:20px;flex:none;text-align:right;padding-top:2px}
.v-slides-thumb{flex:1;min-width:0;aspect-ratio:16/9;border:1px solid var(--line);border-radius:var(--r-s);overflow:hidden;background:var(--panel)}
.v-slides-pick[aria-current=true]{color:var(--accent-ink)}
.v-slides-pick[aria-current=true] .v-slides-thumb{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent)}
.v-slides-pick:focus-visible{outline:none}
.v-slides-pick:focus-visible .v-slides-thumb{box-shadow:var(--ring)}
.v-slides-main{container:vslides/inline-size;flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;gap:10px}
.v-slides-stage{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;touch-action:none}
.v-slide-frame{position:relative;width:100%;height:100%;overflow:hidden}
.v-slide-plane{position:absolute;left:0;top:0;overflow:hidden;transform-origin:0 0}
.v-slide-plane>svg{display:block;width:100%;height:100%}
.v-slide-live{position:absolute;left:0;top:0;border:0;transform-origin:0 0;pointer-events:none;background:transparent}
.v-slide-over{position:absolute;overflow:visible;pointer-events:none}
.v-slide-over .v-cmark{pointer-events:auto}
.v-slides-bar{display:flex;align-items:center;justify-content:center;gap:12px;flex:none}
.v-slides-bar::before,.v-slides-bar .v-cpast{content:'';flex:1 1 0}
.v-slides-count{font:590 var(--fs-s) var(--mono);color:var(--ink2);min-width:72px;text-align:center}
.v-slides-bar .v-sep{width:1px;height:18px;background:var(--line);margin:0 2px}
.v-speaker-btn[aria-pressed=true]{background:var(--accent-soft);color:var(--accent-ink);border-color:transparent}
.v-speaker{flex:none;display:grid;grid-template-columns:minmax(0,1fr) minmax(160px,240px) 120px;gap:20px;padding:14px 18px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);max-height:34%;min-height:0}
.v-speaker-col{min-width:0;min-height:0;display:flex;flex-direction:column;gap:6px}
.v-speaker-h{margin:0;font:var(--caps);letter-spacing:var(--caps-track);color:var(--muted)}
.v-speaker-notes{margin:0;color:var(--ink);font-size:var(--fs-m);line-height:1.55;white-space:pre-wrap;overflow:auto;min-height:0}
.v-speaker-notes.none{color:var(--muted)}
.v-speaker-notes a{color:var(--accent-ink);text-decoration:underline;overflow-wrap:anywhere}
.v-speaker-thumb{display:block;width:100%;aspect-ratio:16/9;padding:0;border:1px solid var(--line);border-radius:var(--r-s);overflow:hidden;background:var(--bg);cursor:pointer}
.v-speaker-thumb:hover{border-color:var(--accent)}
.v-speaker-end{color:var(--muted);font-size:var(--fs-s)}
.v-speaker-tm>div{display:flex;flex-direction:column;align-items:flex-start;gap:4px}
.v-speaker-time{font:600 var(--fs-2xl)/1.1 var(--mono);color:var(--ink);font-variant-numeric:tabular-nums}
@container vslides (max-width:620px){.v-speaker{grid-template-columns:minmax(0,1fr) 110px}.v-speaker-nx{display:none}}
.v-present .v-slides{padding:0}
.v-present .v-slides-strip,.v-present .v-slides-bar,.v-present .v-speaker{display:none}
@media ${COMPACT}{
.v-slides{flex-direction:column-reverse;gap:10px;padding:60px 8px 8px}
.v-slides-strip{width:auto;height:76px;flex-direction:row;overflow-x:auto;overflow-y:hidden;padding:2px}
.v-slides-strip li{flex:none;width:120px}
.v-slides-n,.v-slides-bar::before,.v-cpast-h{display:none}
.v-speaker,.v-speaker-btn,.v-slides-bar .v-sep{display:none!important}
.v-present.v-slideshow .v-viewcard{display:none}
}
@media ${SHORT}{
.v-slides{padding:8px calc(8px + env(safe-area-inset-right)) 8px calc(8px + env(safe-area-inset-left))}
.v-slides-strip{display:none}
.v-slides-main{flex-direction:row}
.v-slides-bar{flex-direction:column;justify-content:flex-end;gap:6px}
.v-slides-bar::before,.v-cpast-h{display:none}
.v-slides-bar .v-cpast{order:-1;align-items:flex-end;min-height:0}
.v-cpast-row{flex-direction:column;overflow-y:auto;max-height:100%}
}
`;
