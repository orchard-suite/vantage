/** One item's page (item-page.ts): its status, its warning, and its forecast's dates. */
export const ITEM_CSS = `
.item-status{display:flex;gap:12px;align-items:flex-start;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.item-status .dot{flex:none;width:10px;height:10px;margin-top:6px;border-radius:var(--r-pill);background:var(--faint)}
.item-status.in-progress .dot{background:var(--warn-ink)}
.item-status.done .dot{background:var(--ok-ink)}
.item-status b{font-size:var(--fs-xl)}
.item-status .since{color:var(--muted)}
.item-status p{margin:4px 0 0;color:var(--muted)}
.item-wait{padding:12px 16px;border-radius:var(--r-l);background:var(--warn-bg);color:var(--warn-ink);line-height:1.45}
.item-wait b{display:block;margin-bottom:2px}
.item-wait a{color:inherit}
.item-sec h2,.work-standing h2{margin:0 0 8px;font-size:var(--fs-s);font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.item-when .tiles{display:flex;flex-wrap:wrap;gap:10px}
.item-when .tiles div{flex:1 1 150px;padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.item-when small{display:block;color:var(--muted);font-size:var(--fs-s)}
.item-when strong{font-size:var(--fs-xl)}
.item-sec .dec-meta div{flex-basis:140px}
.item-when p{margin:8px 0 0;color:var(--muted);font-size:var(--fs-m)}
.item-progress{display:flex;align-items:center;gap:10px;margin:0 0 10px;color:var(--muted);font-size:var(--fs-s)}
.item-progress progress{flex:1 1 auto;max-width:320px;height:6px;border:0;border-radius:var(--r-pill);background:var(--line);overflow:hidden;appearance:none}
.item-progress progress::-webkit-progress-bar{background:var(--line);border-radius:var(--r-pill)}
.item-progress progress::-webkit-progress-value{background:var(--ok-ink);border-radius:var(--r-pill)}
.item-progress progress::-moz-progress-bar{background:var(--ok-ink);border-radius:var(--r-pill)}
.item-parts{list-style:none;margin:0 0 10px;padding:0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.item-parts li{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;padding:8px 12px;border-top:1px solid var(--line)}
.item-parts li:first-child{border-top:0}
.item-parts .dot{flex:none;width:8px;height:8px;border-radius:var(--r-pill);background:var(--faint)}
.item-parts li.in-progress .dot{background:var(--warn-ink)}
.item-parts li.done .dot{background:var(--ok-ink)}
.item-parts .k{font-family:var(--mono);font-size:var(--fs-s)}
.item-parts .t{flex:1 1 220px;min-width:0}
.item-parts .m{color:var(--muted);font-size:var(--fs-s)}
.item-parts .m.sets{color:var(--warn-ink)}
.work-part{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.work-part .field{height:30px;min-width:min(200px,100%)}
.item-links{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px 18px}
.item-links h3{margin:0 0 4px;font-size:var(--fs-s);font-weight:600;color:var(--muted)}
.item-links ul{list-style:none;margin:0;padding:0}
.item-links li{margin:2px 0;overflow-wrap:anywhere}
.item-links .t{color:var(--muted)}
`;
