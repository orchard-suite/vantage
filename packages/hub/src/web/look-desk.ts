/**
 * The Desk's look (desk-page.ts, desk-stage.ts). Wide, three panes that
 * scroll on their own under the bar: the queue, the stage, the Floor. With
 * less room the Floor sits under the queue; on a phone the page is one
 * column: the count and tabs, one review card with its acts full width,
 * then what comes next, then the Floor.
 */
export const DESK_CSS = `
.main:has(>.wrap>.desk){height:100vh;height:100dvh}
.wrap:has(>.desk){max-width:none;padding:0;gap:0;flex:1 1 0;min-height:0}
.desk{display:grid;grid-template-columns:minmax(320px,400px) minmax(0,1fr) minmax(280px,340px);grid-template-rows:minmax(0,1fr);grid-template-areas:"q s f";height:100%;min-height:0}
.dq{grid-area:q;overflow:auto;min-width:0;border-right:1px solid var(--line);display:flex;flex-direction:column}
.ds{grid-area:s;overflow:auto;min-width:0;padding:22px clamp(20px,3vw,40px) 0}
.ds[aria-busy]{opacity:.6;transition:opacity var(--d-2) var(--ease)}
.df{grid-area:f;overflow:auto;min-width:0;border-left:1px solid var(--line);display:flex;flex-direction:column;gap:12px;padding:18px 16px 24px;background:var(--sunken)}
.dq-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;padding:20px 20px 12px}
.dq-head h1{margin:0;font:650 var(--fs-2xl)/1.2 var(--display);letter-spacing:-.01em}
.dq-sub{display:inline-flex;gap:10px;color:var(--muted);font-size:var(--fs-s)}
.dq-of{display:none}
.dq>.vt-seg{margin:0 16px 12px;width:auto;max-width:none}
.dq>.vt-seg>a{flex:1 1 0;padding:4px 6px}
.dq-filter{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:0 20px 10px;font-size:var(--fs-s);color:var(--muted)}
.dq-filter .link{display:inline-flex;align-items:center;gap:4px}
.dq-next{display:none}
.dq-list{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.dq-row{position:relative;display:grid;grid-template-columns:20px minmax(0,1fr);gap:5px 12px;padding:14px 20px;border-bottom:1px solid var(--line);transition:background-color var(--d-1) var(--ease)}
.dq-row:hover{background:var(--hover)}
.dq-row[aria-current]{background:var(--accent-soft);box-shadow:inset 3px 0 0 var(--accent)}
.dq-mark{grid-row:1/4;display:flex;justify-content:center;padding-top:2px}
.dq-pair{display:inline-flex}.dq-pair>.seal+.seal{margin-left:-5px}
.dq-ico{display:inline-flex;color:var(--muted)}
.dq-top{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px;min-width:0;font-size:var(--fs-s);color:var(--muted)}
.dq-top time{margin-left:auto;font-variant-numeric:tabular-nums}
.dq-lane{font:var(--w-strong) var(--fs-xs)/1.4 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase}
.lane-decide{color:color-mix(in srgb,var(--path-violet) 70%,var(--ink))}
.lane-approve{color:var(--accent-ink)}
.lane-answer{color:var(--warn-ink)}
.lane-check{color:var(--ok-ink)}
.dq-and,.dq-src{color:var(--muted)}
.dq-open{color:var(--ink);text-decoration:none;font-size:var(--fs-m);line-height:1.45;overflow-wrap:anywhere;text-wrap:pretty}
.dq-open::after{content:"";position:absolute;inset:0}
.dq-open:focus-visible{outline:none}.dq-row:has(.dq-open:focus-visible){box-shadow:inset 0 0 0 2px var(--accent)}
.dq-row .key{position:relative;z-index:1}
.dq-who{display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px;min-width:0;font-size:var(--fs-s);color:var(--muted)}
.dq-who b{font-weight:var(--w-medium);color:var(--ink2);white-space:nowrap}
.dq-where{min-width:0;overflow-wrap:anywhere}
.dq-none,.dq-more,.dq-load{margin:0;padding:14px 20px;color:var(--muted);font-size:var(--fs-s);display:flex;align-items:center;gap:6px}
.dq-load{margin-top:auto;border-top:1px solid var(--line)}.dq-load.over{color:var(--warn-ink)}
.dq-told{margin:0;padding:10px 20px;border-top:1px solid var(--line);font-size:var(--fs-s);color:var(--muted)}
.dq-told>summary{display:flex;align-items:center;gap:6px;min-height:32px;cursor:pointer;list-style:none}.dq-told>summary::-webkit-details-marker{display:none}
.dq-told>summary>span{margin-left:auto;font-variant-numeric:tabular-nums}
.dq-told ul{list-style:none;margin:6px 0 4px;padding:0;display:flex;flex-direction:column;gap:10px}
.dq-told li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px}
.dq-told-t{color:var(--ink2);overflow-wrap:anywhere}.dq-told-w{grid-column:1;overflow-wrap:anywhere}.dq-told time{grid-column:2;grid-row:1}
.stage{display:flex;flex-direction:column;gap:18px;max-width:980px;margin:0 auto;min-height:100%}
.sg-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font-size:var(--fs-s);color:var(--muted)}
.sg-by{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.sg-by b{color:var(--ink);font-weight:var(--w-medium)}
.sg-key{margin-left:auto;display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border:1px solid var(--line);border-radius:var(--r-pill)}
.sg-head .sg-of,.sg-head .dq-lane{display:none}
.sg-title{margin:0;font:650 var(--fs-2xl)/1.25 var(--display);letter-spacing:-.01em;overflow-wrap:anywhere;text-wrap:pretty}
.sg-card,.sg-side,.sg-board,.sg-pick,.sg-why,.sg-std,.sg-against{border:1px solid var(--line);border-radius:var(--r-l);padding:14px 16px;background:var(--panel);display:flex;flex-direction:column;gap:8px;min-width:0}
.stage h3{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0;font:var(--w-medium) var(--fs-m)/1.3 var(--font);color:var(--ink2)}
.sg-card>header,.sg-side>header,.sg-board>header{display:flex;flex-wrap:wrap;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-s)}
.sg-board>header b{color:var(--ink);font-weight:var(--w-medium)}
.sg-t{margin:0;font-weight:var(--w-medium);line-height:1.45;overflow-wrap:anywhere}
.sg-ex{margin:0;color:var(--ink2);line-height:1.5;overflow-wrap:anywhere}
.sg-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;margin:0;color:var(--muted);font-size:var(--fs-s)}
.sg-pill{display:inline-flex;align-items:center;padding:1px 8px;border-radius:var(--r-pill);border:1px solid var(--line);background:var(--sunken);color:var(--ink2);font-size:var(--fs-xs);font-weight:var(--w-medium)}
.sg-line{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;margin:0;font-size:var(--fs-l);line-height:1.45}
.sg-list{margin:0;padding-left:18px;color:var(--ink2);overflow-wrap:anywhere}
.sg-lead{margin:0;font-size:var(--fs-l);line-height:1.5;color:var(--ink);overflow-wrap:anywhere}
.sg-prose{min-width:0;overflow-wrap:anywhere;color:var(--ink2)}
.sg-prose>:first-child{margin-top:0}.sg-prose>:last-child{margin-bottom:0}
.sg-sides{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:12px}
.sg-side blockquote{margin:0;padding:8px 12px;border-left:3px solid var(--bad-line);background:var(--bad-bg);color:var(--ink);border-radius:var(--r-s);line-height:1.5}
.sg-patch{display:flex;flex-direction:column;border-radius:var(--r-m);overflow:hidden;font:var(--fs-s)/1.55 var(--mono)}
.sg-patch del,.sg-patch ins{display:block;padding:8px 12px;text-decoration:none;overflow-wrap:anywhere}
.sg-patch del{background:var(--bad-bg);color:var(--bad-ink)}.sg-patch ins{background:var(--ok-bg);color:var(--ok-ink)}
.sg-against{background:var(--warn-bg);border-color:var(--warn-line)}.sg-against h3{color:var(--warn-ink)}
.sg-warn{display:flex;gap:8px;align-items:flex-start;margin:0;padding:10px 12px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink)}
.sg-changes{display:grid;gap:8px}
.sg-change{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border:1px dashed var(--accent);border-radius:var(--r-m);background:var(--accent-soft);cursor:pointer;min-width:0}
.sg-change.ch-drop{border-color:var(--bad-line);background:var(--bad-bg)}
.sg-change input{margin-top:3px;flex:none}
.sg-ch{display:flex;flex-direction:column;gap:4px;min-width:0}
.sg-cl{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:var(--fs-s);color:var(--muted)}
.sg-new{font:var(--w-medium) var(--fs-s) var(--mono);color:var(--accent-ink)}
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
.sg-nl{font-size:var(--fs-s);font-weight:var(--w-medium);color:var(--ink2)}
.sg-note textarea{width:100%;box-sizing:border-box;min-height:84px;resize:vertical}
.sg-bar{position:sticky;bottom:0;z-index:2;display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:auto;padding:14px 0 18px;background:var(--panel);border-top:1px solid var(--line)}
.sg-bar kbd{margin-left:2px}
.sg-keys{margin-left:auto;color:var(--muted);font-size:var(--fs-s)}
.sg-err{margin:-10px 0 12px;color:var(--bad-ink);font-size:var(--fs-s)}
.sg-empty{justify-content:center;align-items:center;text-align:center;min-height:50%;gap:8px}
.df-head{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-s)}
.df-head h2{margin:0;font:var(--w-strong) var(--fs-l)/1.2 var(--display);color:var(--ink)}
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
@container main (max-width:1279px){.desk{grid-template-columns:minmax(300px,380px) minmax(0,1fr);grid-template-rows:minmax(0,1fr) minmax(0,auto);grid-template-areas:"q s" "f s"}.df{max-height:42dvh;border-left:0;border-right:1px solid var(--line);border-top:1px solid var(--line)}}
@container main (max-width:899px){
.main:has(>.wrap>.desk){height:auto}
.wrap:has(>.desk){flex:none}
.desk{display:flex;flex-direction:column;height:auto}
.desk>*,.dq>*{flex-shrink:0}
.dq{display:contents}
.dq-head{order:0;padding:18px 16px 10px}.dq>.vt-seg{order:1;margin:0 16px 14px}.dq-filter{order:3;margin:14px 16px 0}
.dq-of{display:inline}
.ds{order:2;padding:0 16px;overflow:visible}
.dq-next{display:block;order:3;margin:22px 16px 8px;font:var(--w-medium) var(--fs-m) var(--font);color:var(--muted)}
.dq-list{order:4;margin:0 16px;border:1px solid var(--line);border-radius:var(--r-l);overflow:hidden}
.dq-list>.dq-row[aria-current]{display:none}
.dq-none,.dq-more,.dq-load,.dq-told{order:5;padding:12px 16px}
.dq-row{padding:14px 16px}
.df{order:6;max-height:none;overflow:visible;border:0;margin-top:18px;background:none;padding:12px 16px 24px}
.stage{min-height:0;border:1px solid var(--line);border-radius:var(--r-xl);padding:16px;background:var(--raise);gap:14px}
.sg-head .dq-lane{display:inline;margin-left:auto}
.sg-key{margin-left:0;order:2;flex-basis:auto}
.sg-title{font-size:var(--fs-xl)}
.sg-bar{position:static;flex-direction:column;align-items:stretch;padding:4px 0 0;border-top:0;background:none}
.sg-bar .btn{width:100%;min-height:48px;justify-content:center}
.sg-bar kbd,.sg-keys{display:none}
.sg-err{margin:0}
.sg-steps li{align-items:center}.sg-step{display:flex;flex-wrap:wrap;align-items:center;column-gap:6px}
.desk :is(.fc-item,.sg-key,.sg-side>header,.sg-card>header,.sg-meta,.sg-step,.df-head) a{display:inline-flex;align-items:center;min-height:44px;min-width:44px}
}
`;
