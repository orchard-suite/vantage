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
`;
