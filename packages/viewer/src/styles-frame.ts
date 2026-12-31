/**
 * A document inside the hub's frame (VAN-5017): the frame holds the rail,
 * the Spaces panel, and the top bar with the document's name, so the
 * viewer takes the rest of the window as one canvas with its tools
 * floating over it. On a wide screen the switcher (the view list's button
 * and the view tabs) floats at the top left, the document tools at the top
 * right, and the view list opens as a drawer under the switcher; the
 * collaboration dock stays a column. On a phone the compact layout holds,
 * inside the viewer's own box. The viewer's box contains its layout, so
 * whatever the viewer fixes in place (a drawer, a dialog, the scrim) stays
 * inside the box, under the frame's bars, and a drawer tucked away below
 * the box is clipped there.
 */
import { WIDE } from './compact.ts';

export const FRAME_STYLES = `
.v-switch{display:contents}
.v-viewtabs{display:none}
.v-app.v-framed{height:100%;contain:layout paint;container:vdoc/inline-size;position:relative}
.v-framed .v-brand,.v-framed .v-doc-path,.v-framed .v-doc-meta,.v-framed .v-up{display:none}
@media ${WIDE}{
.v-framed,.v-framed.v-side-hidden{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)}
.v-hub.v-framed.v-dock-shown,.v-hub.v-framed.v-dock-shown.v-side-hidden{grid-template-columns:minmax(0,1fr) 360px}
.v-framed .v-main{grid-column:1;grid-row:1}
.v-app.v-framed.v-present,.v-app.v-hub.v-framed.v-present.v-dock-shown{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)}
.v-framed .v-dock{grid-column:2;grid-row:1}
.v-app.v-framed.v-editing:not(.v-present){grid-template-columns:minmax(360px,40%) minmax(0,1fr)}
.v-hub.v-framed.v-editing.v-dock-shown:not(.v-present){grid-template-columns:minmax(340px,36%) minmax(0,1fr) 360px}
.v-framed.v-editing:not(.v-present) .v-main{grid-column:2}
.v-framed.v-editing .v-edit{grid-row:1}
.v-framed.v-editing .v-dock{grid-column:3}
.v-framed .v-side,.v-framed.v-side-hidden .v-side{grid-column:1;grid-row:1;position:absolute;left:12px;top:58px;bottom:auto;max-height:calc(100% - 70px);width:min(300px,calc(100% - 24px));z-index:9;border:1px solid var(--line);border-radius:var(--r-l);box-shadow:var(--shadow3);display:none;overflow:hidden}
.v-framed .v-side.open{display:flex;animation:v-pop var(--d-2) var(--ease)}
.v-framed .v-side-close{display:inline-flex}
.v-framed .v-head{position:absolute;top:12px;left:12px;right:12px;height:auto;min-height:0;padding:0;background:none;border:none;pointer-events:none;align-items:flex-start;gap:8px}
.v-hub.v-framed.v-dock-shown .v-head{right:372px}
.v-framed.v-editing:not(.v-present) .v-head{left:calc(max(360px,40%) + 12px)}
.v-framed.v-editing.v-dock-shown:not(.v-present) .v-head{left:calc(max(340px,36%) + 12px)}
.v-app.v-framed.v-present .v-head{left:auto;right:16px}
.v-framed.v-editing:not(.v-present) .v-tools .v-btn-label{display:none}
.v-framed.v-editing:not(.v-present) .v-tools .v-btn:not(.v-icon-btn){width:30px;padding:0}
.v-framed.v-editing:has(.v-viewtabs[hidden]) .v-viewcard{top:60px;left:12px}
.v-framed .v-head>*{pointer-events:auto}
.v-framed .v-docbar{pointer-events:none;align-self:center;justify-content:center}
.v-framed .v-switch,.v-framed .v-tools{display:flex;align-items:center;gap:2px;padding:4px;background:var(--raise);border-radius:var(--r-l);box-shadow:var(--shadow2);min-width:0}
.v-framed .v-switch{flex:0 1 auto;overflow:hidden}
.v-framed .v-tools{flex:none;gap:4px}
.v-framed .v-switch .v-btn,.v-framed .v-tools .v-btn{height:30px}
.v-framed .v-switch .v-icon-btn,.v-framed .v-tools .v-icon-btn{width:30px}
.v-framed .v-tools .v-btn:not(.v-present-btn):not([aria-pressed=true]){border-color:transparent;background:transparent;color:var(--ink)}
.v-framed .v-tools .v-btn:not(.v-present-btn):hover{background:var(--hover)}
.v-framed .v-viewtabs{display:flex;align-items:center;gap:2px;min-width:0;overflow:hidden}
.v-framed .v-viewtabs[hidden]{display:none}
.v-viewtabs .v-tab{flex:0 1 auto;min-width:0;max-width:200px;height:30px;padding:0 10px;border:none;border-radius:var(--r-m);background:none;color:var(--muted);font-weight:510;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background-color var(--d-1) var(--ease),color var(--d-1) var(--ease)}
.v-viewtabs .v-tab:hover{background:var(--hover);color:var(--ink)}
.v-viewtabs .v-tab[aria-current=page]{background:var(--sunken);color:var(--ink);box-shadow:inset 0 0 0 1px var(--line)}
.v-viewtabs .v-tab-more{flex:none;color:var(--faint);font-weight:400}
.v-framed .v-viewcard{top:60px}
.v-framed:has(.v-viewtabs[hidden]) .v-viewcard{top:12px;left:62px;max-width:max(240px,calc(100% - 640px))}
.v-framed:has(.v-viewtabs[hidden]) .v-viewcard:has(.v-under:not(:empty)){max-width:max(240px,calc(100% - 340px))}
.v-framed .v-menu{z-index:8}
.v-framed .v-tools .v-dock-btn{position:relative}
.v-framed .v-tools .v-dock-btn .v-count{position:absolute;top:-5px;right:-5px;min-width:16px;height:16px;padding:0 4px;box-shadow:0 0 0 2px var(--panel)}
.v-framed .v-panel{top:60px}
.v-framed .v-plan-switch{top:64px}
.v-framed .v-read,.v-framed .v-ov,.v-framed .v-diffview,.v-framed .v-rm-pane{top:56px}
}
@container vdoc (max-width:1460px){
.v-framed.v-dock-shown .v-tools .v-btn-label{display:none}
.v-framed.v-dock-shown .v-tools .v-btn:not(.v-icon-btn){width:30px;padding:0}
}
@container vdoc (max-width:1100px){
.v-framed .v-tools .v-btn-label{display:none}
.v-framed .v-tools .v-btn:not(.v-icon-btn){width:30px;padding:0}
}
@container vdoc (max-width:720px){
.v-framed .v-viewtabs{display:none}
}
`;
