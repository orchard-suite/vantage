/** The look of a person's page, the page of every badge, and the badges page of the admin (VAN-5101). */
export const PROFILE_CSS = `
.prof{width:100%;max-width:960px;margin:0 auto;display:grid;gap:26px}
.prof ul{list-style:none;margin:0;padding:0}
.prof p{margin:0}
.pf-h{display:flex;gap:10px;align-items:baseline;margin:0 0 8px}
.pf-h h2{margin:0;font:var(--w-strong) var(--fs-m)/1.4 var(--font);color:var(--ink2);letter-spacing:0}
.pf-h>.pf-link{margin-left:auto}
.pf-n{color:var(--ink2);font-size:var(--fs-s);font-variant-numeric:tabular-nums}
.pf-link{padding:0;border:0;background:none;color:var(--accent-ink);font:inherit;font-size:var(--fs-s);text-decoration:none;cursor:pointer}
.pf-link:hover{text-decoration:underline;text-underline-offset:2px}
.pf-none{color:var(--ink2);text-wrap:pretty}
.pf-as{display:flex;flex-wrap:wrap;gap:8px;align-items:center;color:var(--ink2)}
.pf-as a,.pf-only a{color:var(--accent-ink);text-decoration:none}
.pf-as a:hover,.pf-only a:hover{text-decoration:underline;text-underline-offset:2px}
.pf-top{display:grid;grid-template-columns:222px minmax(0,1fr);gap:28px;align-items:start}
.pf-top.one{grid-template-columns:minmax(0,1fr)}
.pf-who .avatar.face{width:84px;height:84px;font-size:27px;margin:0;box-shadow:none;cursor:default}
.pf-who h1{margin:12px 0 5px;font:400 34px/1.05 var(--display);letter-spacing:0;text-wrap:balance}
.pf-role{font-weight:var(--w-medium)}
.pf-boss,.pf-left{margin-top:5px;color:var(--ink2)}
.pf-boss a{color:var(--accent-ink);text-decoration:none}
.pf-boss a:hover{text-decoration:underline;text-underline-offset:2px}
.prof .pf-about{margin-top:10px;color:var(--ink2);line-height:1.5;text-wrap:pretty;overflow-wrap:anywhere;white-space:pre-line}
.prof .pf-about.none{color:var(--muted)}
.prof .pf-ask{display:flex;flex-wrap:wrap;gap:5px;margin-top:10px}
.pf-ask li{padding:2px 9px;border:1px solid var(--line2);border-radius:var(--r-pill);font-size:var(--fs-s);overflow-wrap:anywhere}
.pf-who>.pf-link{margin-top:10px}
.pf-form{display:grid;gap:6px;margin-top:10px}
.pf-form label{color:var(--ink2);font-size:var(--fs-s)}
.pf-form .field{width:100%}
.prof .pf-big{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 10px;padding:18px 10px;border-radius:var(--r-l);background:var(--bg)}
.pf-big li{display:flex;flex-direction:column;align-items:center;text-align:center;min-width:0}
.pf-big b{margin-top:6px;font-size:13.5px;font-weight:var(--w-strong)}
.pf-big li>span:last-child{max-width:22ch;color:var(--ink2);font-size:var(--fs-s);line-height:1.45;text-wrap:balance}
.pf-cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:28px}
.pf-lines li{display:flex;gap:10px;padding:8px 0;border-top:1px solid var(--line)}
.pf-lines svg{flex:none;margin-top:2px;color:var(--muted)}
.pf-lines li>div{flex:1;min-width:0}
.pf-lines a,.pf-lines b{display:block;color:var(--ink);font-weight:var(--w-medium);text-decoration:none;overflow-wrap:anywhere}
.pf-lines a:hover{text-decoration:underline;text-underline-offset:2px}
.pf-lines span{color:var(--ink2);font-size:var(--fs-s)}
.pf-lines time{flex:none;color:var(--ink2);font-size:var(--fs-s)}
.pf-list{display:grid;gap:10px}
.pf-list h3{margin:10px 0 6px;font:var(--w-strong) var(--fs-m)/1.4 var(--font);color:var(--ink2);letter-spacing:0}
.prof .pf-rows{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 22px}
.pf-rows li{display:flex;gap:14px;align-items:center;min-height:59px;padding:8px 0;border-top:1px solid var(--line)}
.pf-rows b{display:block;font-weight:var(--w-strong)}
.pf-rows div{min-width:0}
.pf-rows div span{color:var(--ink2);font-size:var(--fs-s)}
.pf-more{justify-self:start;padding:4px 0;border:0;background:none;color:var(--ink2);font:inherit;font-size:var(--fs-s);cursor:pointer}
.pf-more:hover{color:var(--ink);text-decoration:underline;text-underline-offset:2px}
.pf-pins{display:flex;flex-wrap:wrap;gap:8px}
.pf-fresh>li{display:grid;grid-template-columns:150px minmax(0,1fr);gap:22px;align-items:center;padding:18px 0;border-top:1px solid var(--line)}
.pf-fresh>li.wide{display:block;padding:0}
.pf-art{display:grid;place-items:center}
.pf-fresh h3{margin:0;font:400 28px/1.1 var(--display);letter-spacing:0}
.pf-fresh p{margin-top:5px;max-width:68ch;text-wrap:pretty;overflow-wrap:anywhere}
.pf-fresh .q{color:var(--ink2);font-size:var(--fs-s)}
.pf-fresh p a{color:var(--accent-ink);text-decoration:none}
.pf-fresh p a:hover{text-decoration:underline;text-underline-offset:2px}
.pf-fresh .btn.sm{margin-top:8px}
.pf-choose{display:grid;gap:14px;padding:16px;border-radius:var(--r-l);background:var(--bg)}
.pf-choose summary{color:var(--ink2);cursor:pointer}
.pf-choose details>*+*{margin-top:12px}
.pf-choose p .pf-link{margin-left:4px;font-size:inherit}
.pf-check{display:flex;gap:8px;align-items:center}
.pf-wall{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px 4px}
.pf-wall button{position:relative;display:flex;flex-direction:column;gap:5px;align-items:center;padding:8px 4px;border:1px solid transparent;border-radius:var(--r-m);background:none;color:var(--ink);font:inherit;font-size:11.5px;line-height:1.3;text-align:center;cursor:pointer}
.pf-wall button:hover{background:var(--hover)}
.pf-wall button[aria-pressed=true]{border-color:var(--accent);background:var(--panel)}
.pf-wall i{position:absolute;right:4px;top:4px;min-width:20px;padding:0 6px;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);font:var(--w-strong) var(--fs-xs)/20px var(--font);font-style:normal}
.pf-own{display:grid;gap:26px;padding-top:20px;border-top:1px solid var(--line)}
.pf-only{display:flex;gap:12px;align-items:center;justify-content:space-between;color:var(--ink2);font-size:var(--fs-s)}
.pf-only>span{display:inline-flex;gap:6px;align-items:center}
.prof .pf-near{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.pf-near li{display:flex;gap:12px;align-items:flex-start}
.pf-near li>div{flex:1;min-width:0}
.pf-near b{display:block;font-weight:var(--w-strong)}
.pf-near span:not(.bdg){display:block;color:var(--ink2);font-size:var(--fs-s)}
.prof progress{appearance:none;display:block;width:100%;height:5px;border:0;border-radius:var(--r-pill);overflow:hidden;background:var(--line)}
.prof progress::-webkit-progress-bar{background:var(--line)}
.prof progress::-webkit-progress-value{border-radius:var(--r-pill);background:var(--accent)}
.prof progress::-moz-progress-bar{border-radius:var(--r-pill);background:var(--accent)}
.pf-near progress{margin:5px 0 3px}
.pf-stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:14px;margin:0}
.pf-stats dt,.pf-stats dd span{color:var(--ink2);font-size:var(--fs-s)}
.pf-stats dd{margin:0}
.pf-stats strong{display:block;font:400 32px/1.1 var(--display);margin:3px 0 4px;font-variant-numeric:tabular-nums}
.pf-tried{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 20px}
.pf-tried span{color:var(--ink2);font-size:var(--fs-s)}
.pf-tried div>div{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px}
.pf-tried a{position:relative;width:12px;height:12px;border-radius:var(--r-pill);box-shadow:inset 0 0 0 1.3px var(--line2)}
.pf-tried a::after{content:"";position:absolute;inset:-6px -2px}
.pf-tried a:hover{box-shadow:inset 0 0 0 1.3px var(--ink2)}
.pf-tried a.on{background:var(--c);box-shadow:none}
.ab-tabs{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}
.ab-head h1{margin:0;font:400 32px/1.1 var(--display);letter-spacing:0}
.ab-head p{margin-top:6px;color:var(--ink2)}
.prof .ab-try{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.ab-try li{display:flex;flex-direction:column;align-items:flex-start;padding:14px;border:1px solid var(--line2);border-radius:var(--r-l)}
.ab-try b{margin-top:10px;font-weight:var(--w-strong)}
.ab-try span{flex:1;margin:2px 0 14px;color:var(--ink2);font-size:var(--fs-s);line-height:1.45;text-wrap:pretty}
.ab-parts{margin-top:12px}
.ab-part{border-top:1px solid var(--line)}
.ab-part>button{display:grid;grid-template-columns:10px minmax(0,1fr) 120px 58px 12px;gap:12px;align-items:center;width:100%;padding:10px 0;border:0;background:none;color:var(--ink);font:inherit;text-align:left;cursor:pointer}
.ab-part>button:disabled{cursor:default}
.ab-part>button:disabled>svg{visibility:hidden}
.ab-part>button i{width:10px;height:10px;border-radius:var(--r-pill);background:var(--c)}
.ab-part>button b{font-weight:var(--w-strong)}
.ab-part>button span{color:var(--ink2);font-size:var(--fs-s);text-align:right;font-variant-numeric:tabular-nums}
.ab-part>button svg{color:var(--muted)}
.ab-part>ul,.ab-cols{padding-left:22px}
.prof .ab-r{display:grid;grid-template-columns:46px minmax(0,1fr) 130px 72px;gap:14px;align-items:center;padding:9px 0;border-top:1px solid var(--line)}
.prof .ab-cols{margin-left:22px;padding:0 0 6px;border-top:0;color:var(--ink2);font-size:var(--fs-s)}
.ab-cols span:last-child{text-align:right}
.ab-what{display:grid;justify-items:start;min-width:0}
.ab-what b{font-weight:var(--w-strong)}
.ab-what>span{color:var(--ink2);font-size:var(--fs-s);line-height:1.5;text-wrap:pretty}
.ab-what .btn.sm{margin-top:6px}
.ab-what .ab-next{display:grid;grid-template-columns:150px auto;gap:10px;align-items:center;font-variant-numeric:tabular-nums}
.ab-levels{display:flex;flex-wrap:wrap;gap:4px}
.ab-k{padding:1px 7px;border:1px solid var(--line2);border-radius:var(--r-s);color:var(--ink2);font-size:11.5px;line-height:17px;font-variant-numeric:tabular-nums}
.ab-k.got{background:var(--sunken);color:var(--ink);font-weight:var(--w-strong)}
.ab-n{color:var(--ink2);font-size:var(--fs-s);text-align:right;font-variant-numeric:tabular-nums}
.ab-r>.bp-prestige{grid-column:1/-1}
.ab-new{margin-left:4px;padding:1px 6px;border-radius:var(--r-pill);background:var(--accent-soft);color:var(--accent-ink);font-size:var(--fs-xs);font-style:normal;font-weight:var(--w-medium)}
.ab-set{padding:14px 0;border-top:1px solid var(--line)}
.ab-set>p{display:flex;justify-content:space-between;gap:12px;margin-bottom:12px}
.ab-set>p b{font-weight:var(--w-strong)}
.ab-set>p span{color:var(--ink2);font-size:var(--fs-s);font-variant-numeric:tabular-nums}
.ab-pins{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px 6px}
.ab-pins button{display:flex;flex-direction:column;gap:6px;align-items:center;padding:6px 2px;border:0;border-radius:var(--r-m);background:none;color:var(--ink);font:inherit;font-size:11.5px;line-height:1.3;text-align:center;cursor:pointer}
.ab-pins button:hover,.ab-pins button[aria-expanded=true]{background:var(--hover)}
.ab-open{display:flex;gap:14px;align-items:center;margin-top:10px;padding:12px 14px;border-radius:var(--r-l);background:var(--bg)}
.ab-open>div{flex:1;min-width:0}
.ab-open b{display:block;font-weight:var(--w-strong)}
.ab-open div span{color:var(--ink2)}
.fm{display:grid;grid-template-columns:170px minmax(0,1fr);gap:26px;align-items:start}
.fm-art{display:flex;flex-direction:column;align-items:center;text-align:center;padding-top:8px}
.fm-art b{margin-top:10px;font-weight:var(--w-strong)}
.fm-art>span:last-child,.fm h3 small{color:var(--ink2);font-size:var(--fs-s);font-weight:400}
.fm h3{display:flex;gap:10px;align-items:baseline;margin:18px 0 8px;font:var(--w-strong) var(--fs-m)/1.4 var(--font);color:var(--ink2);letter-spacing:0}
.fm>div:last-child>h3:first-child{margin-top:0}
.fm-list{list-style:none;margin:0 0 12px;padding:0}
.fm-list li{display:flex;gap:11px;padding:10px 0;border-top:1px solid var(--line)}
.fm-list .avatar.face{width:40px;height:40px;font-size:14px;margin:0;box-shadow:none}
.fm-list form{flex:1;min-width:0;display:grid;gap:6px}
.fm-list form>span{color:var(--ink2);font-size:var(--fs-s)}
.fm-list .field{width:100%}
.fm-list .bp-acts{margin:0}
.fm-add{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr) auto;gap:8px;margin-bottom:10px}
.ad-part{margin:14px 0 6px;font:var(--w-strong) var(--fs-m)/1.4 var(--font);color:var(--ink2);letter-spacing:0}
.ad-badges{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:2px 18px}
.ad-badges li{display:flex;gap:10px;align-items:center;padding:6px 0}
.ad-badges b{flex:1;min-width:0;font-weight:var(--w-medium);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ad-badges li>span:last-child{color:var(--ink2);font-size:var(--fs-s);font-variant-numeric:tabular-nums}
@media (max-width:760px){.pf-top,.pf-cols,.prof .pf-rows,.prof .pf-near,.pf-tried,.fm{grid-template-columns:minmax(0,1fr)}.pf-who .avatar.face{width:60px;height:60px;font-size:20px}.prof .pf-big{grid-template-columns:repeat(2,minmax(0,1fr))}.pf-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.prof .ab-try,.fm-add{grid-template-columns:minmax(0,1fr)}.ab-pins{grid-template-columns:repeat(4,minmax(0,1fr))}.prof .ab-r{grid-template-columns:46px minmax(0,1fr) auto}.prof .ab-cols{display:none}.ab-n{grid-column:3;grid-row:1}.ab-r .ab-levels{grid-column:2/-1}.ab-part>ul{padding-left:0}.ab-part>button{grid-template-columns:10px minmax(0,1fr) 70px 58px 12px}.ab-what .ab-next{grid-template-columns:minmax(60px,110px) auto}.pf-fresh>li{grid-template-columns:104px minmax(0,1fr);gap:14px}}
`;
