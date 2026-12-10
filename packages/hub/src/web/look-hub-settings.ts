/** The Hub settings room's own parts: the writing tab's state line, the numbers, the save row, what a change touches before it saves, and who the notices reach. */
export const HUB_SETTINGS_CSS = `
.hs-state{display:flex;align-items:center;gap:12px;justify-content:space-between;flex-wrap:wrap;margin:0 0 14px;color:var(--ink2);font-size:var(--fs-s)}
.hs-state p{margin:0}
.hs-num{width:120px}
.hs-acts{display:flex;gap:8px;justify-content:flex-end;padding:4px 0 18px}
.st-sec .hs-acts{padding:4px 16px 14px}
.hs-touch{border-radius:var(--r-l);background:var(--warn-bg);box-shadow:inset 0 0 0 1px var(--warn-line);padding:14px 16px;margin:0 0 18px;display:flex;flex-direction:column;gap:10px}
.hs-touch h3{margin:0;font-size:var(--fs-m);color:var(--ink)}
.hs-touch ul{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:var(--fs-s);color:var(--ink2)}
.hs-touch b{color:var(--ink);margin-right:4px}
.hs-touch .hs-acts{justify-content:flex-start;padding:0}
.hs-reach{display:flex;gap:18px;flex-wrap:wrap;padding:4px 16px 12px;font-size:var(--fs-s)}
.hs-reach label{display:inline-flex;gap:6px;align-items:center}
.hs-list{width:100%;font-family:var(--mono)}
.hs-count{display:block;margin-top:4px;color:var(--muted);font-size:var(--fs-xs)}
`;
