/**
 * The look of the Sprout section of Admin (VAN-5021 point 19): one column of
 * boxes with thin lines, a strip of four numbers, rows whose acts sit at
 * their end, short forms that open under the row they change, and pictures
 * drawn as boxes so their words keep one size. Pills, chips, cards, and the
 * two answers a person picks between are Your Sprout's (look-your-sprout.ts).
 */
export const SPROUT_CONSOLE_CSS = `
.scn{position:relative;display:flex;flex-direction:column;gap:14px;min-width:0}
.scn>.phead{margin-bottom:4px;border-bottom:0;padding-bottom:0}
.scn-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.scn-sec{min-width:0;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.scn-h{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:12px 14px 2px}
.scn-h h2{margin:0;font:var(--w-strong) var(--fs-l)/1.45 var(--font);letter-spacing:0}
.scn-lead{margin:0;padding:0 14px 8px;color:var(--muted);font-size:var(--fs-s);line-height:1.5}
.scn-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 14px;align-items:center;padding:10px 14px;border-top:1px solid var(--line);color:var(--ink);font-size:var(--fs-m);line-height:1.45;text-decoration:none}
.scn-h+.scn-row,.scn-sec>.scn-row:first-child{border-top:0}
a.scn-row:hover{background:var(--hover)}
.scn-row b{display:block;font-weight:var(--w-medium);overflow-wrap:anywhere}
.scn-row small{display:block;color:var(--muted);font-size:var(--fs-s);overflow-wrap:anywhere}
.scn-wave{grid-template-columns:18px minmax(0,1fr) auto;padding-block:12px}
.scn-wave>i{width:12px;height:12px;border:2px solid var(--line2);border-radius:50%}
.scn-wave>i.on{border-color:var(--leaf);background:var(--leaf)}
.scn-wave>i.soon{border-color:var(--accent)}
.scn-acts{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:flex-end}
td>.scn-acts{display:inline-flex}
.scn-strong{font-weight:var(--w-medium);font-variant-numeric:tabular-nums}
.scn-quiet{color:var(--muted);font-size:var(--fs-s)}
.scn-value{display:inline-block;min-width:74px;padding:4px 10px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--panel);color:var(--ink);font:400 var(--fs-m)/1.45 var(--font);font-variant-numeric:tabular-nums;text-align:right}
button.scn-value{cursor:pointer}
button.scn-value:hover{background:var(--hover)}
.scn-words{margin:0;padding:8px 14px 13px;color:var(--ink2);font-size:var(--fs-m);line-height:1.55}
.scn-words.scn-quiet{color:var(--muted);font-size:var(--fs-s)}
.scn-form{display:grid;gap:12px;padding:12px 14px 14px;border-top:1px solid var(--line);background:var(--bg)}
.scn-sec>.scn-form:first-child{border-top:0}
.scn-form p{margin:0;color:var(--ink2);font-size:var(--fs-m);line-height:1.5}
.scn-form-acts{display:flex;flex-wrap:wrap;gap:6px}
.scn-form-acts>.danger{margin-left:auto}
.scn-field{display:grid;gap:5px;min-width:0;color:var(--muted);font-size:var(--fs-s)}
.scn-field .field{width:100%;max-width:520px}
.scn-field .ys-chips{color:var(--ink)}
.scn-field.in{padding:8px 14px 14px;border-top:1px solid var(--line)}
.scn-field.in .field{max-width:none}
.scn-field.first{border-top:0}
.scn-switch{display:flex;gap:14px;align-items:center;justify-content:space-between;max-width:520px;font-size:var(--fs-m)}
.scn-switch b{display:block;font-weight:var(--w-medium)}
.scn-switch small{color:var(--muted);font-size:var(--fs-s)}
.scn-num{display:flex;gap:8px;align-items:center}
.scn-num>.field{width:120px}
.scn-num>.field[placeholder^="$"]{width:200px}
.scn-bar{display:grid;grid-template-columns:150px minmax(0,1fr) 96px;gap:10px;align-items:center;padding:5px 14px;font-size:var(--fs-m)}
.scn-bar:last-child{padding-bottom:13px}
.scn-lead+.scn-bar{padding-top:2px}
.scn-bar>span:first-child{overflow-wrap:anywhere}
.scn-bar>span:last-child{color:var(--muted);font-size:var(--fs-s);font-variant-numeric:tabular-nums;text-align:right}
.scn-bar i{display:block;height:10px;border-radius:0 var(--r-xs) var(--r-xs) 0;background:var(--leaf)}
.scn-bar.bad i{background:var(--bad-fill)}
.scn-bar.warn i{background:var(--warn-fill)}
.scn-pair .scn-bar{grid-template-columns:140px minmax(24px,1fr) auto}
.scn-in{padding:8px 14px 14px}
.scn-stack{display:grid;gap:8px}
.scn-cols{position:relative;display:flex;gap:3px;height:120px;border-bottom:1px solid var(--line2)}
.scn-cols.tall{gap:10px;height:170px}
.scn-cols>span{flex:1 1 0;min-width:0;display:flex;flex-direction:column;justify-content:flex-end;align-items:center}
.scn-cols>span>i{display:block;width:100%;max-width:26px;min-height:1px;border-radius:var(--r-xs) var(--r-xs) 0 0;background:var(--leaf)}
.scn-cols>span>i.bad{background:var(--bad-fill)}
.scn-cols>span>b{flex:none;padding-bottom:3px;color:var(--ink2);font-weight:var(--w-medium);font-size:var(--fs-xs);font-variant-numeric:tabular-nums}
.scn-cols>span>span{flex:0 1 auto;display:flex;flex-direction:column-reverse;gap:2px;width:100%;max-width:40px;overflow:hidden;border-radius:var(--r-xs) var(--r-xs) 0 0}
.scn-cols>em{position:absolute;top:0;bottom:0;padding-right:6px;border-right:1px dashed var(--muted);color:var(--muted);font-size:var(--fs-xs);font-style:normal;white-space:nowrap;transform:translateX(-100%)}
.scn-cols>em.after{padding:0 0 0 6px;border-right:0;border-left:1px dashed var(--muted);transform:none}
.scn-cols:has(>em){height:138px;padding-top:20px}
.scn-labels{display:flex;align-items:flex-end;gap:3px;margin-top:4px;color:var(--muted);font-size:var(--fs-xs)}
.scn-labels>span{flex:1 1 0;min-width:0;text-align:center}
.scn-legend{display:flex;flex-wrap:wrap;gap:4px 14px;color:var(--muted);font-size:var(--fs-s)}
.scn-cols~.scn-legend{margin-top:10px}
.scn-legend.in{padding:6px 14px 13px}
.scn-legend i{display:inline-block;width:10px;height:10px;margin-right:5px;border-radius:var(--r-xs);vertical-align:-1px}
.scn i.a,.scn i.yours{background:var(--leaf)}
.scn i.b,.scn i.person{background:var(--accent)}
.scn i.c,.scn i.team{background:var(--path-violet)}
.scn i.d{background:var(--path-amber)}
.scn i.e{background:var(--path-teal)}
.scn i.f{background:var(--path-pink)}
.scn i.g,.scn i.sprout{background:var(--path-slate)}
.scn-strip{display:grid;grid-template-columns:92px minmax(0,1fr) 104px;gap:10px;align-items:center;padding:6px 14px;font-size:var(--fs-m)}
.scn-strip>div{display:grid;grid-template-columns:repeat(28,minmax(0,1fr));gap:2px}
.scn-strip>div>i{height:18px;border-radius:var(--r-xs);background:var(--sunken)}
.scn-strip>span:last-child{color:var(--muted);font-size:var(--fs-s);text-align:right}
.scn-strip i.ok,.scn-legend i.ok{background:color-mix(in srgb,var(--leaf) 42%,var(--panel))}
.scn-strip i.warn,.scn-legend i.warn,.scn-meter i.warn{background:var(--warn-fill)}
.scn-strip i.bad,.scn-legend i.bad{background:var(--bad-fill)}
.scn-meter{display:flex;gap:2px;height:8px;overflow:hidden;border-radius:var(--r-pill);background:var(--sunken)}
.scn-meter i{display:block}
.scn-scroll{overflow-x:auto}
.scn-scroll table{width:100%;border-collapse:collapse;font-size:var(--fs-m);line-height:1.45}
.scn-scroll th{padding:4px 8px 6px 14px;color:var(--muted);font-weight:var(--w-medium);font-size:var(--fs-s);text-align:left;white-space:nowrap}
.scn-scroll td{padding:9px 8px 9px 14px;border-top:1px solid var(--line);vertical-align:top}
.scn-scroll :is(th,td).n{padding-right:14px;font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.scn-scroll td.bad{color:var(--bad-ink)}
.scn-scroll td b{font-weight:var(--w-medium)}
:is(.scn-scroll td,.scn-row b)>a{color:var(--accent-ink);font-weight:var(--w-medium);text-decoration:none}
:is(.scn-scroll td,.scn-row b)>a:hover{text-decoration:underline;text-underline-offset:3px}
.scn-scroll td small{display:block;color:var(--muted);font-size:var(--fs-s)}
.scn-scroll tr.under>td{padding:0;border-top:0;white-space:normal}
.scn-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:0;overflow:hidden;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.scn-stats>div{display:grid;gap:2px;align-content:start;min-width:0;padding:12px 13px;border-left:1px solid var(--line)}
.scn-stats>div:first-child{border-left:0}
.scn-stats dt{color:var(--muted);font-size:var(--fs-s)}
.scn-stats dd{margin:0;font-size:23px;font-weight:560;line-height:1.15;letter-spacing:-.01em;overflow-wrap:anywhere}
.scn-stats dd.says{color:var(--muted);font-weight:400;font-size:var(--fs-s);line-height:1.45;letter-spacing:0}
.scn-stats dd.says.ok{color:var(--ok-ink)}
.scn-stats dd.says.bad{color:var(--bad-ink)}
.scn-find>.field{width:100%;height:36px}
.scn-note{margin:0;padding:10px 13px;border-radius:var(--r-ml);background:var(--bg);box-shadow:inset 0 0 0 1px var(--line);color:var(--ink2);font-size:var(--fs-m);line-height:1.5}
.scn-note.by{display:flex;align-items:center;gap:10px}
.scn-note.warn{background:var(--warn-bg);box-shadow:none;color:var(--warn-ink)}
.scn-note.bad{background:var(--bad-bg);box-shadow:none;color:var(--bad-ink)}
.scn-note.ok{background:var(--ok-bg);box-shadow:none;color:var(--ok-ink)}
.scn-back{margin:0}
.scn-foot{display:flex;flex-wrap:wrap;gap:8px}
.scn-tip{white-space:pre-line;position:absolute;z-index:5;max-width:260px;padding:5px 9px;border-radius:var(--r-s);background:var(--ink);color:var(--panel);font-size:var(--fs-s);pointer-events:none;transform:translate(-50%,-130%)}
@container main (max-width:1000px){.scn-pair .scn-bar{grid-template-columns:100px minmax(24px,1fr) auto}}
@container main (max-width:760px){
.scn-pair{grid-template-columns:minmax(0,1fr)}
.scn-pair .scn-bar,.scn-bar{grid-template-columns:104px minmax(0,1fr) 78px}
.scn-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
.scn-stats>div:nth-child(3){border-left:0}
.scn-stats>div:nth-child(n+3){border-top:1px solid var(--line)}
.scn-strip{grid-template-columns:70px minmax(0,1fr) 62px}
.scn-row.many{grid-template-columns:minmax(0,1fr)}
.scn-wave{grid-template-columns:18px minmax(0,1fr)}
.scn-wave>.scn-acts{grid-column:2;justify-content:flex-start}
.scn-row.many>.scn-acts{justify-content:flex-start}
.scn-scroll>table.wide{min-width:470px}
}
`;
