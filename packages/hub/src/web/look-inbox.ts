/** The Inbox (inbox.ts): the list and the pane beside it, each scrolling on its own under the bar. */
export const INBOX_CSS = `
.wrap:has(>.inbox){max-width:none;padding:0;gap:0}
.inbox{display:grid;grid-template-columns:minmax(360px,1fr) minmax(0,1.25fr);min-height:0;height:calc(100vh - 64px);height:calc(100dvh - 64px)}
.inbox:not(:has(.ib-pane:not([hidden]))){grid-template-columns:minmax(0,880px)}
.ib-list{overflow:auto;padding:0 8px 32px;border-right:1px solid var(--line)}
.ib-head{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 12px;padding:22px 12px 10px}
.ib-head h1{margin:0;white-space:nowrap;font:var(--w-strong) var(--fs-2xl)/1.2 var(--font);letter-spacing:var(--tight)}
.ib-head p{margin:0;color:var(--muted)}
.ib-list-flat{display:flex;flex-direction:column;gap:1px}
.ib-group{display:flex;flex-direction:column;gap:1px;margin-top:10px}
.ib-group>h2{display:flex;align-items:center;gap:8px;margin:0 0 2px;height:32px;padding:0 12px;border-radius:var(--r-m);background:var(--sunken);font:var(--w-medium) var(--fs-m) var(--font);color:var(--ink2)}
.ib-group>h2>span{color:var(--faint);font-weight:400}
.ib-row{display:grid;grid-template-columns:16px 72px minmax(0,1fr) auto;align-items:start;gap:10px;padding:9px 12px;border-radius:var(--r-m);color:var(--ink);text-decoration:none;transition:background-color var(--d-1) var(--ease)}
.ib-row:hover{background:var(--hover)}
.ib-row[aria-current]{background:var(--press)}
.ib-row>.ring,.ib-row>.ib-ico{margin-top:2px}
.ib-ico{display:inline-flex;color:var(--muted)}
.ib-key{font:var(--w-medium) var(--fs-s)/18px var(--mono);color:var(--muted);white-space:nowrap}
.ib-t{display:flex;flex-direction:column;gap:2px;min-width:0}
.ib-t b{overflow-wrap:anywhere;font-weight:var(--w-medium);line-height:1.38}
.ib-t span{font-size:var(--fs-s);color:var(--muted)}
.ib-side{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.ib-more{display:block;padding:8px 12px 4px 110px;font-size:var(--fs-s);color:var(--accent-ink);text-decoration:none}
.ib-list>.none-here{margin:16px 12px}
.ib-group>.dec-row-rule{padding:2px 12px 10px 110px}
.dec-row-rule{display:flex;flex-wrap:wrap;gap:8px}
.dec-row-rule .dec-ruling{display:flex;flex-wrap:wrap;gap:8px;min-width:0;max-width:100%}
.dec-row-rule .dec-ruling .field{flex:1 1 160px;min-width:0;width:auto}
.ib-group>.ap-row-acts{padding:2px 12px 10px 110px}
.ap-row-acts{gap:8px;align-items:center}
.ap-row-acts .ap-act{flex:0 1 auto;flex-wrap:nowrap}
.ap-row-acts .ap-act:has(.field){flex:1 1 260px}
.ap-row-acts .field{flex:1 1 160px;min-width:0;width:auto}
.ib-note{display:flex;align-items:center;gap:8px;margin:4px 12px 0;padding:8px 0;font-size:var(--fs-s);color:var(--muted)}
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
.ib-pane{overflow:auto;min-width:0}
.ib-pane[aria-busy]{opacity:.55;transition:opacity var(--d-2) var(--ease)}
.ib-pane>.pane{contain:inline-size;display:flex;flex-direction:column;gap:22px;max-width:860px;padding:22px clamp(20px,4vw,48px) 48px}
.ib-pane>.pane>.crumbs{position:sticky;top:0;z-index:2;margin:0 calc(-1 * clamp(20px,4vw,48px));padding:12px clamp(20px,4vw,48px);background:var(--panel);border-bottom:1px solid var(--line)}
@media (max-width:1079px){.inbox{grid-template-columns:minmax(0,1fr);height:auto}.ib-pane{display:none}.ib-list{border-right:none;overflow:visible}}
@media (max-width:760px){.ib-row{grid-template-columns:16px minmax(0,1fr)}.ib-key,.ib-side{display:none}.ib-more{padding-left:38px}.ib-group>.dec-row-rule,.ib-group>.ap-row-acts{padding-left:38px}}
`;
