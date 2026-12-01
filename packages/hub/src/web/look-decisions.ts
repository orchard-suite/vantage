/** The decision records: the registry list on the workspace page and the page of one record (decisions-page.ts). */
export const DECISIONS_CSS = `
.reg-bar{display:flex;flex-direction:column;gap:10px;margin-bottom:14px}
.reg-filters{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.reg-filters .chip{text-decoration:none}
.reg-label{min-width:64px;font-size:var(--fs-s);color:var(--muted)}
.reg-filters .chip .n{font:510 var(--fs-xs) var(--mono);color:var(--muted)}
.reg-filters .sep{width:1px;height:20px;background:var(--line);margin:0 4px}
.reg-search{display:flex;gap:8px;align-items:center;max-width:420px}
.reg-search .field{flex:1;height:30px}
.dec-row{display:grid;grid-template-columns:16px 76px minmax(0,1fr) auto;align-items:start;gap:12px;padding:10px 12px;border-radius:var(--r-m);color:inherit;text-decoration:none;transition:background-color var(--d-1) var(--ease)}
.dec-row:hover{background:var(--hover)}
.dec-row>.seal,.dec-row>.ib-key{margin-top:2px}
.dec-row .t{display:flex;flex-direction:column;gap:3px;min-width:0}
.dec-row .t b{font-weight:var(--w-medium);font-size:var(--fs-m);line-height:1.4;text-wrap:pretty}
.dec-row .t span{font-size:var(--fs-s);color:var(--muted)}
.dec-row .t .dec-lead{font-size:var(--fs-m);color:var(--ink2);line-height:1.45}
.dec-row time{font-size:var(--fs-s);color:var(--muted);white-space:nowrap;line-height:20px}
.dec-row.gone .t b{color:var(--muted)}
.rows>.dec-row-rule{padding:0 12px 12px 132px}
@media (max-width:640px){.dec-row{grid-template-columns:16px minmax(0,1fr) auto}.dec-row>.ib-key{display:none}.rows>.dec-row-rule{padding-left:40px}}
.rec{display:grid;grid-template-columns:minmax(0,1fr) minmax(260px,300px);grid-template-rows:repeat(12,auto) 1fr;column-gap:48px;row-gap:0;max-width:1160px}
.rec>:not(.rec-rail){grid-column:1;min-width:0;max-width:760px;margin:0 0 24px}
.rec>:empty{display:none}
.rec-rail{grid-column:2;grid-row:1/-1;display:flex;flex-direction:column;gap:24px;min-width:0;padding-left:24px;border-left:1px solid var(--line)}
.rec-head{display:flex;flex-direction:column;gap:10px}
.rec-kick{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:0;font-size:var(--fs-s);color:var(--muted)}
.rec-kick>span+span:not(.ib-key)::before{content:"·";margin-right:10px;color:var(--faint)}
.rec-kick>.ib-key+span::before{content:none!important}
.rec-kick>.seal,.rec-kick>.ring{transform:scale(1.35);margin-right:4px}
.rec-head h1,.ib-head h1,.sp-words h1,.part-head h1,.item-head h1,.tab-intro>h2:first-child{font-family:var(--display);font-weight:650;letter-spacing:-.015em}
.ib-head h1,.sp-words h1,.part-head h1,.tab-intro>h2:first-child{font-size:28px;line-height:1.2}
.rec-head h1{margin:0;font-size:30px;line-height:1.18}
.rec-jumps{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
.rec-jumps a{display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 10px;border:1px solid var(--line);border-radius:var(--r-pill);font:var(--w-medium) var(--fs-s) var(--font);color:var(--ink2);text-decoration:none}
.rec-jumps a:hover{background:var(--hover);border-color:var(--line2)}
.rec-jumps a span{color:var(--muted);font-weight:400;font-variant-numeric:tabular-nums}
.rl-sec{scroll-margin-top:64px}
.rec-lead{margin:4px 0 0;padding-left:16px;border-left:3px solid var(--accent);font:500 19px/1.45 var(--display);letter-spacing:-.008em;color:var(--ink2);text-wrap:pretty}
.rec-decision{color:var(--ink)}
.rec-decision p,.rec-decision ul,.rec-decision ol{margin:0 0 10px}
.rec-decision h3{margin:18px 0 4px;font:var(--w-strong) 15px/1.4 var(--font);color:var(--ink)}
.rec-decision .v-table,.rec-body .v-table{overflow-x:auto;margin:0 0 12px}
.rec-decision table,.rec-body table{border-collapse:collapse;font-size:var(--fs-s);line-height:1.45;min-width:100%}
.rec-decision td code,.rec-body td code{white-space:nowrap;overflow-wrap:normal}
.rec-decision th,.rec-decision td{border-bottom:1px solid var(--line);padding:6px 10px 6px 0;text-align:left;vertical-align:top}
.rec-decision th{font-weight:var(--w-strong);color:var(--ink)}
.rec-decision code,.rec-body code{overflow-wrap:anywhere;font:510 .9em var(--mono);font-variant-ligatures:none;font-feature-settings:"calt" 0,"liga" 0;padding:1px 4px;border-radius:var(--r-xs);background:var(--sunken)}
.ib-pane .rec-rule{top:8px}
.rec-body{font-size:15px;line-height:1.65;color:var(--ink2)}
.rec-body h2,.rec-around h2{margin:28px 0 8px;font:var(--w-strong) var(--fs-l) var(--font);color:var(--ink);letter-spacing:var(--tight)}
.rec-body>h2:first-child{margin-top:0}
.rec-around{display:flex;flex-direction:column;border-top:1px solid var(--line);padding-top:6px}
.rec-rule{position:sticky;top:54px;z-index:4;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;box-shadow:var(--shadow);border:1px solid var(--warn-line);border-radius:var(--r-l);background:var(--warn-bg);color:var(--warn-ink)}
.rec-rule>p{flex:1 1 240px;margin:0}
.rec-rev{flex:1 1 100%;margin:0;padding:10px 12px;border-radius:var(--r-m);background:var(--sunken);color:var(--ink);font:var(--fs-s)/1.5 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere;max-height:360px;overflow:auto}
.rec-rev .add{display:block;background:var(--ok-bg);color:var(--ok-ink)}
.rec-rev .del{display:block;background:var(--bad-bg);color:var(--bad-ink)}
.rec-rule .dec-decline>form{flex-basis:100%}
.rec-rule .btn:not(.primary){background:var(--panel);border-color:var(--warn-line);color:var(--ink)}
.rec-props .since,.rec-props .none{color:var(--muted)}
.rec-props{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:8px 16px;margin:0;font-size:var(--fs-s);line-height:22px;align-items:start}
.rec-props dt{color:var(--muted)}
.rec-props dd{margin:0;min-height:22px;display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;color:var(--ink);overflow-wrap:anywhere}
.rec-props dd>.seal{align-self:center}
.rl-who{display:flex;align-items:center;gap:6px;width:100%;min-width:0}
.rl-who>.avatar{width:20px;height:20px;font-size:9px;flex:none}
.rl-who>span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rl-was{color:var(--muted)}
.cite{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--panel);font:var(--w-medium) var(--fs-s) var(--mono);color:var(--ink);cursor:pointer}
.cite svg{color:var(--muted)}
.cite.soft{border-color:var(--ok-line);background:var(--ok-bg);color:var(--ok-ink)}
.rec-links{display:flex;flex-direction:column;gap:22px}
.rl-sec>h2{display:flex;align-items:center;gap:8px;margin:0 0 6px;font:var(--w-strong) var(--fs-s) var(--font);color:var(--ink2)}
.rl-sec>h2>span{color:var(--muted);font-weight:400}
.rl-row{display:grid;grid-template-columns:16px minmax(0,1fr);gap:10px;padding:7px 8px;margin:0 -8px;border-radius:var(--r-m);color:var(--ink);text-decoration:none;transition:background-color var(--d-1) var(--ease)}
.rl-row:hover{background:var(--hover)}
.rl-row>.seal,.rl-row>.ring,.rl-row>.rl-ico{margin-top:1px}
.rl-ico{display:inline-flex;color:var(--muted)}
.rl-t{display:flex;flex-direction:column;gap:2px;min-width:0;font-size:var(--fs-s)}
.rl-t b{font-weight:var(--w-medium);line-height:1.4}
.rl-t>span{display:flex;flex-wrap:wrap;gap:2px 8px;color:var(--muted)}
.rl-more>summary{list-style:none;cursor:pointer;padding:6px 0 2px 26px;font-size:var(--fs-s);color:var(--accent-ink)}
.rl-more>summary::-webkit-details-marker{display:none}
.rl-more[open]>summary{display:none}
.rl-hidden,.rl-none{margin:4px 0 0;font-size:var(--fs-s);color:var(--muted)}
.ib-pane .rec-head>.crumbs{display:none}

@media (max-width:1080px){.rec{display:flex;flex-direction:column;gap:22px}.rec>:not(.rec-rail){margin:0}}
@media (max-width:1080px){.rec-rail{display:contents}.rec>*,.rec-rail>*{order:3}.rec>.rec-head{order:0}.rec>.banner,.rec>.rec-rule,.rec>.item-wait{order:1}.rec-rail>.item-acts,.rec-rail>.item-when{order:2}.rec-rail>.rec-props{order:2}.rec-props{padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-l)}.rec-links{order:5!important;padding-top:18px;border-top:1px solid var(--line)}.rec-around{order:6!important}}
.ib-pane .rec{display:flex;flex-direction:column;gap:22px}.ib-pane .rec>:not(.rec-rail){margin:0}
.ib-pane .rec-rail{display:contents}.ib-pane .rec>*,.ib-pane .rec-rail>*{order:3}.ib-pane .rec>.rec-head{order:0}.ib-pane .rec>.banner,.ib-pane .rec>.rec-rule,.ib-pane .rec>.item-wait{order:1}.ib-pane .rec-rail>.item-acts,.ib-pane .rec-rail>.item-when{order:2}.ib-pane .rec-rail>.rec-props{order:2}.ib-pane .rec-props{padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-l)}.ib-pane .rec-links{order:5!important;padding-top:18px;border-top:1px solid var(--line)}.ib-pane .rec-around{order:6!important}
@media (max-width:760px){.rec-head h1{font-size:25px}.rec-body{font-size:15px}.rec-rule .btn{height:36px}}
.dec-page{display:flex;flex-direction:column;gap:18px;max-width:860px}
.dec-head{display:flex;flex-direction:column;gap:10px}
.dec-head h1{margin:0;font-size:22px;line-height:28px;letter-spacing:var(--tight)}
.dec-head .ref{font:590 var(--fs-s) var(--mono);color:var(--muted)}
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
.dec-alt{border-left:2px solid var(--line2);padding-left:14px;margin:0 0 14px}
.dec-links{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.dec-links a{color:var(--accent-ink);text-decoration:none}
.dec-history summary{cursor:pointer;color:var(--muted);margin-bottom:8px}
.dec-history time{font:500 var(--fs-xs) var(--mono);color:var(--faint)}
.dec-thread{border-left:2px solid var(--line2);padding-left:14px;margin:0 0 16px;display:flex;flex-direction:column;gap:8px}
.dec-thread.gone{opacity:.7}
.dec-replies{display:flex;flex-direction:column;gap:8px;padding-left:14px}
.dec-comment p{margin:0}
.dec-said{font-size:13px;color:var(--muted)}
.dec-said b{color:var(--ink);font-weight:600}
.dec-said time{font:500 var(--fs-xs) var(--mono);color:var(--faint)}
.dec-say{display:flex;flex-direction:column;gap:6px;align-items:flex-start;margin:0 0 12px}
.dec-say textarea{width:100%}
.cf-page{max-width:1080px}
.cf-sides{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}
.cf-side{display:flex;flex-direction:column;gap:8px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);min-width:0}
.cf-side header{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.cf-side .ref a{font:590 var(--fs-s) var(--mono);color:var(--accent);text-decoration:none}
.cf-side h3{margin:0;font-size:15px;line-height:21px;font-weight:590}
.cf-day{margin:0;font-size:12px;color:var(--faint)}
.cf-quote{margin:0;padding:8px 12px;border-left:3px solid var(--accent);background:var(--accent-soft);border-radius:var(--r-xs);font-size:14px;line-height:21px}
.cf-whole summary{cursor:pointer;color:var(--muted);font-size:13px}
.cf-whole{font-size:13px;line-height:20px}
.cf-role{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:var(--r-xs);background:var(--sunken);font:510 var(--fs-xs) var(--mono);color:var(--muted)}
.cf-role.cf-changes{background:var(--warn-bg);color:var(--warn-ink)}
.cf-pick h2{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.cf-diff{display:flex;flex-direction:column;gap:6px;margin:0 0 12px}
.cf-diff del,.cf-diff ins{display:block;padding:8px 12px;border-radius:var(--r-xs);text-decoration:none}
.cf-diff del{background:var(--sunken);color:var(--muted)}
.cf-diff del::before{content:'Says now: ';font-weight:590}
.cf-diff ins{background:var(--accent-soft)}
.cf-diff ins::before{content:'Would say: ';font-weight:590}
.cf-settle{display:flex;flex-direction:column;align-items:stretch;gap:10px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-l)}
.cf-settle h2{margin:0;font-size:15px;font-weight:590}
.cf-act{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.cf-act .field{flex:1 1 220px}
.cf-act span,.cf-other,.cf-declined{font-size:13px;color:var(--muted);margin:0}
`;
