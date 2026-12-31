/** The controls an author has on the picture itself, and the dialog that says what names a box before it goes. */
export const HANDS_STYLES = `
.v-hands{position:absolute;inset:0;z-index:3;overflow:hidden;pointer-events:none}
.v-hands [hidden]{display:none}
.v-present .v-hands{display:none}
.v-hands-bar,.v-hands-say,.v-hands-form{position:absolute;pointer-events:auto;background:var(--raise);color:var(--ink);border:1px solid var(--line);border-radius:var(--r-l);box-shadow:var(--shadow2)}
.v-hands-bar{display:flex;gap:2px;padding:3px}
.v-hands-bar .v-btn{height:28px;white-space:nowrap}
.v-hands-say{max-width:min(320px,calc(100% - 16px));padding:7px 12px;font-size:var(--fs-s);line-height:1.45}
.v-hands-say.bad{background:var(--bad-bg);color:var(--bad-ink);border-color:transparent}
.v-hands-form{padding:6px;max-width:calc(100% - 16px)}
.v-hands-form.pair{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:6px;width:290px}
.v-hands-form .v-input{width:100%;height:32px;margin:0}
.v-hands-ends{grid-column:1/-1;padding:2px 4px 0;font-size:var(--fs-s);color:var(--muted);overflow-wrap:anywhere}
/* A link may go to any box, so the details step aside while one is drawn. */
.v-linking .v-panel,.v-app:has(.v-hands-form.pair) .v-panel{display:none}
/* One act at a time: the app's Comment button waits while a name or a link is being given. */
:root:has(.v-linking,.v-hands-form) .dcite{display:none}
.v-hands-knob{position:absolute;width:24px;height:24px;margin:-12px 0 0 -12px;padding:0;display:inline-flex;align-items:center;justify-content:center;pointer-events:auto;border:1px solid var(--accent);border-radius:var(--r-pill);background:var(--raise);color:var(--accent-ink);box-shadow:var(--shadow2);cursor:crosshair;touch-action:none}
.v-hands-knob:hover{background:var(--accent);color:var(--on-accent)}
.v-hands-knob .v-ico{width:14px;height:14px}
.v-hands-wire{position:absolute;inset:0;width:100%;height:100%;visibility:hidden}
.v-hands-wire.show{visibility:visible}
.v-hands-wire path{fill:none;stroke:var(--accent);stroke-width:2px;stroke-linecap:round}
.v-hands-aim{position:absolute;display:none;border-radius:var(--r-ml);box-shadow:0 0 0 3px var(--accent)}
.v-hands-aim.show{display:block}
.v-handling .v-tip{display:none}
.v-linking,.v-linking .v-stage svg .v-box{cursor:crosshair}
.v-linking .v-stage svg .dim{opacity:1}

.v-cited-dlg .v-dlg{max-width:520px}
.v-cited-dlg .v-dlg-body{padding:16px 22px 18px;display:flex;flex-direction:column;gap:16px}
.v-cited-dlg .v-dlg-foot{justify-content:flex-end}
.v-cited-wait,.v-cited-one{margin:0;font-size:var(--fs-m);color:var(--muted)}
.v-cited-one{color:var(--ink);font-weight:510;overflow-wrap:anywhere}
.v-cited h3,.v-cited-pick legend{margin:0 0 6px;padding:0;font-size:var(--fs-s);font-weight:590;color:var(--muted)}
.v-cited ul{list-style:none;margin:0;padding:0}
.v-cited li{display:flex;flex-wrap:wrap;gap:0 10px;align-items:baseline;padding:5px 0;border-top:1px solid var(--line);font-size:var(--fs-m);overflow-wrap:anywhere}
.v-cited li small{font-size:var(--fs-s);color:var(--muted)}
.v-cited-pick{border:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px;min-width:0}
.v-cited-pick label{display:flex;gap:10px;align-items:baseline;padding:5px 0;font-size:var(--fs-m);cursor:pointer;overflow-wrap:anywhere}
@media (pointer:coarse){.v-hands-bar .v-btn{height:40px}}
`;
