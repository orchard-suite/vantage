/**
 * The Desk's look, which the app's Desk wears. Wide, two panes that scroll
 * on their own under the bar: one card at a time with what comes next under
 * it, and the side panel. With less room the side panel sits under the
 * card; on a phone each verdict takes the full width.
 */
export const DESK_CSS = `
.main:has(>.wrap>.desk){height:100vh;height:100dvh}
.wrap:has(>.desk){max-width:none;padding:0;gap:0;flex:1 1 0;min-height:0}
.desk{display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,340px);grid-template-rows:minmax(0,1fr);grid-template-areas:"s f";height:100%;min-height:0}
.ds{grid-area:s;overflow:auto;min-width:0;padding:28px clamp(20px,4vw,56px) 40px;display:flex;flex-direction:column;gap:18px}
.ds>*{width:100%;max-width:780px;margin-left:auto;margin-right:auto;box-sizing:border-box}
.dq-head{display:flex;flex-direction:column;gap:10px}
.dq-head h1{margin:0;font:400 var(--fs-3xl)/1.1 var(--display);color:var(--ink);letter-spacing:-.01em}
.dq-tabs{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.dq-tabs a{display:inline-flex;align-items:center;gap:6px;min-height:30px;padding:0 12px 0 10px;border-radius:var(--r-pill);font-size:var(--fs-s);color:var(--ink2);text-decoration:none;background:var(--panel);box-shadow:inset 0 0 0 1px var(--line);transition:background-color var(--d-1) var(--ease),box-shadow var(--d-1) var(--ease)}
.dq-tabs a:hover{background:var(--hover)}
.dq-tabs a[aria-current]{background:var(--raise);box-shadow:inset 0 0 0 1.5px var(--lane,var(--line2))}
.dq-tabs i{width:7px;height:7px;border-radius:var(--r-2xs);transform:rotate(45deg);background:var(--lane)}
.dq-tabs b{font-weight:var(--w-strong);font-variant-numeric:tabular-nums;color:var(--ink)}
.tb-approve{--lane:var(--lane-approve)}.tb-answer{--lane:var(--lane-answer)}.tb-decide{--lane:var(--lane-decide)}.tb-do{--lane:var(--lane-do)}.tb-check{--lane:var(--lane-tidy)}
.dq-tabs .dq-all{background:none;box-shadow:none;color:var(--muted)}
.ds-card{position:relative}
.ds-card[data-more]>.stage{box-shadow:0 7px 0 -3px var(--panel),0 7px 0 -2px var(--line),0 14px 0 -7px var(--sunken),0 14px 0 -6px var(--line)}
.stage{display:flex;flex-direction:column;gap:14px;padding:22px 24px 18px;border-radius:var(--r-xl);background:var(--raise);border:1px solid var(--line2)}
.sg-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;font-size:var(--fs-s);color:var(--muted)}
.sg-tag{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px 0 8px;border-radius:var(--r-pill);font:var(--w-medium) var(--fs-s)/1 var(--font);background:color-mix(in srgb,currentColor 13%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,currentColor 30%,transparent)}
.sg-tag span{color:var(--ink)}
.sg-of{margin-left:auto;color:var(--muted);font-variant-numeric:tabular-nums}
.sg-ask{margin:2px 0 0;font:400 var(--fs-3xl)/1.15 var(--display);letter-spacing:-.01em;color:var(--ink);overflow-wrap:anywhere;text-wrap:pretty}
.sg-by{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:-6px 0 0;font-size:var(--fs-s);color:var(--muted)}
.sg-by b{color:var(--ink2);font-weight:var(--w-medium)}
.sg-lead{margin:0;font-size:var(--fs-l);line-height:1.45;color:var(--ink);overflow-wrap:anywhere}
.sg-paper{background:var(--panel);border-color:var(--line)}
.sg-paper .sg-t{font-size:var(--fs-l)}
.sg-twin{display:flex;align-items:center;gap:10px;margin:0;padding:10px 12px;border-radius:var(--r-m);background:var(--warn-bg);box-shadow:inset 0 0 0 1px var(--warn-line);color:var(--warn-ink);font-size:var(--fs-s);line-height:1.45}
.sg-twin>span:nth-child(2){flex:1;min-width:0}
.sg-twin-eq{flex:none;display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:color-mix(in srgb,currentColor 18%,transparent);font:var(--w-strong) var(--fs-m)/1 var(--font)}
.sg-verdicts{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-top:4px}
.sg-v{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-height:56px;padding:10px 14px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel);color:var(--ink);font:inherit;text-align:left;cursor:pointer;transition:background-color var(--d-1) var(--ease),border-color var(--d-1) var(--ease)}
.sg-v:hover:not(:disabled){background:var(--hover);border-color:var(--faint)}
.sg-v:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.sg-v:disabled{opacity:.5;cursor:default}
.sg-v.primary{border-color:var(--accent);background:var(--accent-soft)}
.sg-v[aria-pressed="true"]{box-shadow:inset 0 0 0 1.5px var(--accent)}
.sg-vl{display:flex;align-items:center;gap:8px;width:100%;font:var(--w-medium) var(--fs-m)/1.3 var(--font)}
.sg-vl kbd{margin-left:auto}
.sg-vr{font-size:var(--fs-xs);color:var(--muted);line-height:1.35}
.sg-pick{display:flex;flex-direction:column;gap:10px}
.sg-confirm{display:flex;flex-wrap:wrap;gap:8px}
.sg-foot{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;padding-top:10px;border-top:1px solid var(--line)}
.sg-keys{margin-left:auto;color:var(--muted);font-size:var(--fs-xs)}
.sg-folds{display:flex;flex-direction:column;gap:8px}.sg-folds:empty{display:none}
.sg-err{margin:0;color:var(--bad-ink);font-size:var(--fs-s)}
.sg-sprout{margin:0;display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;padding:10px 12px;border:1px dashed var(--line);border-radius:var(--r-m);background:var(--panel);font-size:var(--fs-s);line-height:1.45;color:var(--ink)}
.sg-sprout>span{flex:1 1 20em;min-width:0;overflow-wrap:anywhere}
.sg-sprout small{color:var(--muted)}
.sg-sprout.changed{color:var(--muted)}
.sg-empty{align-items:flex-start;gap:6px}
.cmp{display:flex;flex-direction:column;gap:12px}
.cmp-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.cmp-side{display:flex;flex-direction:column;gap:8px;min-width:0;padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.cmp-side.cmp-first{border-top:3px solid var(--ink2)}
.cmp-side header{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:var(--fs-s);color:var(--muted)}
.cmp-side.cmp-first header>span:nth-child(2){color:var(--accent-ink);font-weight:var(--w-medium)}
.cmp-day{margin-left:auto;font-variant-numeric:tabular-nums}
.cmp-side h3{margin:0;font:var(--w-medium) var(--fs-m)/1.4 var(--font);color:var(--ink);overflow-wrap:anywhere}
.cmp-text{margin:0;font-size:var(--fs-s);line-height:1.55;color:var(--ink2);overflow-wrap:anywhere}
.cmp-text ins{text-decoration:none;color:var(--warn-ink);background:var(--warn-bg);border-radius:var(--r-2xs);padding:0 2px}
.cmp-acts{display:flex;flex-wrap:wrap;gap:8px}
.cmp-says{margin:0;font-size:var(--fs-s);color:var(--muted)}
.dq-next .dq-gh{padding:0 12px 6px}
.dq-next .dq-list,.dq-everything .dq-list{padding:0}
.dq{display:flex;flex-direction:column;gap:4px}
.dq-everything>summary{padding-left:12px}
.ds[aria-busy]{opacity:.6;transition:opacity var(--d-2) var(--ease)}
.df{grid-area:f;overflow:auto;min-width:0;border-left:1px solid var(--line);display:flex;flex-direction:column;gap:12px;padding:18px 16px 24px;background:var(--sunken)}
.dq-filter{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:6px 18px 0;font-size:var(--fs-s);color:var(--muted)}
.dq-filter .link{display:inline-flex;align-items:center;gap:4px}
.dq-grp{margin-top:6px}
.dq-gh{display:flex;align-items:baseline;gap:8px;margin:0;padding:14px 18px 6px;font:var(--w-strong) var(--fs-s)/1.2 var(--font);color:var(--ink)}
.dq-gc{font-weight:400;color:var(--faint);font-variant-numeric:tabular-nums}
.dq-gs{margin-left:auto;font:400 var(--fs-xs)/1.2 var(--font);color:var(--faint)}
.dq-list{list-style:none;margin:0;padding:0 6px}
.dq-row{position:relative;display:grid;grid-template-columns:16px minmax(0,1fr) auto;column-gap:10px;padding:9px 12px 10px 12px;border-radius:var(--r-m);transition:background-color var(--d-1) var(--ease)}
.dq-row:hover{background:var(--hover)}
.dq-row[aria-current]{background:var(--accent-soft);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 30%,transparent)}
.dq-row[aria-current]::before{content:"";position:absolute;left:-6px;top:10px;bottom:10px;width:2px;border-radius:var(--r-2xs);background:var(--accent)}
.dq-g{flex:none;margin-top:1px;overflow:visible}
.dq-g .gs{fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.dq-g .gd{stroke-dasharray:2.4 2}
.dq-g .gf{fill:currentColor}
.dq-g .gk{fill:var(--panel)}
.t-amber{color:var(--warn-ink)}.t-red{color:var(--path-red)}.t-vio{color:var(--accent-ink)}.t-blue{color:var(--path-blue)}.t-green{color:var(--path-emerald)}.t-slate{color:var(--path-slate)}
.dq-open{color:var(--ink);text-decoration:none;font:var(--w-medium) var(--fs-m)/1.35 var(--font);letter-spacing:-.006em;overflow-wrap:anywhere;text-wrap:pretty}
.dq-open::after{content:"";position:absolute;inset:0}
.dq-open:focus-visible{outline:none}.dq-row:has(.dq-open:focus-visible){box-shadow:inset 0 0 0 2px var(--accent)}
.dq-row>time{padding-top:1px;font-size:var(--fs-xs);color:var(--faint);font-variant-numeric:tabular-nums;white-space:nowrap}
.dq-sub,.dq-ask,.dq-why{grid-column:2/4;min-width:0}
.dq-sub{display:flex;align-items:center;gap:6px;margin-top:3px;font-size:var(--fs-s);color:var(--muted);white-space:nowrap;overflow:hidden}
.dq-sub .key,.dq-src{position:relative;z-index:1;flex:none}
.dq-src{font:var(--w-medium) var(--fs-xs) var(--mono);color:var(--faint);text-transform:uppercase}
.dq-and{color:var(--muted)}
.dq-st{flex:none;font-weight:var(--w-medium)}
.dq-st::before,.dq-d::before{content:"";display:inline-block;width:2px;height:2px;margin:0 6px 0 0;border-radius:50%;background:var(--faint);vertical-align:middle}
.dq-d{min-width:0;overflow:hidden;text-overflow:ellipsis}
.dq-ask{display:flex;align-items:center;gap:6px;margin-top:5px;font-size:var(--fs-s);color:var(--muted)}
.dq-ask b{flex:none;font-weight:var(--w-medium);color:var(--ink2)}
.dq-q{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dq-why{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}
.dq-tok{display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 7px;border-radius:var(--r-xs);font:var(--w-medium) var(--fs-xs)/1 var(--font);color:var(--ink2);background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line2);white-space:nowrap}
.dq-tok i{width:5px;height:5px;border-radius:50%;background:var(--faint)}
.dq-tok .tk-frees{background:var(--accent-ink)}.dq-tok .tk-u3{background:var(--path-emerald)}.dq-tok .tk-u2{background:var(--path-slate)}
.dq-tok.ms{color:var(--warn-ink);background:var(--warn-bg);box-shadow:inset 0 0 0 1px var(--warn-line)}
.dq-fold{margin:2px 6px 0}
.dq-fold>summary{display:flex;align-items:center;gap:8px;min-height:36px;padding:0 12px;border-radius:var(--r-m);color:var(--muted);font-size:var(--fs-s);cursor:pointer;list-style:none}
.dq-fold>summary::-webkit-details-marker{display:none}
.dq-fold>summary:hover{background:var(--hover);color:var(--ink2)}
.dq-fold[open]>summary>svg{transform:rotate(90deg)}
.dq-fold>.dq-list{padding:0}
.dq-none,.dq-more,.dq-load{margin:0;padding:14px 18px;color:var(--muted);font-size:var(--fs-s);display:flex;align-items:center;gap:6px}
.dq-load{margin-top:auto;border-top:1px solid var(--line)}.dq-load.over{color:var(--warn-ink)}
.dq-told{margin:0;padding:10px 20px;border-top:1px solid var(--line);font-size:var(--fs-s);color:var(--muted)}
.dq-told>summary{display:flex;align-items:center;gap:6px;min-height:32px;cursor:pointer;list-style:none}.dq-told>summary::-webkit-details-marker{display:none}
.dq-told>summary>span{margin-left:auto;font-variant-numeric:tabular-nums}
.dq-told ul{list-style:none;margin:6px 0 4px;padding:0;display:flex;flex-direction:column;gap:10px}
.dq-told li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px}
.dq-told-t{color:var(--ink2);overflow-wrap:anywhere}.dq-told-w{grid-column:1;overflow-wrap:anywhere}.dq-told time{grid-column:2;grid-row:1}.dq-told li>.ib{grid-column:2;grid-row:2;justify-self:end}
.dq-snoozed li{grid-template-columns:auto minmax(0,1fr) auto;align-items:center}.dq-snoozed .dq-told-w{grid-column:2}.dq-snoozed li>.btn{grid-column:3;grid-row:1/span 2}
.sg-end{display:flex;gap:8px;align-items:flex-start;margin:0;font-size:var(--fs-s);line-height:1.45}
.sg-end>span{color:var(--ink2)}.sg-end>svg{flex:none;margin-top:2px}
.sg-fx ul{list-style:none;margin:0;padding:10px 12px;display:flex;flex-direction:column;gap:6px;border-radius:var(--r-m);background:var(--panel);box-shadow:inset 0 0 0 1px var(--line);font-size:var(--fs-s);line-height:1.45}
.sg-fx li b{color:var(--ink);font-weight:var(--w-medium);margin-right:6px}.sg-fx li span{color:var(--ink2)}
.sg-fx li.closed span{color:var(--muted)}
.sg-sum{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sg-said-line{display:flex;align-items:center;gap:8px;margin:0 0 12px;padding:8px 12px;border-radius:var(--r-m);background:var(--panel);box-shadow:inset 0 0 0 1px var(--line);font-size:var(--fs-s)}
.sg-said-line>span{flex:1;min-width:0;color:var(--ink2)}.sg-said-line>svg{color:var(--path-emerald);flex:none}
.sg-said{display:flex;flex-direction:column;gap:8px}
.sg-ask .sg-prose{font:var(--fs-l)/1.5 var(--font);color:var(--ink);max-width:80ch}
.sg-ask .sg-prose>*{margin:0 0 10px}.sg-ask .sg-prose>:last-child{margin-bottom:0}
.sg-ask .sg-prose a{color:var(--accent-ink);text-decoration:underline;text-underline-offset:2px}
.sg-said .sg-prose{padding:12px 14px;border-radius:var(--r-l);background:var(--panel);box-shadow:inset 0 0 0 1px var(--line)}
.stage .sg-h{font:var(--w-strong) var(--fs-xs)/1.2 var(--font);letter-spacing:.04em;text-transform:uppercase;color:var(--faint)}
.sg-h time{margin-left:auto;text-transform:none;letter-spacing:0;font-weight:400}
.sg-moves{display:flex;flex-direction:column;gap:10px}
.sg-stats{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));border-radius:var(--r-l);box-shadow:inset 0 0 0 1px var(--line);overflow:hidden}
.sg-stat{display:flex;flex-direction:column;gap:2px;padding:12px 14px;min-width:0}.sg-stat+.sg-stat{box-shadow:inset 1px 0 0 var(--line)}
.sg-stat b{font:var(--w-strong) var(--fs-xl)/1.1 var(--font);letter-spacing:var(--tight);color:var(--ink);font-variant-numeric:tabular-nums}
.sg-stat em{margin-left:4px;font:var(--w-medium) var(--fs-s) var(--font);font-style:normal;color:var(--muted);letter-spacing:0}
.sg-stat span{font-size:var(--fs-s);color:var(--muted);overflow-wrap:anywhere}
.sg-chain{position:relative;list-style:none;margin:4px 0 0;padding:0}
.sg-chain::before{content:"";position:absolute;left:5px;top:14px;bottom:14px;width:1px;background:linear-gradient(var(--accent),var(--line2) 20%,var(--line2) 80%,var(--path-amber))}
.sg-chain li{position:relative;display:grid;grid-template-columns:22px minmax(0,1fr) auto;align-items:center;gap:8px;padding:6px 0;font-size:var(--fs-m);color:var(--ink2)}
.sg-chain li>i{position:relative;z-index:1;width:11px;height:11px;border-radius:50%;background:var(--bg);box-shadow:0 0 0 1.5px var(--line2)}
.sg-chain li.in{padding-left:18px}.sg-chain li.in .sg-cx{font-size:var(--fs-s)}
.sg-chain li.you>i{background:var(--accent);box-shadow:0 0 0 4px var(--accent-soft)}
.sg-chain li.you .sg-cx{color:var(--ink);font-weight:var(--w-medium)}
.sg-chain li.ms>i{border-radius:var(--r-2xs);transform:rotate(45deg) scale(.85);background:var(--path-amber);box-shadow:0 0 0 4px var(--warn-bg)}
.sg-chain li.ms .sg-cx{color:var(--warn-ink);font-weight:var(--w-medium)}
.sg-cx{display:flex;align-items:center;gap:8px;min-width:0}.sg-cx>span{min-width:0;overflow-wrap:anywhere}
.sg-cm{font-size:var(--fs-s);color:var(--faint);white-space:nowrap}
.sg-card,.sg-board,.sg-why,.sg-std,.sg-against{border:1px solid var(--line);border-radius:var(--r-l);padding:14px 16px;background:var(--panel);display:flex;flex-direction:column;gap:8px;min-width:0}
.stage h3{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0;font:var(--w-medium) var(--fs-m)/1.3 var(--font);color:var(--ink2)}
.sg-card>header,.sg-board>header{display:flex;flex-wrap:wrap;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-s)}
.sg-board>header b{color:var(--ink);font-weight:var(--w-medium)}
.sg-t{margin:0;font-weight:var(--w-medium);line-height:1.45;overflow-wrap:anywhere}
.sg-ex{margin:0;color:var(--ink2);line-height:1.5;overflow-wrap:anywhere}
.sg-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;margin:0;color:var(--muted);font-size:var(--fs-s)}
.sg-pill{display:inline-flex;align-items:center;padding:1px 8px;border-radius:var(--r-pill);border:1px solid var(--line);background:var(--sunken);color:var(--ink2);font-size:var(--fs-xs);font-weight:var(--w-medium)}
.sg-line{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;margin:0;font-size:var(--fs-l);line-height:1.45}
.sg-list{margin:0;padding-left:18px;color:var(--ink2);overflow-wrap:anywhere}
.sg-prose{min-width:0;overflow-wrap:anywhere;color:var(--ink2)}
.sg-prose>:first-child{margin-top:0}.sg-prose>:last-child{margin-bottom:0}
.sg-prose pre{max-width:100%;overflow-x:auto;overflow-wrap:normal;padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);box-shadow:inset 0 0 0 1px var(--line);font:400 var(--fs-s)/1.6 var(--mono)}
.sg-prose pre code{padding:0;background:none;font:inherit;white-space:pre}
.sg-against{background:var(--sunken);border-left:3px solid var(--warn-line)}
.sg-warn{display:flex;gap:8px;align-items:flex-start;margin:0;padding:10px 12px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink)}
.sg-changes{display:grid;gap:8px}
.sg-change{display:flex;align-items:flex-start;gap:10px;padding:10px 4px;border:0;border-top:1px solid var(--line);border-radius:0;background:none;cursor:pointer;min-width:0}
.sg-change.ch-drop{border-color:var(--bad-line);background:var(--bad-bg)}
.sg-change.ch-done{border-color:var(--ok-line);background:var(--ok-bg)}
.sg-cn{color:var(--ink2);line-height:1.45;overflow-wrap:anywhere}
.sg-cp{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:var(--fs-s);color:var(--muted);overflow-wrap:anywhere}
.sg-change input{margin-top:3px;flex:none}
.sg-ch{display:flex;flex-direction:column;gap:4px;min-width:0}
.sg-cl{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:var(--fs-s);color:var(--muted)}
.sg-new{font:var(--w-medium) var(--fs-s) var(--mono);color:var(--add)}
.sg-id{font-family:var(--mono)}
.sg-ct{line-height:1.45;overflow-wrap:anywhere}
.sg-diff{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:var(--fs-s);color:var(--muted)}
.sg-diff del{color:var(--bad-ink)}.sg-diff ins{text-decoration:none;color:var(--ok-ink);font-weight:var(--w-medium)}
.sg-facts{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:8px 16px;margin:0;font-size:var(--fs-s)}
.sg-facts dt{color:var(--muted)}.sg-facts dd{margin:0;color:var(--ink2);overflow-wrap:anywhere}
.sg-quote{margin:0;padding:4px 0 4px 14px;border-left:3px solid var(--line2);font-size:var(--fs-l);line-height:1.5;overflow-wrap:anywhere}
.sg-how{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);min-width:0}
.sg-how>summary{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;min-height:44px;padding:8px 16px;box-sizing:border-box;cursor:pointer;list-style:none;color:var(--muted);font-size:var(--fs-s)}
.sg-how>summary::-webkit-details-marker{display:none}
.sg-how>summary b{color:var(--ink);font-weight:var(--w-medium)}
.sg-how[open]>summary>svg{transform:rotate(90deg)}
.sg-steps{list-style:none;margin:0;padding:0 16px 8px;display:flex;flex-direction:column;gap:6px}
.sg-steps li{display:grid;grid-template-columns:24px minmax(0,1fr) auto;gap:8px;align-items:baseline;font-size:var(--fs-s)}
.sg-n{color:var(--muted);font-variant-numeric:tabular-nums}
.sg-step{min-width:0;overflow-wrap:anywhere;color:var(--ink2)}
.sg-steps time{color:var(--muted);white-space:nowrap}
.sg-how>.sg-meta{padding:0 16px 12px}
.sg-note{display:flex;flex-direction:column;gap:6px}
.sg-needs{border:0;margin:0;padding:10px 12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px 12px;border-radius:var(--r-m);background:var(--panel);box-shadow:inset 0 0 0 1px var(--line)}
.sg-needs legend{padding:0;margin-bottom:4px;font-size:var(--fs-s);font-weight:var(--w-medium);color:var(--ink)}
.sg-need{display:flex;flex-direction:column;gap:4px;min-width:0}
.sg-need .field{width:100%;box-sizing:border-box}
.sg-wait{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;font-size:var(--fs-s);color:var(--warn-ink)}
.sg-nl{font-size:var(--fs-s);font-weight:var(--w-medium);color:var(--ink2)}
.sg-nwhy{font-size:var(--fs-xs);color:var(--muted)}
.sg-sug{grid-column:1/-1;margin:0;font-size:var(--fs-s);color:var(--ink2)}
.sg-note textarea{width:100%;box-sizing:border-box;min-height:84px;resize:vertical}
.df-head{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-s)}
.df-head h2{margin:0;font:var(--w-strong) var(--fs-l)/1.2 var(--font);color:var(--ink)}
.df-head .link{margin-left:auto}
.df-spend{font-variant-numeric:tabular-nums}
.df .fcards{grid-template-columns:minmax(0,1fr)}
.df-sub{margin:8px 0 0;font:var(--w-medium) var(--fs-s) var(--font);color:var(--muted)}
.df-none{margin:0;color:var(--muted);font-size:var(--fs-s);line-height:1.5}
.dj{display:flex;flex-direction:column;gap:8px;padding-bottom:14px;border-bottom:1px solid var(--line)}
.dj-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.dj-run,.dj-act{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel);font-size:var(--fs-s)}
.dj-top{display:flex;align-items:center;gap:8px;min-width:0}
.dj-top time{margin-left:auto;color:var(--muted);white-space:nowrap}
.dj-top .link{min-width:0;overflow-wrap:anywhere}
.dj-made{display:flex;flex-wrap:wrap;gap:4px 10px}
.dj-by,.dj-n{color:var(--muted)}
.dj-acts{display:flex;gap:6px}
.dj-seen{align-self:flex-start}
.df-parts{position:sticky;top:-18px;z-index:1;align-self:stretch;background:var(--sunken)}.vt-seg.df-parts{flex-wrap:wrap;width:auto}.df-parts>button{flex:1 1 auto}
.df-sum{display:flex;align-items:center;gap:8px;margin:0;color:var(--muted);font-size:var(--fs-s)}.df-sum .link{margin-left:auto}
.dj-lines summary{cursor:pointer;color:var(--muted);font-size:var(--fs-s)}.dj-lines .crit-list{margin:6px 0 0}
.dj-pics{display:flex;gap:6px;flex-wrap:wrap}.dj-pics img{display:block;width:72px;height:54px;object-fit:cover;border:1px solid var(--line);border-radius:var(--r-s)}
.dj-filters{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.dj-filters .field{min-width:0}
.dj-act.fresh{border-color:var(--accent);box-shadow:inset 3px 0 0 var(--accent-soft)}
.dv-day{display:flex;flex-direction:column;gap:6px}.dv-day+.dv-day{margin-top:10px}
.dv-run>summary{cursor:pointer;list-style:none}.dv-run>summary::-webkit-details-marker{display:none}.dv-run[open]>summary{margin-bottom:6px}
.dv-what{min-width:0;overflow-wrap:anywhere}
.dv-things{display:flex;flex-direction:column;gap:4px;margin:0 0 6px}.dv-kind{display:flex;flex-wrap:wrap;gap:4px 10px}
.dv-acts{list-style:none;margin:0 0 6px;padding:0;display:flex;flex-direction:column;gap:4px}
.dv-undo{display:flex;flex-direction:column;gap:6px}.dv-plan{margin:0;padding-left:18px;color:var(--muted)}
.df-jump{display:none}
@container main (max-width:1099px){
.main:has(>.wrap>.desk){height:auto}
.wrap:has(>.desk){flex:none}
.desk{display:flex;flex-direction:column;height:auto}
.ds{overflow:visible;padding:20px 16px 8px}
.df{max-height:none;overflow:visible;border:0;margin-top:8px;background:none;padding:12px 16px 24px}
.df-jump{display:flex;flex-wrap:wrap;gap:6px;padding:0 16px 8px}.df-jump .btn{min-height:44px;flex:1 0 auto}.df-jump [aria-pressed="true"]{color:var(--ink);border-color:var(--line)}
.df-parts{position:static}
}
@container main (max-width:599px){
.stage{padding:16px;gap:12px}
.sg-ask{font-size:var(--fs-xl)}
.sg-verdicts{grid-template-columns:minmax(0,1fr)}
.sg-v{min-height:52px}
.sg-v kbd,.sg-keys,.sg-foot kbd{display:none}
.cmp-pair{grid-template-columns:minmax(0,1fr)}
.cmp-acts .btn,.sg-confirm .btn{flex:1 1 100%;min-height:48px;justify-content:center}
.sg-foot .btn{min-height:44px}
.sg-stats{grid-template-columns:minmax(0,1fr)}.sg-stat+.sg-stat{box-shadow:inset 0 1px 0 var(--line)}
.dj-filters{grid-template-columns:minmax(0,1fr)}
.dv-run>summary{min-height:44px}
.dq-row{padding:12px}
.dq-q{white-space:normal}
.dq-tabs a{min-height:44px}
.desk :is(.fc-item,.sg-card>header,.sg-meta,.sg-step,.df-head,.sg-head,.sg-twin) a{display:inline-flex;align-items:center;min-height:44px;min-width:44px}
}
`;
