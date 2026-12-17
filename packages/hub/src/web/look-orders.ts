/**
 * The orders list (the app's orders.tsx), in Survey (VAN-5045): a row per
 * order under a hairline, its key and title on one line with whose move it
 * is as a quiet pill, then its items and the newest log line in the muted
 * ink. Lines wrap and never cut.
 */
export const ORDERS_CSS = `
.ord-list{list-style:none;margin:0;padding:0}
.ord-row{display:flex;flex-direction:column;gap:4px;padding:12px 0;border-bottom:1px solid var(--line)}
.ord-top{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 10px}
.ord-title{flex:1 1 220px;min-width:0;color:var(--ink);text-decoration:none;font-size:var(--fs-m);overflow-wrap:anywhere}
.ord-title:hover{text-decoration:underline;text-underline-offset:3px}
.ord-move{flex:none;padding:1px 8px;border-radius:var(--r-pill);font-size:var(--fs-s);background:var(--sunken);color:var(--ink2)}
.ord-move[data-tone=ok]{background:var(--ok-bg);color:var(--ok-ink)}
.ord-move[data-tone=warn]{background:var(--warn-bg);color:var(--warn-ink)}
.ord-move[data-tone=done]{color:var(--muted)}
.ord-sub{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:var(--fs-s);color:var(--muted)}
.ord-motion{flex:none;max-height:38vh;overflow:auto;padding:8px 16px 4px;border-bottom:1px solid var(--line);background:var(--panel)}
.ord-motion>header{display:flex;align-items:baseline;gap:10px;margin-bottom:2px}
.ord-motion h2{margin:0;font-size:var(--fs-s);font-weight:650}
.ord-motion>header>span,.ord-motion summary{font-size:var(--fs-s);color:var(--muted)}
.ord-motion summary{cursor:pointer;padding:6px 0}
.ord-mos{list-style:none;margin:0;padding:0}
.ord-mo{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;padding:6px 0;border-top:1px solid var(--line)}
.ord-mo .ord-title{flex:1 1 200px;font-size:var(--fs-s)}
.ord-where{font-size:var(--fs-s);color:var(--muted)}
.ord-pause{display:flex;flex-wrap:wrap;align-items:center;gap:6px;flex-basis:100%}
.ord-pause .field{flex:1 1 220px}
.ord-line{margin:0;max-width:80ch;font-size:var(--fs-s);line-height:1.5;color:var(--ink2);overflow-wrap:anywhere}
`;
