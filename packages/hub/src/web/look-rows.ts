/** Flat item rows (item-row.ts), the Showcases list (showcases-page.ts), and the approval page (approval-model.ts). */
import { PLAIN } from '@vantage/render';

/** The rows' styles. A showcase's frame is paper in every theme: its page declares itself light and paints no color of its own. */
export const ROWS_CSS = `
.sc-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:1px}
.sc-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:16px;padding:12px;border-radius:var(--r-m);transition:background-color var(--d-1) var(--ease)}
.sc-row:hover{background:var(--hover)}
.sc-open{display:flex;flex-direction:column;gap:3px;min-width:0;color:var(--ink);text-decoration:none}
.sc-open b{overflow-wrap:anywhere;font-weight:var(--w-medium);line-height:1.4;text-wrap:pretty}
.sc-open:hover b{text-decoration:underline}
.sc-line{color:var(--muted);font-size:var(--fs-s);line-height:1.5;text-wrap:pretty}
.sc-meta{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:4px 10px;color:var(--muted);font-size:var(--fs-s);line-height:20px;white-space:nowrap}
.sc-rel{font-family:var(--mono)}
.sc-asked{margin:0 0 4px}
.sc-asked h2{display:flex;align-items:center;gap:6px;margin:0 12px 4px;color:var(--ink2);font:600 var(--fs-s)/1.5 var(--font)}
.sc-asked h2 svg{color:var(--warn-ink)}
.sc-more{display:flex;gap:8px;margin:16px 12px 0}
.scv-acts{display:flex;gap:8px}
@media (max-width:640px){.scv>.phead{grid-template-columns:minmax(0,1fr)}.scv>.phead>.ptile{display:none}}
.scv-due{display:inline-block;margin:0 0 12px}
.scv-frame{display:block;width:100%;height:max(560px,calc(100dvh - 240px));border:1px solid var(--line);border-radius:var(--r-m);background:${PLAIN.paper};color-scheme:light}
.ib-list-flat{display:flex;flex-direction:column;gap:1px}
.ib-row{display:grid;grid-template-columns:16px minmax(0,1fr) auto;align-items:start;gap:12px;padding:10px 12px;border-radius:var(--r-m);color:var(--ink);text-decoration:none;transition:background-color var(--d-1) var(--ease)}
.ib-row:hover{background:var(--hover)}
.ib-row[aria-current]{background:var(--press)}
.ib-row>.ring{margin-top:2px}
.ib-key{font:var(--w-medium) var(--fs-s)/18px var(--mono);color:var(--muted);white-space:nowrap}
.ib-t{display:flex;flex-direction:column;gap:3px;min-width:0}
.ib-t b{overflow-wrap:anywhere;font-weight:var(--w-medium);line-height:1.4;text-wrap:pretty}
.ib-why{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;font-size:var(--fs-s);color:var(--muted)}
.ib-why>span+span::before{content:"·";margin-right:8px;color:var(--faint)}
.ib-why>.ib-key+span::before{content:none}
.ib-side{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-s);white-space:nowrap;line-height:20px}
.dec-row-rule{display:flex;flex-wrap:wrap;align-items:flex-start;gap:6px}
.dec-decline{display:contents}
.dec-decline>summary{list-style:none}
.dec-decline>summary::-webkit-details-marker{display:none}
.dec-decline[open]>summary{display:none}
.dec-decline>form{display:flex;flex:1 1 260px;gap:6px;min-width:0}
.dec-decline .field{flex:1 1 auto;min-width:0;width:auto;height:28px}
.ap-facts{display:grid;grid-template-columns:max-content 1fr;gap:8px 16px;margin:0;font-size:var(--fs-s)}
.ap-facts dt{color:var(--muted)}
.ap-facts dd{margin:0;color:var(--ink2);overflow-wrap:anywhere}
.ap-why{min-width:0;overflow-wrap:anywhere}
.ap-why pre{max-width:100%;overflow-x:auto;overflow-wrap:normal}
.ap-plan{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}
.ap-n{display:inline-flex;align-items:baseline;gap:5px;padding:3px 10px;border-radius:var(--r-pill);background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line);font-size:var(--fs-s);color:var(--muted)}
.ap-n b{font:var(--w-strong) var(--fs-m) var(--mono)}
.ap-n.add{background:var(--ok-bg);color:var(--ok-ink);box-shadow:inset 0 0 0 1px var(--ok-line)}
.ap-n.move{background:var(--warn-bg);color:var(--warn-ink);box-shadow:inset 0 0 0 1px var(--warn-line)}
.ap-n.gone{background:var(--bad-bg);color:var(--bad-ink);box-shadow:inset 0 0 0 1px var(--bad-line)}
.ap-where{display:inline-flex;align-items:center;margin-right:10px;padding:1px 9px;border-radius:var(--r-pill);box-shadow:inset 0 0 0 1px var(--line2);font:var(--w-strong) var(--fs-s)/1.6 var(--font);color:var(--ink2);vertical-align:1px}
.ap-where.live{color:var(--warn-ink);background:var(--warn-bg);box-shadow:inset 0 0 0 1px var(--warn-line)}
.ap-planned{display:flex;flex-direction:column;gap:16px;padding:18px 18px 0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);min-width:0}
.ap-say-all{margin:0;font:400 26px/1.15 var(--display);letter-spacing:-.005em;color:var(--ink);text-wrap:pretty;overflow-wrap:anywhere}
.ap-whyfor{margin:6px 0 0;font:var(--fs-m)/1.45 var(--font);color:var(--ink);overflow-wrap:anywhere}
.ap-det{display:block;font-size:var(--fs-s);line-height:1.45;color:var(--faint);overflow-wrap:anywhere}
.ap-row.edit{display:flex;align-items:center;gap:8px}
div.ap-row.edit{cursor:default}
.ap-row.edit>svg{flex:none}
details[open]>.ap-row.edit>svg{transform:rotate(90deg)}
.ap-under{margin:4px 0 0;font:var(--fs-s)/1.4 var(--mono);color:var(--faint);overflow-wrap:anywhere}
.ap-bar-w{display:flex;flex-direction:column;gap:6px;max-width:420px}
.ap-bar{display:flex;gap:3px;height:8px;overflow:hidden;border-radius:var(--r-pill)}
.ap-bar span{flex-basis:0;min-width:8px}
.ap-bar .gone{background:var(--bad-ink)}.ap-bar .move{background:var(--path-amber)}.ap-bar .edit{background:var(--accent)}.ap-bar .add{background:var(--ok-ink)}.ap-bar .in{background:var(--faint)}
.ap-key{display:flex;flex-wrap:wrap;gap:2px 14px;margin:0;font-size:var(--fs-s);color:var(--muted)}
.ap-key b{font-weight:var(--w-strong);color:var(--ink2)}
.ap-group{display:flex;flex-direction:column;gap:6px;min-width:0}
.ap-group h4{margin:0;font:var(--w-medium) var(--fs-m)/1.3 var(--font);color:var(--muted)}
.ap-group h4 span{margin-left:4px;color:var(--faint);font-variant-numeric:tabular-nums}
.ap-lines{list-style:none;margin:0;padding:0;border-radius:var(--r-m);background:var(--raise);box-shadow:inset 0 0 0 1px var(--line);overflow:hidden}
.ap-lines>li+li{border-top:1px solid var(--line)}
.ap-row{display:grid;grid-template-columns:24px minmax(0,1fr) auto;align-items:start;gap:10px;padding:9px 12px;cursor:pointer;list-style:none}
.ap-row::-webkit-details-marker{display:none}
.ap-row:hover{background:var(--hover)}
.ap-sign{display:grid;place-items:center;width:22px;height:22px;margin-top:3px;border-radius:var(--r-s);box-shadow:inset 0 0 0 1.5px currentColor;font:700 var(--fs-m)/1 var(--font)}
.ap-sign.gone{color:var(--bad-ink)}.ap-sign.move{color:var(--warn-ink)}.ap-sign.edit{color:var(--accent-ink)}.ap-sign.add{color:var(--ok-ink)}.ap-sign.in{color:var(--muted)}
.ap-say{min-width:0;font-size:var(--fs-l);line-height:2.05;color:var(--ink2)}
.ap-tag{margin-top:6px;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:var(--fs-s)/1.4 var(--mono);color:var(--faint)}
.ap-thing{display:inline-grid;grid-template-columns:16px minmax(0,auto);column-gap:6px;align-items:center;vertical-align:middle;max-width:100%;padding:1px 8px 1px 4px;border-radius:var(--r-s);background:var(--well);font-weight:var(--w-medium);line-height:1.55;color:var(--ink)}
.ap-thing.two{vertical-align:top;margin-top:2px}
.ap-ico{width:16px;height:16px}
.ap-tt{overflow-wrap:anywhere}
.ap-id{grid-column:2;padding-bottom:2px;font:400 var(--fs-xs)/1.4 var(--mono);color:var(--faint);overflow-wrap:anywhere}
.ap-id.un{font-family:var(--font);font-style:italic}
.ap-v{color:var(--ink)}.ap-t-gone{color:var(--bad-ink)}.ap-t-move{color:var(--warn-ink)}
.ap-q{font-size:var(--fs-m);color:var(--faint)}
.ap-was{font-family:var(--mono);color:var(--faint)}
.ap-wide{padding:1px 7px;border-radius:var(--r-pill);background:var(--warn-bg);color:var(--warn-ink);font-size:var(--fs-s);white-space:nowrap}
.ap-tf{font:var(--w-medium) var(--fs-m) var(--mono);color:var(--ink);overflow-wrap:anywhere}
.ap-open{display:flex;flex-direction:column;gap:6px;min-width:0;padding:0 12px 12px 46px}
.ap-addr{margin:0;font:var(--fs-s) var(--mono);color:var(--muted);overflow-wrap:anywhere}
.ap-code{margin:0;max-height:220px;overflow:auto;padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);font:400 var(--fs-xs)/1.6 var(--mono);color:var(--ink2);white-space:pre}
.ap-code .add{color:var(--ok-ink)}.ap-code .gone{color:var(--bad-ink)}.ap-code .edit{color:var(--accent-ink)}.ap-code .q{color:var(--faint)}
.ap-parts{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:4px}
.ap-parts li{padding:1px 6px;border-radius:var(--r-s);box-shadow:inset 0 0 0 1px var(--line);font:var(--fs-s) var(--mono);color:var(--ink2)}
.ap-parts li.gone{color:var(--bad-ink);box-shadow:inset 0 0 0 1px var(--bad-line)}
.ap-parts small{font-family:var(--font);color:var(--muted)}
.ap-more{display:flex;flex-direction:column;gap:6px}
.ap-more>summary{align-self:flex-start;display:flex;align-items:center;min-height:32px;padding:0 10px;border-radius:var(--r-m);cursor:pointer;list-style:none;font:var(--w-medium) var(--fs-m) var(--font);color:var(--accent-ink)}
.ap-more>summary::-webkit-details-marker{display:none}
.ap-more[open]>summary{display:none}
.ap-record{margin:0 -18px;padding:0 18px;border-top:1px solid var(--line)}
.ap-record>summary{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;padding:6px 0;box-sizing:border-box;min-height:44px;cursor:pointer;list-style:none;font-size:var(--fs-m);color:var(--muted)}
.ap-record>summary::-webkit-details-marker{display:none}
.ap-record>summary b{font-weight:var(--w-medium);color:var(--ink2);white-space:nowrap}
.ap-record>summary span{font-size:var(--fs-s);color:var(--faint)}
.ap-record[open]>summary svg{transform:rotate(90deg)}
.ap-record-b{padding-bottom:8px;min-width:0}
.ap-rec-facts{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 16px;margin:0 0 6px;font-size:var(--fs-s)}
.ap-rec-facts dt{color:var(--muted)}
.ap-rec-facts dd{margin:0;font:var(--fs-xs)/1.5 var(--mono);color:var(--ink2);overflow-wrap:anywhere}
.ap-page:has(>.sz){gap:14px}
.ap-page:has(>.sz) .phead{padding-bottom:0;border:0}
.ap-page:has(>.sz) .phead h1{font-size:26px}
.ap-page:has(>.sz) .pabove{flex-wrap:nowrap;overflow:visible}
.ap-page:has(>.sz) .pabove .ref{white-space:normal}
.ap-page:has(>.sz) .pabove>*{flex:0 1 auto}
.ap-page:has(>.sz) .ap-planned{gap:12px;padding-top:14px}
.ap-page:has(>.sz) .ap-say-all{font-size:21px}
@container main (max-width:599px){.ap-planned{padding:14px 12px 0}.ap-say-all{font-size:var(--fs-2xl)}.ap-row{grid-template-columns:22px minmax(0,1fr);gap:8px;padding:9px 10px}.ap-tag{display:none}.ap-open{padding:0 10px 10px}.ap-record{margin:0 -12px;padding:0 12px}.ap-rec-facts{grid-template-columns:minmax(0,1fr);gap:0}.ap-rec-facts dd{margin-bottom:6px}}
.ap-line{margin:0 0 6px}
.ap-block-t{margin:8px 0 4px;color:var(--muted);font-size:var(--fs-s)}
.ap-fold>summary{display:flex;align-items:center;gap:6px;min-height:44px;cursor:pointer;list-style:none;color:var(--accent-ink);font-size:var(--fs-m)}
.ap-fold>summary::-webkit-details-marker{display:none}
.ap-fold>summary small{color:var(--faint);font-size:var(--fs-s)}
.ap-fold[open]>summary svg{transform:rotate(90deg)}
.ap-body{min-width:0}
.ap-body pre{max-width:100%;overflow-x:auto;overflow-wrap:normal;padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line);font:400 var(--fs-s)/1.6 var(--mono)}
.ap-body pre code{padding:0;background:none;font:inherit;white-space:pre}
.ap-why h2{margin:0 0 6px;font:var(--w-medium) var(--fs-m) var(--font);color:var(--ink2)}
.ap-acts{display:flex;flex-wrap:wrap;align-items:flex-end;gap:12px}
.ap-act{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px;min-width:0}
.ap-in{display:flex;flex-direction:column;gap:4px;min-width:200px;flex:1 1 200px;font-size:var(--fs-s);color:var(--muted)}
.ap-check{flex-direction:row;align-items:center;min-width:0;flex:0 0 auto}
.ap-check input{accent-color:var(--accent)}
.ap-hint{flex-basis:100%;margin:0;font-size:var(--fs-s);color:var(--muted)}
.ap-page{contain:inline-size;width:100%;box-sizing:border-box;max-width:860px;margin:0 auto;display:flex;flex-direction:column;gap:22px;padding:22px clamp(20px,4vw,48px) 48px}
@media (max-width:760px){.ib-row{padding:12px}.ib-t b{font-size:var(--fs-l)}}
`;
