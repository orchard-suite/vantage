/** A person's files beside the chat (the app's files and file views): the find box, the list, and the file shown. */
export const FILES_CSS = `
.fl-find{display:flex;align-items:center;gap:8px;margin:0 0 16px;padding:0 6px 0 12px;height:40px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel);color:var(--muted)}
.fl-find:focus-within{border-color:var(--accent)}
.fl-find input{flex:1;min-width:0;height:100%;border:0;background:none;color:var(--ink);font:inherit;font-size:14px;outline:none}
.fl-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.fl-row{display:flex;align-items:center;gap:12px;padding:0 14px;min-height:44px;cursor:grab}
.fl-row+.fl-row{border-top:1px solid var(--line)}
.fl-row:hover{background:var(--sunken)}
.fl-open{display:flex;align-items:center;gap:10px;flex:1;min-width:0;color:var(--ink);text-decoration:none}
.fl-open b{font-weight:560;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fl-open svg{flex:none;color:var(--muted)}
.fl-meta{display:flex;gap:12px;font-size:12.5px;color:var(--faint);white-space:nowrap}
.fl-said{margin:0;padding:12px 14px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink);font-size:14px;line-height:21px}
.fl-shown{display:flex;flex-direction:column;min-height:0;flex:1}
.fl-carry{cursor:grab;font:510 12.5px var(--mono)}
.fl-frame{display:block;width:100%;flex:1;min-height:70vh;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
`;
