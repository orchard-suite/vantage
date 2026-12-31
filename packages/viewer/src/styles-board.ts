/** A whiteboard on the stage: its tools, what is chosen, the words being written, and the live things in the picture (VAN-3056). */
import { COMPACT } from './compact.ts';

export const BOARD_STYLES = `
/* Marks sit where a hand put them: nothing glides, dims, or tints under it. */
.v-boarding .v-stage svg .v-box,.v-boarding .v-stage svg .v-edge{transition:none}
.v-board-layer,.v-area:has(>.v-board-layer:not([hidden])) .v-stage{user-select:none;-webkit-user-select:none}
.v-board-laying .v-canvas,.v-board-laying .v-stage svg .v-box{cursor:crosshair}
.v-board-dragging,.v-board-dragging .v-stage svg .v-box{cursor:grabbing}
.v-board-tools{position:absolute;left:16px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;align-items:center;gap:2px;padding:4px;pointer-events:auto;border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow2)}
.v-board-tools .v-sep{width:18px;height:1px;margin:3px 0}
.v-board-tools [aria-pressed=true],.v-board-bar [aria-pressed=true]{background:var(--accent-soft);color:var(--accent-ink)}
.v-board-hint{position:absolute;left:50%;top:50%;margin:0;transform:translate(-50%,-50%);color:var(--muted);font-size:var(--fs-m);text-align:center}
.v-board-bar{flex-direction:column}
.v-board-row{display:flex;align-items:center;gap:2px}
.v-board-row .v-input{height:28px;margin:0;width:100%}
.v-board-dot{width:14px;height:14px;border-radius:50%;background:var(--dot);box-shadow:inset 0 0 0 1px var(--line2)}
.v-board-ring{position:absolute;border-radius:var(--r-s);box-shadow:0 0 0 2px var(--accent)}
.v-board-area{position:absolute;display:none;border-radius:var(--r-s);border:1px solid var(--accent);background:color-mix(in srgb,var(--accent) 10%,transparent)}
.v-board-area.show{display:block}
.v-board-grip{position:absolute;width:14px;height:14px;margin:-7px 0 0 -7px;pointer-events:auto;border:2px solid var(--accent);border-radius:var(--r-xs);background:var(--raise);cursor:nwse-resize;touch-action:none}
.v-board-write{position:absolute;margin:0;padding:calc(var(--pad)*var(--k)*1px);pointer-events:auto;resize:none;overflow:hidden;border:none;border-radius:var(--r-s);outline:none;background:var(--raise);color:var(--ink);font:400 calc(var(--size)*var(--k)*1px)/1.35 var(--font);box-shadow:0 0 0 2px var(--accent),var(--shadow2);user-select:text;-webkit-user-select:text}
.v-board-write.shape{text-align:center;font-weight:510}
.v-hands-form:has(.v-board-found){width:340px}
.v-hands-form.pair:has(.v-board-found){grid-template-columns:minmax(0,1fr)}
.v-board-found{list-style:none;margin:0;padding:0;max-height:260px;overflow:auto}
.v-board-found:empty{display:none}
.v-board-found .none{padding:6px 8px;color:var(--muted);font-size:var(--fs-s)}
.v-board-hit{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;padding:4px 8px;border:none;border-radius:var(--r-s);background:none;color:var(--ink);text-align:left;cursor:pointer}
.v-board-hit:hover,.v-board-hit:focus-visible{background:var(--hover)}
.v-board-hit .v-ico{flex:none;color:var(--muted)}
.v-board-hit span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.v-board-hit small{flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted);font-size:var(--fs-s)}
:root:has(.v-board-write,.v-board-dragging) .dcite{display:none}

/* Live things inside the picture. Nothing here makes a layer of its own (no position, no clip, no filter): WebKit draws one in the wrong place inside an SVG. */
.v-stage foreignObject svg{filter:none!important}
.v-board-live>div{height:100%;color:var(--ink);font:var(--fs-m)/1.45 var(--font);text-align:left}
.v-board-has-live:has(.v-work-ref)>text:not(.v-name){visibility:hidden}
.v-board-live .v-work-ref{display:block;line-height:26px;font-size:var(--fs-xs);font-weight:590;white-space:nowrap}
.v-board-live .v-work-ref .v-item-state{background:var(--raise)}
.v-board-live .v-embedded{display:flex;flex-direction:column;box-sizing:border-box;height:100%;margin:0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.v-board-live .v-embedded-head{flex:none}
.v-board-live .v-embedded-pic{flex:1;min-height:0;padding:10px}
.v-board-live .v-embedded-pic svg{width:100%;height:100%;max-height:none}
.v-board-live>[data-theme=light]>.v-embedded[data-pic=dark] .v-embedded-pic svg,.v-board-live>[data-theme=dark]>.v-embedded[data-pic=light] .v-embedded-pic svg{filter:invert(.92) hue-rotate(180deg)!important}
/* Someone who may move the marks presses the mark, not what is in it; its own button opens it. */
.v-area:has(>.v-board-layer:not([hidden])) .v-board-live .v-embedded{pointer-events:none}
@media ${COMPACT}{
.v-board-tools{left:50%;top:auto;bottom:calc(10px + env(safe-area-inset-bottom));transform:translateX(-50%);flex-direction:row}
.v-board-tools .v-sep{width:1px;height:18px;margin:0 3px}
}
@media print{.v-board-layer{display:none}}
`;
