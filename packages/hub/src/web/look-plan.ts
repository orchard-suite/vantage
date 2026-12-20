/**
 * A plan's page (the app's plan.tsx): its title in the display face with
 * its state, the fit line, then its rows beside the backlog, the two other
 * ways in, and the plans beside it. A row is a grid of fixed columns, so
 * the order reads down one edge; a drop shows as an accent line. The narrow
 * rules come last, so they win over the wide ones they change.
 */
export const PLAN_CSS = `
.pl-page{display:flex;flex-direction:column;gap:0;padding-bottom:24px;container-type:inline-size}
.pl-head{padding-bottom:14px;border-bottom:2px solid var(--mark)}
.pl-hl{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.pl-head h1{margin:0;font:400 34px/1 var(--display);letter-spacing:-.01em;overflow-wrap:anywhere}
.pl-acts{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.pl-pill{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:var(--r-s);font-size:var(--fs-s);font-weight:var(--w-medium);border:1px solid var(--line2);background:var(--raise);color:var(--ink2);white-space:nowrap}
.pl-pill.draft{background:var(--sunken)}
.pl-pill.running{background:var(--ok-bg);border-color:var(--ok-line);color:var(--ok-ink)}
.pl-sub{display:flex;flex-wrap:wrap;align-items:center;margin-top:6px;color:var(--muted);font-size:var(--fs-m)}
.pl-sub>span{display:inline-flex;align-items:center;gap:5px;white-space:pre}
.pl-sub a{color:var(--accent-ink);text-decoration:none}
.pl-sub .avatar{width:16px;height:16px;font-size:8px}
.pl-goal{margin-top:6px;color:var(--ink2);font-size:var(--fs-l)}
.pl-fit{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:12px;font-size:var(--fs-m);color:var(--ink2)}
.pl-ok{display:inline-flex;align-items:center;gap:6px;color:var(--ok-ink);font-weight:var(--w-strong)}
.pl-ok.over{color:var(--warn-ink)}
.pl-ok.none{color:var(--muted)}
.pl-dot{width:8px;height:8px;border-radius:50%;background:currentColor;flex:none}
.pl-sep{color:var(--faint)}
.pl-from{color:var(--muted)}
.pl-note{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.pl-note .field{flex:1 1 200px;min-width:160px}
.pl-grid{display:grid;grid-template-columns:minmax(0,1fr) 270px;gap:20px;margin-top:16px}
.pl-lbl{font-family:var(--mono);font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--faint);font-weight:var(--w-strong)}
.pl-num{text-align:right}
.pl-list{border:1px solid var(--line);border-radius:var(--r-l);background:var(--raise);overflow:hidden}
.pl-lh,.pl-r{display:grid;grid-template-columns:20px 22px 56px 64px minmax(0,1fr) 170px 24px 34px;gap:10px;align-items:center;padding:8px 14px;border-bottom:1px solid var(--line)}
.pl-lh{background:var(--bg)}
.pl-r{padding:9px 14px;font-size:13.5px;position:relative}
.pl-r[draggable=true]{cursor:grab}
.pl-r.done{color:var(--muted)}
.pl-r.done .pl-ti{text-decoration:line-through;text-decoration-color:var(--line2)}
.pl-r.pl-drop-before{box-shadow:inset 0 2px 0 var(--accent)}
.pl-r.pl-drop-after{box-shadow:inset 0 -2px 0 var(--accent)}
.pl-hd{color:var(--line2);display:inline-flex}
.pl-rk{font-family:var(--mono);font-size:var(--fs-s);color:var(--faint);text-align:right}
.pl-key{font-family:var(--mono);font-size:var(--fs-s);color:var(--muted);text-decoration:none}
.pl-key:hover,.pl-ti:hover{text-decoration:underline;text-underline-offset:3px}
.pl-ti{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:var(--w-medium);color:inherit;text-decoration:none;min-width:0}
.pl-sz{font-size:var(--fs-s);color:var(--muted);text-align:right;white-space:nowrap}
.pl-typ{display:inline-flex;justify-content:center;align-items:center;width:52px;height:20px;border-radius:var(--r-xs);font-size:11.5px;font-weight:var(--w-strong);background:var(--sunken);color:var(--ink2)}
.pl-typ.story{background:var(--accent-soft);color:var(--accent-ink)}
.pl-typ.bug{background:var(--bad-bg);color:var(--bad-ink)}
.pl-feat{color:var(--muted);font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.pl-feat b{font-weight:var(--w-medium);color:var(--ink2)}
.pl-feat.none{opacity:.7}
.pl-r .avatar{width:20px;height:20px;font-size:9.5px}
.pl-add{display:flex;align-items:center;gap:10px;padding:10px 14px;color:var(--muted)}
.pl-add.pl-drop-before{box-shadow:inset 0 2px 0 var(--accent)}
.pl-plus{font-size:16px;color:var(--accent)}
.pl-in{flex:1;min-width:0;height:30px;border:1px dashed var(--line2);border-radius:var(--r-m);padding:0 10px;background:var(--panel);font:inherit;font-size:var(--fs-m);color:var(--ink)}
.pl-hint{font-size:var(--fs-s)}
.pl-ways{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px}
.pl-way{border:1px solid var(--line);border-radius:var(--r-l);background:var(--raise);padding:12px 14px;min-width:0}
.pl-bulk{display:flex;align-items:center;gap:10px;background:var(--ink);color:var(--bg);border-radius:var(--r-ml);padding:7px 10px;margin-top:8px;font-size:var(--fs-m)}
.pl-bulk .btn{background:transparent;border-color:color-mix(in srgb,var(--bg) 30%,transparent);color:var(--bg)}
.pl-x{margin-left:auto;opacity:.7}
.pl-menu{margin:6px 0 0 120px;width:220px;max-width:calc(100% - 120px);border:1px solid var(--line2);border-radius:var(--r-m);background:var(--raise);box-shadow:var(--shadow2);padding:4px;font-size:12.5px}
.pl-menu div{padding:6px 9px;border-radius:var(--r-s);display:flex;justify-content:space-between}
.pl-menu .on{background:var(--accent-soft);color:var(--accent-ink)}
.pl-q{margin-top:8px;height:34px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--bg);display:flex;align-items:center;gap:8px;padding:0 10px;font-family:var(--mono);font-size:12.5px;white-space:nowrap;overflow:hidden}
.pl-q input{flex:1;min-width:60px;border:0;background:transparent;font:inherit;color:var(--accent-ink);outline:none}
.pl-pipe{color:var(--mark);font-weight:700}
.pl-small{color:var(--muted);margin-top:6px;font-size:var(--fs-s)}
.pl-side{border:1px solid var(--line);border-radius:var(--r-l);background:var(--bg);padding:12px;align-self:start}
.pl-sh{display:flex;align-items:baseline;gap:8px;margin-bottom:8px}
.pl-sh b{font-size:var(--fs-l)}
.pl-mono{font-family:var(--mono);font-size:var(--fs-s);color:var(--muted)}
.pl-f{width:100%;height:28px;border-radius:var(--r-m);background:var(--raise);border:1px solid var(--line);padding:0 9px;color:var(--ink);margin-bottom:8px;font:inherit;font-size:12.5px}
.pl-b{display:grid;grid-template-columns:14px 52px minmax(0,1fr) 18px;gap:8px;align-items:center;background:var(--raise);border:1px solid var(--line);border-radius:var(--r-m);padding:7px 9px;margin-bottom:6px;font-size:12.5px}
.pl-b.pl-nt{grid-template-columns:14px minmax(0,1fr) 18px}
.pl-b[draggable=true]{cursor:grab}
.pl-bt{min-width:0}
.pl-bt>div:first-child{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:var(--w-medium)}
.pl-addb{color:var(--accent);font-weight:700;font-size:16px;text-align:center;background:none;border:0;padding:0;cursor:pointer;line-height:1}
.pl-states{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:20px}
.pl-st{border:1px solid var(--line);border-radius:var(--r-l);background:var(--raise);padding:12px 14px;min-width:0}
.pl-st .pl-hl{gap:8px}
.pl-stt{font:400 24px/1 var(--display);color:var(--ink);text-decoration:none}
.pl-st p{margin:8px 0 0;color:var(--muted);font-size:12.5px}
@container (max-width:820px){.pl-grid,.pl-ways,.pl-states{grid-template-columns:minmax(0,1fr)}.pl-menu{margin-left:0;max-width:100%}.pl-bulk{flex-wrap:wrap}.pl-hint{display:none}.pl-lh,.pl-r{grid-template-columns:20px 22px 56px minmax(0,1fr) 34px}.pl-lh>:nth-child(4),.pl-lh>:nth-child(6),.pl-lh>:nth-child(7),.pl-r>.pl-key,.pl-r>.pl-feat,.pl-r>:nth-child(7){display:none}}
`;
