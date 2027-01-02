/** The look of what a person's agent can do (VAN-5096): each tool on one line under where it comes from, and the line that tells an admin. */
export const YOUR_TOOLS_CSS = `
.yt{min-width:0}
.yt>.phead{margin-bottom:0;border-bottom:0}
.yt h3{display:flex;align-items:center;gap:8px;margin:18px 0 4px;font-size:var(--fs-m);font-weight:var(--w-strong)}
.yt h3 i{width:10px;height:10px;flex:none;border-radius:var(--r-pill);background:color-mix(in srgb,var(--faint) 55%,var(--panel))}
.yt h3 i.all{background:var(--path-slate)}
.yt ul{list-style:none;margin:0;padding:0}
.yt li{display:grid;grid-template-columns:24px minmax(0,1fr) auto;align-items:center;gap:4px 12px;padding:9px 0;border-top:1px solid var(--line)}
.yt-n b{display:block;font-size:var(--fs-m);font-weight:var(--w-strong)}
.yt-n small{display:block;color:var(--muted);font-size:var(--fs-m);line-height:1.45;overflow-wrap:anywhere}
.yt-s{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:var(--fs-m)}
.yt-w{color:var(--warn-ink)}
.yt-go{padding:0;border:0;background:none;color:var(--accent-ink);font:inherit;text-decoration:none;cursor:pointer}
.yt-go:hover{text-decoration:underline}
.yt-else{margin:14px 0 0;color:var(--muted);font-size:var(--fs-m)}
.yt-form{display:grid;gap:8px;margin-top:14px;font-size:var(--fs-m)}
.yt-form>span{display:flex;gap:8px}
.yt-sent{margin:22px 0 0;padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-ml);font-size:var(--fs-m)}
@media(max-width:560px){.yt li{align-items:start}.yt-s{grid-column:2}}
`;
