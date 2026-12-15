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
.sc-more{display:flex;gap:8px;margin:16px 12px 0}
.scv-acts{display:flex;gap:8px}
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
.ap-head{display:flex;flex-direction:column;gap:4px}
.ap-head h1{overflow-wrap:anywhere;margin:0;font:var(--w-strong) var(--fs-2xl)/1.25 var(--font);letter-spacing:var(--tight)}
.ap-out{margin-left:auto;display:inline-flex;align-items:center;gap:4px;color:var(--accent-ink);text-decoration:none}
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
.ap-planned{display:flex;flex-direction:column;gap:10px;margin:0 0 12px}
.ap-say{margin:0;font:var(--w-medium) var(--fs-xl)/1.4 var(--font);color:var(--ink)}
.ap-say b{font-family:var(--mono)}
.ap-t-gone{color:var(--bad-ink)}.ap-t-move{color:var(--warn-ink)}.ap-t-edit{color:var(--accent-ink)}.ap-t-add{color:var(--ok-ink)}.ap-t-in{color:var(--muted)}
.ap-bar{display:flex;gap:3px;height:8px;max-width:480px;overflow:hidden;border-radius:var(--r-pill)}
.ap-bar span{flex-basis:0;min-width:8px}
.ap-bar .gone{background:var(--bad-ink)}.ap-bar .move{background:var(--warn-ink)}.ap-bar .edit{background:var(--accent)}.ap-bar .add{background:var(--ok-ink)}.ap-bar .in{background:var(--faint)}
.ap-group{display:flex;flex-direction:column;gap:6px;padding-top:10px;border-top:1px solid var(--line)}
.ap-group h3{display:flex;align-items:center;gap:8px;margin:0;font:var(--w-medium) var(--fs-m) var(--font);color:var(--ink)}
.ap-group h3 b{font-family:var(--mono)}
.ap-kinds{display:flex;flex-wrap:wrap;gap:4px 12px;margin:0;font:var(--fs-s) var(--mono);color:var(--muted)}
.ap-kinds b{color:var(--ink2);font-weight:var(--w-medium)}
.ap-things{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.ap-thing{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;padding:5px 0;border-bottom:1px solid var(--line);min-width:0;overflow-wrap:anywhere}
.ap-thing:last-child{border-bottom:0}
.ap-thing b{font:var(--w-medium) var(--fs-s) var(--mono);color:var(--ink)}
.ap-thing small{font:var(--fs-s) var(--mono);color:var(--faint)}
.ap-sign{padding:1px 6px;border-radius:var(--r-s);font-size:var(--fs-s);font-weight:var(--w-medium);background:var(--panel);color:var(--muted);box-shadow:inset 0 0 0 1px var(--line)}
.ap-sign.gone{background:var(--bad-bg);color:var(--bad-ink);box-shadow:inset 0 0 0 1px var(--bad-line)}
.ap-sign.move{background:var(--warn-bg);color:var(--warn-ink);box-shadow:inset 0 0 0 1px var(--warn-line)}
.ap-sign.edit{background:var(--accent-soft);color:var(--accent-ink)}
.ap-sign.add{background:var(--ok-bg);color:var(--ok-ink);box-shadow:inset 0 0 0 1px var(--ok-line)}
.ap-parts{flex-basis:100%;list-style:none;margin:2px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:4px}
.ap-parts li{padding:1px 6px;border-radius:var(--r-s);box-shadow:inset 0 0 0 1px var(--line);font:var(--fs-s) var(--mono);color:var(--ink2)}
.ap-parts li.gone{color:var(--bad-ink);box-shadow:inset 0 0 0 1px var(--bad-line)}
.ap-parts small{font-family:var(--font);color:var(--muted)}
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
