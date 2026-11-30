/**
 * The slide view (VAN-3033): a deck shown as slide software shows one, the
 * slide fitted whole beside a strip of every slide, the strip under it on a
 * phone. Nothing of the diagram canvas shows while a deck is open.
 */
import { COMPACT } from './compact.ts';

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
.v-slides-thumb svg{display:block;width:100%;height:100%;overflow:hidden}
.v-slides-pick[aria-current=true]{color:var(--accent-ink)}
.v-slides-pick[aria-current=true] .v-slides-thumb{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent)}
.v-slides-pick:focus-visible{outline:none}
.v-slides-pick:focus-visible .v-slides-thumb{box-shadow:var(--ring)}
.v-slides-main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;gap:10px}
.v-slides-stage{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;touch-action:pan-y}
.v-slides-stage svg{display:block;width:100%;height:100%;overflow:hidden}
.v-slides-bar{display:flex;align-items:center;justify-content:center;gap:12px;flex:none}
.v-slides-count{font:590 var(--fs-s) var(--mono);color:var(--ink2);min-width:72px;text-align:center}
.v-present .v-slides{padding:0}
.v-present .v-slides-strip,.v-present .v-slides-bar{display:none}
@media ${COMPACT}{
.v-slides{flex-direction:column-reverse;gap:10px;padding:60px 8px 8px}
.v-slides-strip{width:auto;height:76px;flex-direction:row;overflow-x:auto;overflow-y:hidden;padding:2px}
.v-slides-strip li{flex:none;width:120px}
.v-slides-n{display:none}
}
`;
