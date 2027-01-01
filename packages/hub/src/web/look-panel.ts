/**
 * The look of a panel and what it sits among (VAN-5072): a panel is a
 * raised card like an instrument, with its title, a line under it, and
 * its rows, number, or chart; a chart's tip floats over it and its legend
 * is text under it. A section is a heading across the board that folds.
 * The bar of filters (a range and the dashboard's choices) sits on the
 * page's header line (VAN-5067). Every color is a token.
 */
/** The stripes of a part known by its size alone, in the color its element wears. */
export const HATCH = 'background:repeating-linear-gradient(135deg,currentColor 0 3px,transparent 3px 6px);box-shadow:inset 0 0 0 1px currentColor';

export const PANEL_CSS = `:root{--oui-font:var(--font);--oui-mono:var(--mono);--oui-font-size:var(--fs-s);--oui-small:var(--fs-xs);--oui-radius:var(--r-m);--oui-bg:var(--raise);--oui-head-bg:var(--sunken);--oui-hover:var(--hover);--oui-selected:var(--accent-soft);--oui-line:var(--line);--oui-rule:var(--line2);--oui-border:var(--line);--oui-text:var(--ink2);--oui-text-strong:var(--ink);--oui-text-head:var(--muted);--oui-text-muted:var(--muted);--oui-text-faint:var(--faint);--oui-accent:var(--accent);--oui-danger:var(--bad-ink);--oui-shade:var(--shadow);--oui-pop-bg:var(--panel);--oui-pop-border:var(--line2);--oui-pop-hover:var(--hover);--oui-pop-on:var(--accent-soft)}
.pn-grid{margin-top:8px;max-height:480px;display:flex;flex-direction:column;min-height:0}
.pn-grid>*{min-height:0}
.pn-grid .pn-light{white-space:nowrap}
.pn-chips{display:flex;flex-direction:column;gap:6px;margin-top:10px}
.pn-chip-row{display:grid;grid-template-columns:minmax(80px,140px) 1fr;align-items:center;gap:8px;font-size:var(--fs-xs);color:var(--muted)}

.pn{display:flex;flex-direction:column;gap:10px;min-width:0;padding:12px 16px 16px;border-radius:var(--r-l);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line)}
.pn .wg-h{margin:-4px -4px 0 0}
.db-cell .pn .wg-h{flex-wrap:wrap}
.pn .wg-hint{white-space:nowrap}
.pn-range{cursor:default}
.pn-range.own{display:inline-flex;align-items:center;gap:5px;color:var(--health-risk)}
.pn-range.own::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor}
.wg-h.sub{row-gap:2px}
.wg-sub{flex-basis:100%;order:9;margin:0;font-size:var(--fs-s);line-height:1.4;color:var(--muted);text-transform:none;letter-spacing:0}
.pn-why{margin:0;font-size:var(--fs-m);color:var(--muted)}
.pn-table{overflow:auto;max-height:420px;margin:0 -4px}
.pn-table.wide{max-height:520px}
.pn-table table{width:100%;border-collapse:collapse;font-size:var(--fs-m);font-variant-numeric:tabular-nums}
.pn-table.wide table{width:max-content;min-width:100%}
.pn-table th{position:sticky;top:0;z-index:1;padding:6px 10px;background:var(--raise);border-bottom:1px solid var(--line2);font:var(--w-medium) var(--fs-xs)/1.2 var(--font);text-align:left;color:var(--muted);white-space:nowrap}
.pn-table td{padding:6px 10px;border-bottom:1px solid var(--line);color:var(--ink);white-space:nowrap;max-width:360px;overflow:hidden;text-overflow:ellipsis}
.pn-table .n{text-align:right}
.pn-table a{color:var(--accent-ink);text-decoration:none}
.pn-table a:hover{text-decoration:underline}
.pn-trend{display:inline-flex;align-items:center;gap:8px}
.pn-light{display:inline-flex;align-items:center;gap:6px}
.pn-light::before{content:'';width:8px;height:8px;border-radius:50%;background:var(--muted)}
.pn-light.ok::before{background:var(--health-ok)}.pn-light.look::before{background:var(--health-risk)}.pn-light.off::before{background:var(--health-off)}.pn-light.info::before{background:var(--sev-low)}
.pn-list{display:flex;flex-direction:column;margin:0;padding:0;list-style:none;font-size:var(--fs-m)}
.pn-list li{display:flex;align-items:center;gap:10px;min-height:32px;border-bottom:1px solid var(--line)}
.pn-list li:last-child{border-bottom:0}
.pn-list li>a,.pn-list li>span{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink);text-decoration:none}
.pn-list li>a:hover{color:var(--accent-ink)}
.pn-list em{flex:none;font-style:normal;color:var(--muted);font-variant-numeric:tabular-nums}
.pn-stat{display:flex;flex-direction:column;gap:6px}
.pn-n{font:400 44px/1 var(--display);letter-spacing:-.01em;color:var(--ink);font-variant-numeric:lining-nums}
.pn-stat.ok .pn-n{color:var(--health-ok)}.pn-stat.look .pn-n{color:var(--health-risk)}.pn-stat.off .pn-n{color:var(--health-off)}.pn-stat.info .pn-n{color:var(--sev-low)}
.pn-nrow{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px}
.pn-delta{font-size:var(--fs-s);color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.pn-line{font-size:var(--fs-s);line-height:1.6;color:var(--ink2);white-space:pre-line}
.pn i.pn-hatch{${HATCH}}
.pn-foot{margin:8px 0 0;font-size:var(--fs-s);color:var(--muted)}
.pn-m{display:flex;flex-direction:column;container:meters/inline-size;font-size:var(--fs-m);font-variant-numeric:tabular-nums}
.pn-m-row{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1.6fr) 64px 108px;align-items:center;gap:12px;width:100%;min-height:36px;padding:6px 4px;border:0;border-bottom:1px solid var(--line);background:none;font:inherit;color:var(--ink);text-align:left}
.pn-m-row:last-child{border-bottom:0}
.pn-m-row.head{min-height:0;font-size:var(--fs-xs);color:var(--muted);border-bottom-color:var(--line2)}
.pn-m-row.inner{padding-left:24px}
.pn-m-row.total{font-weight:var(--w-medium)}
button.pn-m-row{cursor:pointer}
.pn-m-row:not(.head,.total):hover{background:var(--hover)}
.pn-m-name{display:flex;align-items:center;gap:8px;min-width:0}
.pn-m-chev{flex:none;width:6px;height:6px;border-right:1.5px solid var(--muted);border-bottom:1.5px solid var(--muted);transform:rotate(-45deg)}
[aria-expanded=true]>.pn-m-name>.pn-m-chev{transform:rotate(45deg) translate(-1px,-1px)}
.pn-m-bar{height:10px;overflow:hidden;border-radius:0 var(--r-xs) var(--r-xs) 0}
.pn-m.limited .pn-m-bar{background:var(--sunken)}
.pn-m-bar i{display:block;height:100%;border-radius:inherit;color:var(--path-slate);background:var(--path-blue)}
.pn-m-says{font-size:var(--fs-s);color:var(--muted)}
.pn-m-n,.pn-m-by{text-align:right}
.pn-m-row:not(.head) .pn-m-by{color:var(--muted);white-space:nowrap}
@container meters (max-width:480px){.pn-m-row{grid-template-columns:minmax(0,1.2fr) minmax(0,.8fr) 58px}.pn-m-by{display:none}}
.pn-share{display:flex;flex-direction:column;gap:12px;padding-top:6px;font-size:var(--fs-m);font-variant-numeric:tabular-nums}
.pn-share-bar{display:flex;gap:2px;height:16px;overflow:hidden;border-radius:var(--r-xs);background:var(--sunken)}
.pn-share-bar i{flex:1 1 0;min-width:2px}
.pn-share ul{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none;color:var(--ink)}
.pn-share li>i{margin-right:6px;vertical-align:-2px}
.pn-share b{font-weight:var(--w-medium)}
.pn-cap{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;font-size:var(--fs-s);color:var(--muted)}
.pn-cap .pn-light{color:var(--ink2)}
.pn-head-n{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:16px 20px}
.pn-head-n .pn-n{font-size:36px}
.pn-tl{display:inline-flex;align-items:center;gap:8px}
.pn-gauge{display:flex;flex-direction:column;align-items:center;gap:4px}
.pn-note{font-size:var(--fs-m);line-height:1.55;color:var(--ink)}
.ch{position:relative;display:flex;flex-direction:column;gap:8px;min-width:0}
.ch-scene{position:relative;line-height:0}
.ch-scene svg{display:block;max-width:100%;height:auto;overflow:visible}
.ch-scene text{font-family:var(--font);font-variant-numeric:tabular-nums}
.ch-at{stroke:var(--line2);stroke-width:1;pointer-events:none}
.ch-tip{position:absolute;z-index:5;display:flex;flex-direction:column;gap:3px;min-width:140px;max-width:260px;padding:8px 10px;border-radius:var(--r-m);background:var(--raise);box-shadow:var(--shadow3);font-size:var(--fs-s);line-height:1.3;color:var(--ink);pointer-events:none}
.ch-tip b{font-weight:var(--w-medium);margin-bottom:2px}
.ch-tip span{display:flex;align-items:center;gap:6px;white-space:nowrap}
.ch-tip em{margin-left:auto;padding-left:12px;font-style:normal;font-variant-numeric:tabular-nums}
.ch-sw{flex:none;display:inline-block;width:14px;height:14px;border-radius:var(--r-xs);font:700 10px/14px var(--font);text-align:center;color:var(--on-fill)}
.ch-legend{display:flex;flex-wrap:wrap;gap:4px 14px;margin:0;padding:0;list-style:none;font-size:var(--fs-s);color:var(--ink2)}
.ch-legend li{display:inline-flex;align-items:center;gap:6px}
.ch-legend em{font-style:normal;color:var(--muted)}
.db-sec{display:flex;flex-direction:column;gap:2px;margin:10px 0 -4px;padding-top:12px;border-top:1px solid var(--line)}
.db-sec-t{display:inline-flex;align-items:center;gap:8px;align-self:flex-start;padding:0;border:0;background:none;color:var(--ink);cursor:pointer}
.db-sec-t h2{margin:0;font:400 var(--fs-xl)/1.2 var(--display)}
.db-sec-chev{width:7px;height:7px;border-right:1.5px solid var(--muted);border-bottom:1.5px solid var(--muted);transform:rotate(45deg) translate(-2px,-2px)}
.db-sec.folded .db-sec-chev{transform:rotate(-45deg)}
.db-sec p{margin:0 0 0 15px;font-size:var(--fs-s);color:var(--muted)}
.db-sec-ed{display:inline-flex;gap:2px;margin-left:15px}
.db-bar{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;margin-left:auto}
.db-bar+.db-acts{margin-left:0}
.db-bar .field{width:auto}
.db-bar select{height:30px}
.db-var{position:relative}
.db-var>summary{list-style:none}
.db-var>summary::-webkit-details-marker{display:none}
.db-var-menu{position:absolute;right:0;top:calc(100% + 6px);z-index:30;display:flex;flex-direction:column;gap:8px;width:min(320px,calc(100vw - 32px));max-height:360px;padding:10px;border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow3)}
.db-var-menu ul{display:flex;flex-direction:column;margin:0;padding:0;list-style:none;overflow:auto}
.db-var-menu label{display:flex;align-items:center;gap:8px;min-height:30px;font-size:var(--fs-m);color:var(--ink)}
.db-width{display:inline-flex;gap:2px}
.db-board{display:flex;flex-direction:column;gap:16px;min-width:0}
.db-sec-row{display:flex;flex-wrap:wrap;align-items:flex-end;gap:4px 8px}
.db-sec-row>.db-sec{flex:1 1 auto;margin:0}
.pb{display:flex;flex-direction:column;gap:12px;padding:14px 16px 16px;border-radius:var(--r-l);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line)}
.pb-h{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
.pb-h h2{margin:0;font:400 var(--fs-xl)/1.2 var(--display);color:var(--ink)}
.pb-g{flex:1 1 auto}
.pb-tabs{display:inline-flex;gap:2px;padding:2px;border-radius:var(--r-m);background:var(--sunken)}
.pb-tabs button{height:28px;padding:0 12px;border:0;border-radius:var(--r-s);background:none;font-size:var(--fs-m);color:var(--muted);cursor:pointer}
.pb-tabs button[aria-selected=true]{background:var(--raise);color:var(--ink);box-shadow:var(--shadow)}
.pb-tabs button:disabled{opacity:.45;cursor:default}
.pb-body{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:16px;align-items:start}
.pb-form{min-width:0}
.pb-step{display:flex;flex-direction:column;gap:12px}
.pb-f{display:flex;flex-direction:column;gap:4px;min-width:0;font-size:var(--fs-s);color:var(--muted)}
.pb-f .field{width:100%;max-width:none}
.pb-f.pb-inline{flex-direction:row;align-items:center;gap:6px;align-self:flex-end;min-height:32px;color:var(--ink)}
.pb-narrow{max-width:180px}
.pb-row{display:flex;flex-wrap:wrap;gap:8px 12px}
.pb-row>.pb-f{flex:1 1 140px}
.pb-code{font:var(--fs-s)/1.5 var(--mono);white-space:pre}
.pb-means{display:flex;flex-direction:column;gap:6px;margin:0;padding:0;list-style:none;color:var(--ink)}
.pb-means label{display:flex;align-items:center;gap:8px}
.pb-means label>span{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pb-means .field{flex:none;width:150px}
.pb-wait{margin:0;font-size:var(--fs-s);color:var(--muted)}
.pb-kinds{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}
.pb-kind{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:8px 10px;border:0;border-radius:var(--r-m);background:var(--panel);box-shadow:inset 0 0 0 1px var(--line);text-align:left;cursor:pointer}
.pb-kind b{font-weight:var(--w-medium);font-size:var(--fs-m);color:var(--ink)}
.pb-kind span{font-size:var(--fs-xs);line-height:1.35;color:var(--muted)}
.pb-kind[aria-checked=true]{box-shadow:inset 0 0 0 1.5px var(--accent)}
.pb-shows{display:flex;flex-wrap:wrap;gap:4px}
.pb-show{height:28px;padding:0 10px;border:0;border-radius:var(--r-pill);background:var(--panel);box-shadow:inset 0 0 0 1px var(--line);font-size:var(--fs-s);color:var(--ink2);cursor:pointer}
.pb-show[aria-checked=true]{background:var(--accent);box-shadow:none;color:var(--on-accent)}
.pb-checks{display:flex;flex-direction:column;max-height:200px;margin:0;padding:0;list-style:none;overflow:auto}
.pb-checks.pb-cols{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));max-height:180px}
.pb-checks label{display:flex;align-items:center;gap:6px;min-height:28px;font-size:var(--fs-m);color:var(--ink)}
.pb-preview{position:sticky;top:calc(var(--topbar) + 12px);min-width:0}
@container main (max-width:899px){
.pb-body{grid-template-columns:minmax(0,1fr)}
.pb-preview{position:static}
}
@container main (max-width:639px){
.db-bar select{height:40px}
.pn-n{font-size:36px}
}
`;
