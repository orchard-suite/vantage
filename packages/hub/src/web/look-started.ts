/**
 * The list of started work (the app's started.tsx), in Survey (VAN-5045):
 * a row per started item under a hairline, its key and title on one line
 * with whose move it is as a quiet pill, then the newest log line in the
 * muted ink. Lines wrap and never cut. The started fact on an item's page
 * says who started it, their words as a quote, and whose move it is.
 */
export const STARTED_CSS = `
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
.ord-line{margin:0;max-width:80ch;font-size:var(--fs-s);line-height:1.5;color:var(--ink2);overflow-wrap:anywhere}
.ic-go-words{display:block;flex-basis:100%;color:var(--ink2);font-style:italic;overflow-wrap:anywhere}
.ic-go-says{display:block;flex-basis:100%;color:var(--muted)}
.ic-go-says.warn{color:var(--warn-ink)}
`;
