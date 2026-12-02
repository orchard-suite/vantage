/** Flat item rows (item-row.ts) and the approval page (approval-page.ts). */
export const ROWS_CSS = `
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
.ap-facts dd{margin:0;color:var(--ink2)}
.ap-why{min-width:0;overflow-wrap:anywhere}
.ap-why pre{max-width:100%;overflow-x:auto;overflow-wrap:normal}
.ap-why h2{margin:0 0 6px;font:var(--w-medium) var(--fs-m) var(--font);color:var(--ink2)}
.ap-acts{display:flex;flex-wrap:wrap;align-items:flex-end;gap:12px}
.ap-act{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px;min-width:0}
.ap-in{display:flex;flex-direction:column;gap:4px;min-width:200px;flex:1 1 200px;font-size:var(--fs-s);color:var(--muted)}
.ap-check{flex-direction:row;align-items:center;min-width:0;flex:0 0 auto}
.ap-hint{flex-basis:100%;margin:0;font-size:var(--fs-s);color:var(--muted)}
.ap-page{contain:inline-size;width:100%;box-sizing:border-box;max-width:860px;margin:0 auto;display:flex;flex-direction:column;gap:22px;padding:22px clamp(20px,4vw,48px) 48px}
@media (max-width:760px){.ib-row{padding:12px}.ib-t b{font-size:var(--fs-l)}}
`;
