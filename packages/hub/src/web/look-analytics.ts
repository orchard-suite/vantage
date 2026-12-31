/** The Analytics tab (analytics-page.ts): tiles, a week of items shipped a day, claim to shipped by size, and the breakdowns. It reuses the Runs tab's bar, boxes, and tables. */
import { HATCH } from './look-panel.ts';

export const ANALYTICS_CSS = `
.an-tiles{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}
.an-tiles .an-tile{position:relative;padding:8px 36px 8px 10px;border-radius:var(--r-m);background:var(--sunken)}
.an-pin{position:absolute;top:4px;right:4px;color:var(--muted)}
.an-tiles b{display:block;font-size:var(--fs-l)}
.an-tiles span{display:block;color:var(--muted);font-size:var(--fs-xs)}
.an-tiles em{font-style:normal;font-size:var(--fs-xs);color:var(--ok-ink)}
.an-tiles em.down{color:var(--warn-ink)}
.fr-tiles{margin:0 0 14px}
.fr-turned{color:var(--warn-ink)}
.fr-three{grid-template-columns:repeat(3,minmax(0,1fr))}
.fr-three>div{padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.fr-tiles .fr-bad{color:var(--bad-ink)}
.fr-dim{color:var(--muted)}
.fr-tune{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid var(--line);font-size:var(--fs-s)}
.fr-tune:last-child{border-bottom:0;padding-bottom:0}
.fr-tune span{color:var(--muted)}
.fr-tune .btn{white-space:nowrap}
.fr-knob{padding:1px 6px;border:1px solid var(--line);border-radius:var(--r-s);font-size:var(--fs-xs);white-space:nowrap}
.fr-scroll{overflow-x:auto}
.fr-scroll .run-items td:first-child{white-space:normal}
.fr-scroll .run-items td.n,.fr-scroll .run-items th.n{white-space:nowrap;padding-left:10px}
.fr-run{display:flex;align-items:center;justify-content:space-between;gap:8px;white-space:nowrap}
.fr-latest{margin:10px 0 0;font-size:var(--fs-s)}
td .fr-latest{margin:0}
.fr-latest summary{cursor:pointer;color:var(--muted)}
.an-grid{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:0 14px}
.an-grid>.runs-box{min-width:0;overflow-x:auto}
.an-cols{display:flex;align-items:flex-end;gap:6px;height:120px;border-bottom:1px solid var(--line)}
.an-cols div{flex:1;height:100%;display:flex;flex-direction:column-reverse;gap:1px}
.an-cols i{display:block;border-radius:var(--r-xs) var(--r-xs) 0 0}
.an-days{display:flex;gap:6px;font-size:var(--fs-xs);color:var(--muted)}
.an-days span{flex:1;text-align:center}
.an-legend{margin:6px 0 0;font-size:var(--fs-xs);color:var(--muted)}
.an-legend i{display:inline-block;width:9px;height:9px;border-radius:var(--r-xs);margin:0 4px 0 10px;vertical-align:-1px}
.an-legend i:first-child{margin-left:0}
.an-cols .c1,.an-legend .c1{background:var(--accent)}
.an-cols .c2,.an-legend .c2{background:var(--art-blue)}
.an-cols .c3,.an-legend .c3{background:var(--art-coral)}
.an-cols .c4,.an-legend .c4{background:var(--art-amber)}
.an-hb{display:grid;grid-template-columns:48px minmax(0,1fr) 72px;align-items:center;gap:6px;margin:5px 0;font-size:var(--fs-s)}
.an-hb .t{height:12px;border-radius:var(--r-xs);background:var(--sunken);position:relative}
.an-hb .t i{position:absolute;left:0;top:0;bottom:0;border-radius:var(--r-xs);background:var(--art-blue)}
.an-table td.n,.an-table th.n{text-align:right;font-variant-numeric:tabular-nums}
.an-table tr.an-over td{color:var(--warn-ink)}
.runs-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 12px}
.runs-bar .sp{flex:1}
.runs-bar .when{font-weight:590}
.runs-box{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);padding:14px 16px;margin:0 0 14px}
.runs-box h2{margin:0 0 10px;font-size:var(--fs-s);font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.runs-note{margin:8px 0 0;color:var(--muted);font-size:var(--fs-s)}
.runs-empty{margin:0;color:var(--muted)}
.run-items{width:100%;border-collapse:collapse}
.run-items th,.run-items td{padding:6px 6px 6px 0;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
.run-items th{color:var(--muted);font-size:var(--fs-xs);font-weight:510}
.run-items td:first-child{white-space:nowrap}
.run-items.an-words td:first-child{white-space:normal;overflow-wrap:anywhere}
.run-sec{margin:14px 0 6px;font-size:var(--fs-xs);font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.an-cost h2{margin-bottom:4px;font-size:var(--fs-m);letter-spacing:normal;text-transform:none;color:var(--ink)}
.an-cost h3{margin:0 0 6px;font-size:var(--fs-m);font-weight:590}
.an-cost .big{margin:0;font-size:32px;font-weight:590;line-height:1.1;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.an-cost .line{margin:8px 0 10px;color:var(--ink2);font-size:var(--fs-l)}
.an-cost .foot{margin:12px 0 0;color:var(--muted);font-size:var(--fs-s)}
.an-cost .building{background:var(--path-blue)}
.an-cost .talking{background:var(--path-orange)}
.an-cost .unreported{color:var(--path-slate);${HATCH}}
.an-key{display:flex;gap:16px;margin:0 0 10px;color:var(--ink2);font-size:var(--fs-s)}
.an-key i{display:inline-block;width:10px;height:10px;border-radius:var(--r-xs);margin-right:6px}
.an-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:18px;margin-top:14px}
.an-two>div{min-width:0}
.an-plot{position:relative;height:142px;margin:16px 0 0 50px}
.an-plot .tick{position:absolute;left:0;right:0;border-top:1px solid var(--line)}
.an-plot .tick span{position:absolute;right:calc(100% + 8px);top:0;transform:translateY(-50%);color:var(--muted);font-size:var(--fs-xs)}
.an-plot .cols,.an-axis{position:absolute;inset:0;display:flex}
.an-plot .cols>div{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:2px}
.an-plot .cols>div:hover{background:var(--hover)}
.an-plot .cols i{display:block;width:62%;max-width:24px;min-height:1px}
.an-plot .cols i:first-child{border-radius:var(--r-xs) var(--r-xs) 0 0}
.an-axis{position:static;margin:5px 0 0 50px;color:var(--muted);font-size:var(--fs-xs)}
.an-axis span{flex:1;min-width:0;display:flex;justify-content:center;white-space:nowrap}
.an-rows{display:grid;gap:8px}
.an-rows>div{display:grid;grid-template-columns:minmax(0,120px) minmax(0,1fr) auto;gap:10px;align-items:center;font-size:var(--fs-m)}
.an-rows span{overflow-wrap:anywhere}
.an-rows b{min-width:44px;text-align:right;font-weight:560;font-variant-numeric:tabular-nums}
.an-rows .t{display:flex;gap:2px;height:14px}
.an-rows .t i{min-width:2px}
.an-rows .t i:last-child{border-radius:0 var(--r-xs) var(--r-xs) 0}
@container main (max-width:720px){.an-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.an-pin{min-width:44px;min-height:44px;top:0;right:0}.an-tiles .an-tile{padding-right:48px}.an-grid{grid-template-columns:minmax(0,1fr)}.an-table .hide-s{display:none}.fr-tune{flex-direction:column;align-items:flex-start}}
`;
