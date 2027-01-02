/**
 * The look of Settings and Admin, as the app draws them:
 * the one nav and the body beside it, sections of rows with a label and a
 * control, the theme picks with a preview in each look, sample rows, tables
 * that fold to cards on a phone, the admin overview's panels and bars, and
 * the first run's moves, and the rail's badges. Compact density for the hub's lists, and the
 * reading width a page of text grows to, are here too: the shell carries them, and lists and
 * text pages read them.
 */
import { themeSkins, READ_WIDTH } from '@vantage/render';

/** What the wide reading width adds to a page that is wider than one column of text, such as a record. */
const READ_MORE = READ_WIDTH.wide - READ_WIDTH.comfortable;

export const SETTINGS_CSS = `
${themeSkins('.st-skin-light', '.st-skin-dark')}
.main:has(>.wrap>.sett)>.wrap{max-width:none;padding:0;gap:0;flex:1 0 auto;display:flex}
.sett{flex:1;display:grid;grid-template-columns:236px minmax(0,1fr);align-items:stretch;min-width:0;background:linear-gradient(to right,var(--bg) 235px,var(--line) 235px 236px,transparent 236px)}
.st-nav{position:sticky;top:var(--topbar);align-self:start;max-height:calc(100dvh - var(--topbar));overflow-y:auto;min-height:calc(100dvh - var(--topbar));padding:12px 9px 24px 8px;display:flex;flex-direction:column;gap:1px}
.st-title{display:flex;align-items:center;gap:8px;min-height:32px;padding:4px 10px 8px;color:var(--ink);font-size:var(--fs-l);font-weight:var(--w-strong)}
.st-title>svg{color:var(--muted)}
.st-sg{padding:16px 10px 6px;font-size:var(--fs-s);font-weight:var(--w-medium);color:var(--muted)}
.st-nv{display:flex;align-items:center;gap:8px;min-height:30px;padding:4px 10px;border-radius:var(--r-s);color:var(--ink2);text-decoration:none;font-size:var(--fs-m)}
.st-nv>svg{color:var(--muted);flex:none}
.st-nv .t{flex:1;min-width:0;overflow-wrap:anywhere}
.st-nv:hover{background:var(--hover);color:var(--ink)}
.st-nv[aria-current=page]{background:var(--press);color:var(--ink);font-weight:var(--w-medium)}
.st-nv[aria-current=page]>svg{color:var(--ink)}
.st-tree{margin:2px 0 4px 18px;padding-left:6px;border-left:1px solid var(--line);display:flex;flex-direction:column;gap:1px}
.st-nv.sub{min-height:28px;color:var(--muted);font-size:var(--fs-s)}
.st-pagepick{display:none;padding:12px 16px;border-bottom:1px solid var(--line);background:var(--bg)}
.st-pagepick>.field{width:100%;height:40px}
.st-body{min-width:0;width:100%;max-width:1040px;padding:28px 40px 72px;display:flex;flex-direction:column;gap:24px}
.st-body.wide{max-width:1320px}
.sett.adm-menu{grid-template-columns:218px minmax(0,1fr);background:linear-gradient(to right,var(--bg) 217px,var(--line) 217px 218px,transparent 218px)}
.adm-menu>.st-nav{padding:6px 9px 8px 8px;gap:0}
.adm-menu>.st-nav>.st-sg{flex:none;height:26px;padding:8px 9px 0;font-size:var(--fs-xs);line-height:16px}
.adm-menu>.st-nav>.st-nv{flex:none;min-height:26px;padding:0 6px 0 9px}
.adm-menu>.st-nav>.st-nv .t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-right:-4px}
.st-ct{flex:none;padding:0 6px;border-radius:var(--r-pill);background:var(--warn-bg);color:var(--warn-ink);font-size:var(--fs-xs);font-weight:var(--w-medium);line-height:17px;font-variant-numeric:tabular-nums}
.st-tabs{display:flex;flex-wrap:wrap;gap:2px;width:fit-content;max-width:100%;padding:3px;border:1px solid var(--line);border-radius:var(--r-ml);background:var(--bg)}
.st-tabs>span{display:inline-flex;align-items:center}
.st-tabhead{display:flex;align-items:center;justify-content:space-between;gap:12px}
.st-tabs>span>a{display:inline-flex;align-items:center;min-height:26px;padding:0 9px;border-radius:var(--r-s);color:var(--muted);font-size:var(--fs-s);text-decoration:none}
.st-tabs>span>a:hover{color:var(--ink)}
.st-tabs>span>a[aria-current=page]{background:var(--press);color:var(--ink)}
.st-reads{display:contents}
.st-body>.phead{margin-bottom:4px}
.st-anchor{scroll-margin-top:16px}
.st-sec{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);display:flex;flex-direction:column;min-width:0}
.st-h{padding:14px 16px 6px;display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px}
.st-h h2{margin:0;font:var(--w-strong) var(--fs-l)/1.3 var(--font)}
.st-h .n{color:var(--muted);font-size:var(--fs-s)}
.st-h .sp{flex:1}
.st-sub{margin:0;padding:10px 16px 2px;color:var(--muted);font:var(--w-strong) var(--fs-s)/1.3 var(--font)}
.st-h>p{flex-basis:100%;margin:0;color:var(--muted);font-size:var(--fs-s);line-height:1.5}
.st-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 20px;align-items:center;padding:12px 16px;border-top:1px solid var(--line)}
.st-h+.st-row{border-top:0}
.st-lab{min-width:0}
.st-lab b{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-weight:var(--w-medium)}
.st-lab small{display:block;color:var(--muted);font-size:var(--fs-s);line-height:1.45;margin-top:2px}
.sp-sprout{grid-template-columns:minmax(0,1fr)}
.sp-sprout textarea.field{width:100%;min-height:140px;resize:vertical}
.sp-sprout-acts{display:flex;gap:8px;align-items:center}
.sp-sprout-acts small{flex:1;color:var(--muted);font-size:var(--fs-s)}
.st-ctl{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end;min-width:0}
.st-pick{display:inline-flex;max-width:100%}
.st-ctl>.field{width:240px;max-width:100%;flex:0 1 auto}
.st-if{display:grid;grid-template-columns:minmax(0,130px) minmax(0,84px) minmax(0,116px) 28px;gap:6px;align-items:center;max-width:100%}
.st-if .field{width:100%;min-width:0}
.st-picks{display:grid;gap:8px;justify-items:start}
.st-def{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:var(--r-pill);border:1px solid var(--line2);font-size:var(--fs-xs);font-weight:400;color:var(--muted)}
.st-yours{display:inline-flex;align-items:center;gap:4px;font-size:var(--fs-xs);font-weight:var(--w-medium);color:var(--accent-ink)}
.st-yours button{border:0;background:none;padding:0 2px;min-height:24px;color:var(--muted);font:inherit;font-weight:400;cursor:pointer;text-decoration:underline;text-underline-offset:2px}
.st-yours button:hover{color:var(--ink)}
.st-pad{padding:0 16px 14px}
.st-note{color:var(--muted);font-size:var(--fs-s);line-height:1.5;margin:0}
.st-themes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding:4px 16px 16px}
.st-theme{display:flex;flex-direction:column;gap:8px;padding:8px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);cursor:pointer;text-align:left;font:inherit;color:var(--ink)}
.st-theme:hover{border-color:var(--line2)}
.st-theme[aria-pressed=true]{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.st-theme .lbl{display:flex;justify-content:space-between;align-items:baseline;gap:8px;padding:0 4px 2px;font-weight:var(--w-medium);font-size:var(--fs-m)}
.st-theme .lbl small{color:var(--muted);font-weight:400;font-size:var(--fs-xs)}
.st-mini{position:relative;display:block;aspect-ratio:3/1;border-radius:var(--r-m);overflow:hidden;box-shadow:inset 0 0 0 1px var(--line)}
.st-mini .sk{position:absolute;inset:0;display:grid;grid-template-columns:8% 22% 1fr;background:var(--panel)}
.st-mini .sk.half{clip-path:polygon(100% 0,100% 100%,0 100%)}
.st-mini .sk i{display:flex;flex-direction:column;gap:5px;padding:10px 8px;background:var(--bg);border-right:1px solid var(--line)}
.st-mini .sk i:last-child{background:var(--panel);border:0;padding:10px 12px}
.st-mini .sk b{display:block;height:3px;border-radius:var(--r-pill);background:var(--line2)}
.st-mini .sk b.h{width:60%;height:4px;background:var(--muted)}
.st-mini .sk b.a{width:40%;background:var(--accent)}
.st-homes{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;padding:4px 16px 16px}
.st-home{display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);cursor:pointer;text-align:left;font:inherit;color:var(--ink)}
.st-home:hover{border-color:var(--line2)}
.st-home[aria-pressed=true]{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.st-home .lbl{display:flex;flex-direction:column;gap:2px;padding:0 2px;font-weight:var(--w-medium);font-size:var(--fs-m)}
.st-home .lbl small{color:var(--muted);font-weight:400;font-size:var(--fs-s);line-height:1.35}
.st-hm{display:grid;gap:4px;align-content:start;height:56px;padding:7px;border-radius:var(--r-m);background:var(--well);box-shadow:inset 0 0 0 1px var(--line)}
.st-hm i{display:block;height:5px;border-radius:var(--r-pill);background:var(--line2)}
.st-hm i.a{width:40%;background:var(--accent)}
.st-hm>span{display:grid;gap:4px;align-content:start}
.st-hm-split{grid-template-columns:1fr 1.4fr}
.st-hm-split>span+span{padding:4px;border-radius:var(--r-s);background:var(--panel)}
.st-hm-cols{grid-template-columns:repeat(4,1fr)}
.st-hm-cols>span{gap:3px}
.st-row:has(.st-radios){align-items:start}
.st-radios{display:grid;gap:2px;width:340px;max-width:100%}
.st-radios label{display:grid;grid-template-columns:18px minmax(0,1fr);gap:10px;align-items:start;padding:6px 0;font-size:var(--fs-l);cursor:pointer}
.st-radios input{margin:3px 0 0;accent-color:var(--accent)}
.st-radios small{display:block;color:var(--muted);font-size:var(--fs-s);line-height:1.4}
.st-order{margin:0;padding:0 16px 8px;list-style:none}
.st-order li{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:6px 14px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line);font-size:var(--fs-l)}
.st-order li:last-child{border-bottom:0}
.st-order li>span:first-child{display:flex;flex-direction:column;gap:2px;min-width:0}
.st-order small{font-size:var(--fs-s);color:var(--muted)}
.st-order li[data-on=false]>span:first-child{color:var(--faint)}
.st-sample{margin:0 16px 14px;border:1px solid var(--line);border-radius:var(--r-m);overflow:hidden}
.st-sample .cap{padding:8px 14px;font-size:var(--fs-s);color:var(--muted);background:var(--sunken)}
.st-srow{display:grid;grid-template-columns:16px auto minmax(0,1fr) auto;gap:12px;align-items:center;min-height:40px;padding:10px 14px;border-top:1px solid var(--line);font-size:var(--fs-m)}
.st-sample[data-density=compact] .st-srow{min-height:28px;padding-top:3px;padding-bottom:3px}
.st-ex{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:0 16px 12px}
.st-ex button{display:flex;flex-direction:column;gap:3px;align-items:flex-start;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel);font:inherit;color:var(--ink);text-align:left;cursor:pointer}
.st-ex button:hover{border-color:var(--line2)}
.st-ex button[aria-pressed=true]{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.st-ex b{font-weight:var(--w-medium);font-size:var(--fs-s)}
.st-ex span{color:var(--muted);font-size:var(--fs-s)}
.st-live{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin:0 16px 14px;padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);font-size:var(--fs-m)}
.st-live b{font-weight:var(--w-medium)}
.st-tbl{border:1px solid var(--line);border-radius:var(--r-m);overflow:hidden;margin:0 16px 14px}
.st-sec>.st-tbl:first-child{margin-top:14px}
.st-stack>.st-tbl{margin:0}
.sp-acts{width:100%;max-width:1040px;margin:0 auto}
.sp-acts>.st-tbl{margin:14px 0 0}
.st-tr{display:grid;grid-template-columns:var(--cols,minmax(0,2fr) minmax(0,1.4fr) minmax(0,1fr) 112px);gap:12px;align-items:center;padding:10px 14px;border-top:1px solid var(--line);font-size:var(--fs-m);min-width:0}
.st-tr:first-child{border-top:0}
.st-tr.h{font-size:var(--fs-s);color:var(--muted);background:var(--sunken);padding-top:8px;padding-bottom:8px}
.st-td{display:flex;align-items:center;gap:8px;min-width:0;overflow-wrap:anywhere}
.st-td.end{justify-content:flex-end;gap:10px}
.st-who{display:flex;flex-direction:column;min-width:0}
.st-who b{font-weight:var(--w-medium)}
.st-who small{color:var(--muted);font-size:var(--fs-s)}
.st-who small.st-over,.st-over{color:var(--bad-ink)}
.st-holds{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:var(--fs-s)}.st-td>.st-holds{margin:0}.st-holds li{display:flex;flex-direction:column}.st-holds b{font-weight:var(--w-medium)}.st-holds small{color:var(--muted);font-size:var(--fs-s)}
.st-check{display:flex;flex-direction:column;align-items:flex-end;gap:4px;text-align:right}
.st-check small{font-size:var(--fs-s);color:var(--muted)}
.st-check small.bad{color:var(--bad-ink)}
.st-limit{display:inline-flex;align-items:center;gap:6px;color:var(--muted);font-size:var(--fs-s)}
.st-limit .field{width:120px}
.st-mono{font-family:var(--mono);font-size:var(--fs-s)}
.st-num{font-variant-numeric:tabular-nums;white-space:nowrap}
.st-make{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;align-items:center;padding:0 16px 14px}
.st-make .field{min-width:0}
.st-make>.st-note{grid-column:1/-1;order:1}
.st-write{display:grid;gap:8px;padding:0 16px 14px}
.st-write .field{width:100%;min-height:132px;resize:vertical;line-height:1.5}
.st-write .foot{display:flex;align-items:center;gap:10px}
.st-write .foot small{color:var(--muted);font-size:var(--fs-s);margin-right:auto}
.st-write .foot small.st-bad{color:var(--bad-ink)}
.st-over{margin:0;color:var(--warn-ink);font-size:var(--fs-s)}
.st-stack{display:grid;gap:6px;padding:0 16px 14px}
.st-stack details{border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.st-stack summary{cursor:pointer;padding:8px 12px;font-size:var(--fs-s)}
.st-stack summary span{color:var(--muted);margin-left:6px}
.st-stack pre,.st-opened pre{margin:0;padding:8px 12px 12px;max-height:320px;overflow:auto;white-space:pre-wrap;font-family:var(--mono);font-size:var(--fs-xs);color:var(--ink)}
.st-suggest p{margin:0;font-size:var(--fs-s);line-height:1.5}
.st-suggest span{color:var(--muted)}
.st-versions{border:1px solid var(--line);border-radius:var(--r-m);margin:0 16px 14px;padding:0}
.st-version{display:flex;align-items:center;gap:8px;padding:6px 12px;border-top:1px solid var(--line);font-size:var(--fs-s)}
.st-version span{margin-right:auto}
.st-version small{color:var(--muted);font-size:var(--fs-xs)}
.st-opened{display:grid;gap:6px;padding:0 12px 12px;border-top:1px solid var(--line)}
.st-opened .btn{justify-self:start}
.st-once{margin:0 16px 14px;padding:12px;border:1px solid var(--ok-line);background:var(--ok-bg);border-radius:var(--r-m);display:flex;flex-direction:column;gap:8px;color:var(--ok-ink);font-size:var(--fs-s)}
.st-code{display:flex;align-items:center;gap:8px;padding:6px 6px 6px 10px;border:1px solid var(--line);border-radius:var(--r-s);background:var(--sunken);min-width:0}
.st-code code{flex:1;min-width:0;font:var(--fs-s)/1.5 var(--mono);color:var(--ink);overflow-wrap:anywhere}
.st-steps{display:flex;flex-direction:column;gap:12px;padding:0 16px 16px;counter-reset:st}
.st-step{display:grid;grid-template-columns:24px minmax(0,1fr);gap:10px;counter-increment:st;font-size:var(--fs-m)}
.st-step::before{content:counter(st);width:22px;height:22px;border-radius:var(--r-pill);display:grid;place-items:center;background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line);font-size:var(--fs-xs);color:var(--muted)}
.st-step>div{display:flex;flex-direction:column;gap:6px;min-width:0}
.st-agents{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;padding:0 16px 14px}
.st-faces{display:inline-flex;gap:4px}
.st-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px;padding:0 16px 16px}
.st-card{border:1px solid var(--line);border-radius:var(--r-m);padding:12px 14px;display:flex;flex-direction:column;gap:8px;min-width:0}
.st-card .hd{display:flex;gap:10px;align-items:flex-start;min-width:0}
.st-card a.key{min-width:24px}
.st-card .hd b{font-weight:var(--w-medium);display:block}
.st-card .hd small{display:block;color:var(--muted);font-size:var(--fs-s);line-height:1.45}
.st-card .ft{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;color:var(--muted);font-size:var(--fs-s)}
.st-card .ft .sp{flex:1}
.st-rule{margin:0;padding:0 16px 12px;font-size:var(--fs-m);line-height:1.55}
.st-danger{border-color:var(--bad-line)}
.st-danger .st-h h2{color:var(--bad-ink)}
.st-mg{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:var(--r-l);overflow:hidden;background:var(--panel)}
.st-mi{display:grid;grid-template-columns:28px minmax(0,1fr) auto 14px;gap:12px;align-items:center;min-height:52px;padding:10px 14px;border-top:1px solid var(--line);color:var(--ink);text-decoration:none}
.st-mi:first-child{border-top:0}
.st-mi:hover{background:var(--hover)}
.st-mi .t b{display:block;font-weight:var(--w-medium)}
.st-mi .t small{display:block;color:var(--muted);font-size:var(--fs-s)}
.st-mi .r{color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.st-mi>svg{color:var(--muted)}
.st-hsec{font-size:var(--fs-s);font-weight:var(--w-medium);color:var(--muted);display:flex;align-items:center;gap:8px;margin:4px 0 -14px}
.st-stack>.st-hsec{margin:0}
.st-hsec .n{color:var(--faint);font-weight:400}
.st-hsec .sp{flex:1}
.st-health{display:flex;flex-wrap:wrap;align-items:center;gap:6px 18px;padding:12px 16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);font-size:var(--fs-m)}
.st-health>b{font-weight:var(--w-strong)}
.st-health>small{flex-basis:100%;color:var(--muted);font-size:var(--fs-s)}
.st-hp{display:inline-flex;align-items:center;gap:6px;color:var(--ink2)}
.st-hp i{width:8px;height:8px;border-radius:var(--r-pill);background:var(--ok-ink)}
.st-hp.warn i{background:var(--warn-ink)}.st-hp.bad i{background:var(--bad-ink)}
.st-stats{display:flex;flex-wrap:wrap;gap:6px 24px;color:var(--muted);font-size:var(--fs-m)}
.st-stats b{color:var(--ink);font-weight:var(--w-strong);margin-right:5px;font-variant-numeric:tabular-nums}
.st-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:16px}
.st-stack{display:flex;flex-direction:column;gap:10px;min-width:0}
.st-panel{border:1px solid var(--line);border-radius:var(--r-l);padding:16px;display:flex;flex-direction:column;gap:10px;min-width:0;background:var(--panel)}
.st-panel h3{margin:0;font:var(--w-strong) var(--fs-m)/1.3 var(--font);display:flex;flex-wrap:wrap;gap:4px 8px;align-items:baseline}
.st-panel h3 small{color:var(--muted);font-weight:400;font-size:var(--fs-s)}
.st-big{font:400 var(--fs-3xl)/1.05 var(--display);font-variant-numeric:tabular-nums;display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px}
.st-big small{font:400 var(--fs-s) var(--font);color:var(--muted)}
.st-bars{display:flex;align-items:flex-end;gap:2px;height:120px;border-bottom:1px solid var(--line)}
.st-bars i{flex:1;display:flex;flex-direction:column;justify-content:flex-end;min-width:0;height:100%}
.st-bars b{display:block;min-height:0}
.st-bars b.a{background:var(--violet-stroke,var(--accent));opacity:.7}
.st-bars b.p{background:var(--accent)}
.st-bars b.t{background:var(--muted);opacity:.55}
.st-axis{display:flex;justify-content:space-between;color:var(--muted);font-size:var(--fs-xs)}
.st-key{display:flex;flex-wrap:wrap;gap:4px 14px;color:var(--muted);font-size:var(--fs-s)}
.st-key span{display:inline-flex;align-items:center;gap:6px}
.st-key i{width:9px;height:9px;border-radius:var(--r-2xs);display:inline-block}
.st-find{display:grid;grid-template-columns:10px minmax(0,1fr) auto;gap:12px;align-items:start;padding:12px 14px;border-top:1px solid var(--line)}
.st-find:first-child{border-top:0}
.st-find b{font-weight:var(--w-medium);display:block}
.st-find small{display:block;color:var(--muted);font-size:var(--fs-s);line-height:1.45;margin-top:2px}
.st-dot{width:8px;height:8px;border-radius:var(--r-pill);margin-top:6px;background:var(--faint)}
.st-dot.high{background:var(--bad-ink)}.st-dot.medium{background:var(--warn-ink)}.st-dot.low{background:var(--muted)}
.st-meter{flex:1;min-width:60px;max-width:180px;height:6px;border-radius:var(--r-pill);background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line);overflow:hidden}
.st-meter i{display:block;height:100%;background:var(--accent)}
.st-meter.full i{background:var(--warn-fill)}
.st-lab>.st-meter{display:block;max-width:none;margin:7px 0 6px}
.st-ctl>.field.usd{width:92px;text-align:right}
.st-ctl .usd[aria-invalid]{border-color:var(--bad-line)}
.sb-num{font-variant-numeric:tabular-nums}
.st-key i.st-k-agents{background:var(--violet-stroke,var(--accent));opacity:.7}
.st-key i.st-k-people{background:var(--accent)}
.st-key i.st-k-tokens{background:var(--muted);opacity:.55}
.st-stats a{text-decoration:none;color:var(--muted)}
.st-stats a:hover b{text-decoration:underline}
.spr-text{display:flex;flex-direction:column;gap:8px}
.spr-text textarea{width:100%;box-sizing:border-box;font:var(--fs-s)/1.5 var(--mono);resize:vertical;min-height:120px}
.spr-acts{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.spr-acts small{color:var(--muted)}
.spr-personas{display:flex;flex-direction:column;gap:12px}
.spr-persona{border:1px solid var(--line);border-radius:var(--r-l);padding:12px 14px;display:flex;flex-direction:column;gap:10px;background:var(--panel)}
.spr-persona h3{margin:0;display:flex;align-items:baseline;gap:8px}
.spr-persona h3 small{color:var(--muted);font-size:var(--fs-s);font-weight:normal}
.spr-add .field{max-width:280px}
.spr-given{display:flex;flex-wrap:wrap;gap:6px}.spr-given .pill{gap:4px}.spr-given button{display:inline-grid;place-items:center;padding:2px;margin-right:-4px;border:0;background:none;color:var(--muted);cursor:pointer}.spr-given button:hover{color:var(--ink)}
.spr-give{display:flex;gap:8px;align-items:center;width:100%}.spr-give .field{flex:1;min-width:0}
.spr-called{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.spr-called .field{width:min(100%,220px)}
.spr-called small{color:var(--muted)}
.spr-checks{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.rec-form{display:grid;grid-template-columns:2fr 1fr 1fr auto;gap:8px;align-items:center;margin-bottom:12px}
.rec-lines{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.rec-lines li{border-left:3px solid var(--line);padding:2px 0 2px 12px}
.rec-lines li.rec-person{border-left-color:var(--accent)}
.rec-lines li small{color:var(--muted);font-size:var(--fs-s)}
.rec-lines li p{margin:2px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}
.rec-lines li.rec-tool p,.rec-lines li.rec-act p{font:var(--fs-s)/1.5 var(--mono);color:var(--muted)}
.st-wrapped{padding-top:14px}
.st-wrapped .lib,.st-wrapped section{margin:0}
.st-wrapped .acct-sec{border:0;padding:0;background:none;border-radius:0;max-width:none}
.st-wel{max-width:1040px;width:100%;margin:0 auto;display:flex;flex-direction:column;gap:28px}
.st-jf{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;align-items:end;padding:4px 16px 14px}
.st-jf label{display:flex;flex-direction:column;gap:4px;font-size:var(--fs-s);color:var(--muted);min-width:0}
.st-jf label:has(textarea){grid-column:1/-1}
.st-jf .btn{justify-self:start}
.st-jm{margin-top:6px}.st-jm summary{cursor:pointer;color:var(--accent-ink);font-size:var(--fs-s)}.st-jm .st-jf{padding:8px 0 0}
.st-jp{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:6px}.st-jp>span{font-size:var(--fs-s);color:var(--muted);text-transform:capitalize}
.st-ok{color:var(--ok-ink)}
.st-jmeter{display:flex;flex-direction:column;gap:4px;min-width:0;width:100%}.st-jsum{display:flex;align-items:center;gap:8px}.st-jmeter small{color:var(--muted);font-size:var(--fs-s)}
.st-note[role]{padding:0 0 12px}
.st-ic{width:28px;height:28px;border-radius:var(--r-m);display:grid;place-items:center;background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line);color:var(--muted);flex:none}
.st-forms{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:var(--r-l);overflow:hidden;background:var(--panel)}
.st-form{display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:14px;align-items:start;padding:16px;border-top:1px solid var(--line)}
.st-form:first-child{border-top:0}
.st-form b{font-weight:var(--w-medium);display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.st-form p{margin:4px 0 0;color:var(--muted);font-size:var(--fs-m);line-height:1.5}
.st-form .go{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}
.shell[data-read=wide]{--read-w:${READ_WIDTH.wide}px}
.shell[data-read=full]{--read-w:none}
.shell[data-read] :is(.dec-page,.dec-body){max-width:var(--read-w)}
.shell[data-read=wide] .rd-page{max-width:calc(1148px + ${READ_MORE}px)}
.shell[data-read=wide] .rd-paper{--tx:calc(644px + ${READ_MORE}px - var(--in));max-width:calc(916px + ${READ_MORE}px)}
.shell[data-read=full] :is(.rd-page,.rd-paper){max-width:none}
.shell[data-read=full] .rd-paper{--tx:100%}
.shell[data-keys=off] :is(.btn,.kbtn,.newbtn,.st-hint) kbd{display:none}
.rb .ri{position:relative}
.tabbar>a{position:relative}
.rb-badge{position:absolute;top:0;right:1px;min-width:18px;height:18px;padding:0 4px;box-sizing:border-box;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);font:600 11px/18px var(--font);text-align:center;font-variant-numeric:tabular-nums;box-shadow:0 0 0 2px var(--bg)}
.tabbar>a .rb-badge{top:0;right:auto;left:calc(50% + 4px)}
.wr-num{width:96px}
.wr-text{width:100%;min-height:120px;resize:vertical;font:var(--fs-s)/1.55 var(--font);padding:8px 10px}
.wr-mono{font-family:var(--mono)}
.wr-ex{display:flex;flex-direction:column;gap:8px;padding:12px 16px;border-top:1px solid var(--line)}
.wr-ex-h{display:flex;gap:8px;align-items:center}
.wr-ex-h .field{flex:1;min-width:0}
.wr-save{display:flex;justify-content:flex-end;padding:4px 0 24px}
@media (min-width:641px){.shell[data-density=compact] :is(.lrow,.ib-row,.drow,.mem-row,.a-row,.st-tr,.st-find){padding-top:4px;padding-bottom:4px;min-height:28px}}
@container main (max-width:860px){.st-body{padding:24px 24px 64px}.st-ex{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container main (max-width:760px){.sett,.sett.adm-menu{grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr;background:none}.sett.adm-menu>.st-nav{display:none}.st-pick,.st-pick>.vt-seg{width:100%}.st-pick>.vt-seg>button{flex:1}.st-nav{display:none}.st-pagepick{display:block}.st-body{padding:20px 16px 40px}.st-row{grid-template-columns:minmax(0,1fr)}.st-ctl{justify-content:flex-start}.st-themes{grid-template-columns:minmax(0,1fr)}.st-homes{grid-template-columns:repeat(2,minmax(0,1fr))}.st-radios{width:100%}.st-radios label{padding:10px 0}.st-order .grip{width:44px;height:44px}.st-theme{flex-direction:row;align-items:center}.st-theme .st-mini{width:96px;flex:none}.st-theme .lbl{flex:1;flex-direction:column;align-items:flex-start}.st-tr{grid-template-columns:minmax(0,1fr) auto}.st-tr.h{display:none}.st-td[data-l]{grid-column:1;color:var(--muted);font-size:var(--fs-s)}.st-td[data-l]::before{content:attr(data-l) ": ";flex:none;color:var(--faint)}.st-td.end{grid-column:2;grid-row:1}.st-tr:has(.spr-give){grid-template-columns:minmax(0,1fr)}.st-tr:has(.spr-give) .st-td.end{grid-column:1;grid-row:auto}.st-make{grid-template-columns:minmax(0,1fr)}.st-form{grid-template-columns:28px minmax(0,1fr)}.st-form .go{grid-column:1/-1;justify-content:flex-start}}
@media (max-width:640px){.st-hint,.st-keys{display:none!important}.st-ex{grid-template-columns:minmax(0,1fr)}.st-mi{min-height:56px}}
.sett.adm-wide>.st-body{max-width:none;padding:24px 24px 0}
@media (max-width:640px){.sett.adm-wide>.st-body{padding:20px 16px 0}.st-tabs>span>a{min-height:40px}}
`;
