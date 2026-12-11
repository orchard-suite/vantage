/** The Sprout room's own parts (VAN-5048 point 4): the tabs, the settings form, and the stack of instruction layers. */
export const SPROUT_ROOM_CSS = `
.spr .vtabs-at{margin:4px 0 14px}
.spf{display:flex;flex-direction:column;gap:14px}
.spf fieldset{margin:0;border:0;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);padding:12px 16px 14px;display:flex;flex-direction:column;gap:10px;min-width:0}
.spf legend{float:left;width:100%;padding:0;margin:0 0 2px;font:var(--w-strong) var(--fs-m)/1.3 var(--font)}
.spf-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}
.spf-field{display:flex;flex-direction:column;gap:4px;font-size:var(--fs-s);color:var(--ink2);min-width:0}
.spf-field small{color:var(--muted);font-size:var(--fs-xs)}
.spf-field textarea{font:var(--fs-s)/1.5 var(--mono);resize:vertical}
.spf-short{max-width:140px}
.spf-shipped{display:flex;flex-direction:column;gap:6px;font-size:var(--fs-s);color:var(--ink2)}
.spf-shipped pre{margin:0;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--bg);font:var(--fs-s)/1.5 var(--mono);white-space:pre-wrap;max-height:260px;overflow:auto}
.spf-shipped-acts{display:flex;gap:10px;align-items:center}
.spf-shipped-acts small{flex:1;color:var(--muted);font-size:var(--fs-xs)}
.spf-check{display:flex;gap:10px;align-items:flex-start;font-size:var(--fs-s)}
.spf-check span{display:flex;flex-direction:column}
.spf-check small{color:var(--muted);font-size:var(--fs-xs)}
.spf-teams{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:var(--fs-s);color:var(--ink2)}
.spf-teams>span{width:100%}
.spf-chip{display:inline-flex;gap:6px;align-items:center;padding:4px 10px;border:1px solid var(--line2);border-radius:var(--r-pill)}
.spf-kept{margin:0;color:var(--muted);font-size:var(--fs-s)}
.spr-raw{margin-top:14px}
.spr-raw summary{cursor:pointer;color:var(--ink2);font-size:var(--fs-s);margin-bottom:8px}
.spr-stack{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.spr-layer{display:grid;grid-template-columns:minmax(200px,1.3fr) minmax(160px,1fr) minmax(200px,1.4fr);gap:12px;align-items:center;padding:10px 16px;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);font-size:var(--fs-s)}
.spr-layer.good{box-shadow:var(--shadow),inset 3px 0 0 var(--ok-ink)}
.spr-layer.bad{box-shadow:var(--shadow),inset 3px 0 0 var(--bad-ink)}
.spr-layer.info{box-shadow:var(--shadow),inset 3px 0 0 var(--accent)}
.spr-layer-name{display:flex;flex-direction:column;min-width:0}
.spr-layer-name b a{color:inherit}
.spr-layer-name small,.spr-layer-ver{color:var(--muted);font-size:var(--fs-xs)}
.spr-layer.bad .spr-layer-check{color:var(--bad-ink)}
.spr-layer.good .spr-layer-check{color:var(--ok-ink)}
@container main (max-width:900px){
  .spr-layer{grid-template-columns:minmax(0,1fr)}
}
`;
