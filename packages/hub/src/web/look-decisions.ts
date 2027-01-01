/** The decision records: the registry list on the workspace page and the page of one record (decisions-page.ts). */
export const DECISIONS_CSS = `
.sp-words h1,.item-head h1,.tab-intro>h2:first-child{font-family:var(--display);font-weight:400;letter-spacing:-.01em}
.sp-words h1,.tab-intro>h2:first-child{font-size:28px;line-height:1.2}
.rec-body .v-table{overflow-x:auto;margin:0 0 12px}
.rec-body table{border-collapse:collapse;font-size:var(--fs-s);line-height:1.45;min-width:100%}
.rec-body td code{white-space:nowrap;overflow-wrap:normal}
.rec-body code{overflow-wrap:anywhere;font:510 .9em var(--mono);font-variant-ligatures:none;font-feature-settings:"calt" 0,"liga" 0;padding:1px 4px;border-radius:var(--r-xs);background:var(--sunken)}
.rec-body{font-size:15px;line-height:1.65;color:var(--ink2)}
.rec-body pre{max-width:100%;overflow-x:auto;overflow-wrap:normal;padding:10px 12px;border-radius:var(--r-m);background:var(--sunken)}
.rec-body pre code{padding:0;background:none;overflow-wrap:normal}
.rec-body h2{margin:28px 0 8px;font:var(--w-strong) var(--fs-l) var(--font);color:var(--ink);letter-spacing:var(--tight)}
.rec-body>h2:first-child{margin-top:0}
.rec-rev{flex:1 1 100%;margin:0;padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);color:var(--ink);font:var(--fs-s)/1.5 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere;max-height:360px;overflow:auto}
.rec-rev .add{display:block;background:var(--ok-bg);color:var(--ok-ink)}
.rec-rev .del{display:block;background:var(--bad-bg);color:var(--bad-ink)}
.rl-who{display:flex;align-items:center;gap:6px;width:100%;min-width:0}
.rl-who>.avatar{width:20px;height:20px;font-size:9px;flex:none}
.rl-who>span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media (max-width:760px){.rec-body{font-size:15px}}
.rc-ask{margin-top:6px}
.rc-asked,.rc-decide{display:flex;flex-direction:column;gap:10px;padding:16px 18px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--raise)}
.rc-asked>.caps,.rc-decide>.caps{color:var(--muted)}
.rc-q{margin:0;font-size:var(--fs-l);line-height:1.5;color:var(--ink);text-wrap:pretty}
.rc-asked ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.rc-asked li{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m)}
.rc-asked li b{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-weight:var(--w-strong);color:var(--ink)}
.rc-asked li span:not(.pill),.rc-why{color:var(--ink2);font-size:var(--fs-m);line-height:1.5}
.rc-why{margin:0}
.rc-decide>p{margin:0;color:var(--ink2);font-size:var(--fs-m)}
.dec-page{display:flex;flex-direction:column;gap:18px;max-width:860px}
.dec-meta{display:flex;flex-wrap:wrap;gap:1px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--line);overflow:hidden}
.dec-meta div{flex:1 1 190px;display:flex;flex-direction:column;gap:3px;padding:10px 14px;background:var(--panel)}
.dec-meta .caps{color:var(--faint)}
.dec-meta b{font-weight:510;font-size:13px;overflow-wrap:anywhere}
.dec-meta code{font:510 var(--fs-xs) var(--mono);overflow-wrap:anywhere}
.dec-body{max-width:760px;font-size:14px;line-height:22px}
.dec-body>h2:first-child{margin-top:4px}
.dec-body h2{margin:26px 0 8px;font-size:16px;font-weight:590;letter-spacing:var(--tight)}
.dec-body h3{margin:18px 0 6px;font-size:14px;font-weight:590}
.dec-body p,.dec-body ul,.dec-body ol{margin:0 0 10px}
.dec-body code{font:510 0.92em var(--mono);font-variant-ligatures:none;font-feature-settings:"calt" 0,"liga" 0;padding:1px 4px;border-radius:var(--r-xs);background:var(--sunken)}
.dec-body pre{padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);overflow:auto}
.dec-body pre code{padding:0;background:none}
.dec-body .v-table{overflow-x:auto}
.dec-body table{border-collapse:collapse;font-size:13px}
.dec-body th,.dec-body td{border:1px solid var(--line);padding:6px 10px;text-align:left}
.dec-body .none{color:var(--faint)}
.dec-body a{color:var(--accent-ink)}
.dec-links{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.dec-links a{color:var(--accent-ink);text-decoration:none}
`;
