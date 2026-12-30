/** The look of a person's page, the page of every badge, and the badges page of the admin (VAN-5102). */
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
.pf-page{max-width:1160px;gap:24px;container-type:inline-size}
.pf-cover{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:32px;align-items:center;padding:32px 36px;border-radius:var(--r-cover);overflow:hidden;color:var(--bd-ivory);background:linear-gradient(105deg,var(--bd-field) 0 34%,color-mix(in srgb,var(--c2) 70%,var(--bd-field)) 100%)}
.pf-map{position:absolute;inset:0;width:100%;height:100%;fill:none;stroke:var(--c);stroke-opacity:.42;stroke-width:1}
.pf-who,.pf-ties{position:relative}
.pf-who{display:flex;gap:28px;align-items:center}
.pf-who>div{min-width:0}
.pf-cover .avatar.face{--f:var(--bd-start);display:grid;place-items:center;flex:none;width:var(--s);height:var(--s);margin:0;background:radial-gradient(circle at 34% 26%,color-mix(in srgb,var(--f) 55%,var(--bd-shine)),var(--f));color:var(--bd-ivory);font:600 max(12px,calc(var(--s)*.34))/1 var(--font);box-shadow:none}
.pf-cover .avatar.face span{color:inherit;font-size:inherit}
.pf-cover .avatar.fam-amber{--f:var(--bd-day)}.pf-cover .avatar.fam-violet{--f:var(--bd-plan)}.pf-cover .avatar.fam-emerald{--f:var(--bd-work)}.pf-cover .avatar.fam-teal{--f:var(--bd-write)}.pf-cover .avatar.fam-pink{--f:var(--bd-agents)}.pf-cover .avatar.fam-slate{--f:var(--bd-decide)}
.pf-who>.avatar.face{--s:116px;box-shadow:0 0 0 4px color-mix(in srgb,var(--bd-ivory) 16%,transparent);cursor:default}
.pf-cover h1{margin:0;font:400 50px/1 var(--display);letter-spacing:0;color:inherit;text-wrap:balance;overflow-wrap:anywhere}
.prof .pf-left{display:inline-block;margin-top:10px;padding:3px 10px;border-radius:var(--r-pill);background:color-mix(in srgb,var(--bd-ivory) 92%,transparent);color:var(--bd-field);font-weight:var(--w-strong);font-size:var(--fs-m)}
.prof .pf-role{margin-top:9px;font-size:17px;font-weight:var(--w-medium)}
.prof .pf-where{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:5px;opacity:.82}
.pf-where span{display:inline-flex;gap:5px;align-items:center}
.prof .pf-about{margin-top:12px;max-width:52ch;font-size:var(--fs-l);line-height:1.5;text-wrap:pretty;overflow-wrap:anywhere;white-space:pre-line}
.pf-ask{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:12px}
.pf-ask ul{display:contents}
.pf-ask li,.pf-act{border:1px solid color-mix(in srgb,var(--bd-ivory) 34%,transparent);border-radius:var(--r-pill);background:color-mix(in srgb,var(--bd-field) 50%,transparent);font-size:var(--fs-m)}
.pf-ask li{padding:3px 10px;overflow-wrap:anywhere}
.prof .pf-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.pf-ask+.pf-acts,.pf-acts+.pf-acts{margin-top:14px}
.pf-act{display:inline-flex;gap:7px;align-items:center;height:30px;padding:0 12px;color:inherit;font-family:inherit;font-weight:var(--w-medium);white-space:nowrap;text-decoration:none;cursor:pointer}
.pf-act:hover{background:color-mix(in srgb,var(--bd-ivory) 16%,var(--bd-field))}
.pf-ties{display:grid;gap:16px;width:290px;padding:18px 20px;border-radius:var(--r-card);background:color-mix(in srgb,var(--bd-deep) 72%,transparent)}
.pf-ties section{display:grid;gap:9px;align-content:start;min-width:0}
.pf-ties h2{margin:0;font:var(--w-medium) var(--fs-s)/1.3 var(--font);letter-spacing:0;color:inherit;opacity:.78}
.pf-ties a{color:inherit;text-decoration:none}
:is(.pf-boss:hover b,.pf-faces>:hover>span:last-child){text-decoration:underline;text-underline-offset:2px}
.pf-boss{display:flex;gap:11px;align-items:center}
.pf-boss .avatar.face{--s:40px}
.pf-boss>span:last-child{display:grid;min-width:0;font-size:var(--fs-s);line-height:1.4;overflow-wrap:anywhere}
.pf-boss b{font-size:var(--fs-l);font-weight:var(--w-strong)}
.pf-faces{--s:34px;display:flex;flex-wrap:wrap;gap:10px}
.pf-faces>*{display:grid;justify-items:center;align-content:start;gap:4px;min-width:34px;font-size:var(--fs-s)}
.pf-faces button{padding:0;border:0;background:none;color:inherit;font-family:inherit;cursor:pointer}
.pf-faces i{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;border:1px solid color-mix(in srgb,var(--bd-ivory) 40%,transparent);font:600 12px/1 var(--font)}
.pf-shelf{padding:18px 20px 22px;border-radius:var(--r-cover);background:var(--bg)}
.pf-shelf>header{display:flex;gap:16px;align-items:baseline;margin-bottom:12px}
.pf-shelf h2,.pf-title{margin:0;font:var(--w-strong) var(--fs-l)/1.4 var(--font);letter-spacing:0;color:var(--ink)}
.pf-shelf>header h2{margin-right:auto}
.pf-shelf>header :is(a,.pf-link){color:var(--accent-ink);font-size:var(--fs-m);text-decoration:none}
.pf-shelf>header a:hover{text-decoration:underline;text-underline-offset:2px}
.pf-shelf>ul{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:20px 16px}
.pf-shelf>ul.four{grid-template-columns:repeat(4,minmax(0,1fr))}
.pf-shelf>ul>li{display:grid;justify-items:center;align-content:start;gap:2px;text-align:center}
.pf-shelf li>b{margin-top:8px;font-size:var(--fs-l);font-weight:var(--w-strong)}
.pf-shelf li>span{max-width:24ch;color:var(--ink2);font-size:var(--fs-s);line-height:1.45;text-wrap:balance}
.pf-shelf li>.bd-line{color:var(--ink);font-weight:var(--w-medium)}
.pf-shelf>.pf-choose{padding:0}
.pf-shelf>.pf-none{margin-top:12px}
.pf-cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:40px}
.pf-title{padding-bottom:8px;border-bottom:1px solid var(--line)}
.pf-lines li{display:flex;gap:12px;padding:11px 0;border-bottom:1px solid var(--line)}
.pf-lines svg{flex:none;margin-top:3px;color:var(--muted)}
.pf-lines i{display:grid;place-items:center;flex:none;width:32px;height:32px;border-radius:var(--r-ml);background:var(--bg);border:1px solid var(--line);font:var(--w-strong) 13px/1 var(--font);color:var(--ink2)}
.pf-lines li>div{flex:1;display:grid;gap:2px;align-content:center;min-width:0}
.pf-lines a{margin:-2px 0;padding:2px 0;color:var(--ink);font-size:var(--fs-l);font-weight:var(--w-medium);text-decoration:none;text-wrap:pretty;overflow-wrap:anywhere}
.pf-lines a:hover,.pf-also a:hover{text-decoration:underline;text-underline-offset:2px}
.pf-lines span{color:var(--ink2);font-size:var(--fs-m)}
.pf-lines b{color:var(--leaf);font-weight:var(--w-strong)}
.pf-lines time{flex:none;padding-top:2px;color:var(--ink2);font-size:var(--fs-s)}
.prof .pf-also{padding-top:12px;color:var(--ink2);line-height:1.6}
.pf-also a{color:var(--ink);text-decoration:none}
.pf-also button{padding:0;border:0;background:none;color:var(--accent-ink);font:inherit;cursor:pointer}
.pf-rest{display:grid;gap:26px;scroll-margin-top:16px}
.pf-form{display:grid;gap:6px;padding:18px 20px;border:1px solid var(--line2);border-radius:var(--r-cover)}
.pf-form label{color:var(--ink2);font-size:var(--fs-s)}
.pf-form .field{width:100%}
.pf-form .field+label{margin-top:6px}
.pf-list{display:grid;gap:10px}
.pf-list h3{margin:10px 0 6px;font:var(--w-strong) var(--fs-m)/1.4 var(--font);color:var(--ink2);letter-spacing:0}
.prof .pf-rows{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 22px}
.pf-rows li{display:flex;gap:14px;align-items:center;min-height:59px;padding:8px 0;border-top:1px solid var(--line)}
.pf-rows b{font-weight:var(--w-strong)}
.pf-rows .bd-line{margin-left:8px}
.pf-rows .bd-does{display:block}
.prof .pf-rows.three{grid-template-columns:repeat(3,minmax(0,1fr))}
.pf-rows.three li{min-height:52px;gap:12px}
.pf-rows div{min-width:0}
.pf-rows div span{color:var(--ink2);font-size:var(--fs-s)}
.pf-more{justify-self:start;padding:4px 0;border:0;background:none;color:var(--ink2);font:inherit;font-size:var(--fs-s);cursor:pointer}
.pf-more:hover{color:var(--ink);text-decoration:underline;text-underline-offset:2px}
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
.pf-wall{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:4px 8px}
.pf-wall button{position:relative;display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px;align-items:center;padding:8px 24px 8px 8px;border:1px solid transparent;border-radius:var(--r-m);background:none;color:var(--ink);font:inherit;text-align:left;cursor:pointer}
.pf-wall b{display:block;font-weight:var(--w-strong)}
.pf-wall .bd-does{color:var(--ink2);font-size:var(--fs-s);line-height:1.4}
.pf-wall button:hover{background:var(--hover)}
.pf-wall button[aria-pressed=true]{border-color:var(--accent);background:var(--panel)}
.pf-wall i{position:absolute;right:4px;top:4px;min-width:20px;padding:0 6px;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);font:var(--w-strong) var(--fs-xs)/20px var(--font);font-style:normal}
.pf-own{display:grid;gap:26px;padding-top:20px;border-top:1px solid var(--line)}
.pf-only{display:flex;gap:12px;align-items:center;justify-content:space-between;color:var(--ink2);font-size:var(--fs-s)}
:is(.pf-only,.pf-as,.pf-shelf>header) :is(a,.pf-link){margin:-4px 0;padding:4px 0}
.pf-only>span{display:inline-flex;gap:6px;align-items:center}
.prof .pf-near{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.pf-near li{display:flex;gap:12px;align-items:flex-start}
.pf-near li>div{flex:1;min-width:0}
.pf-near b{display:block;font-weight:var(--w-strong)}
.pf-near span:not(.bdg){display:block;color:var(--ink2);font-size:var(--fs-s)}
:is(.prof,.bc) progress{appearance:none;display:block;width:100%;height:5px;border:0;border-radius:var(--r-pill);overflow:hidden;background:var(--line)}
:is(.prof,.bc) progress::-webkit-progress-bar{background:var(--line)}
:is(.prof,.bc) progress::-webkit-progress-value{border-radius:var(--r-pill);background:var(--accent)}
:is(.prof,.bc) progress::-moz-progress-bar{border-radius:var(--r-pill);background:var(--accent)}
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
.ad-badges{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:2px 22px}
.ad-badges li{display:flex;gap:10px;align-items:center;padding:6px 0}
.ad-badges li>div{flex:1;min-width:0}
.ad-badges b{display:block;font-weight:var(--w-medium)}
.ad-badges .bd-does{display:block;color:var(--ink2);font-size:var(--fs-s);line-height:1.4}
.ad-badges li>span:last-child{color:var(--ink2);font-size:var(--fs-s);font-variant-numeric:tabular-nums}
@media (max-width:760px){.prof .pf-rows,.prof .pf-rows.three,.prof .pf-near,.pf-tried,.fm{grid-template-columns:minmax(0,1fr)}.pf-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.prof .ab-try,.fm-add{grid-template-columns:minmax(0,1fr)}.prof .ab-r{grid-template-columns:46px minmax(0,1fr) auto}.prof .ab-cols{display:none}.ab-n{grid-column:3;grid-row:1}.ab-r .ab-levels{grid-column:2/-1}.ab-part>ul{padding-left:0}.ab-part>button{grid-template-columns:10px minmax(0,1fr) 70px 58px 12px}.ab-what .ab-next{grid-template-columns:minmax(60px,110px) auto}.pf-fresh>li{grid-template-columns:104px minmax(0,1fr);gap:14px}}
@container (max-width:1000px){.pf-shelf>ul{grid-template-columns:repeat(3,minmax(0,1fr))}.pf-cover{gap:20px;padding:26px}.pf-cover h1{font-size:42px}.pf-ties{width:260px}}
@container (max-width:820px){.pf-cover{grid-template-columns:minmax(0,1fr)}.pf-ties{width:auto;grid-template-columns:auto minmax(0,1fr);gap:28px}}
@container (max-width:620px){.pf-cover{padding:20px;border-radius:var(--r-xl)}.pf-who{flex-direction:column;align-items:flex-start;gap:14px}.pf-who>.avatar.face{--s:76px}.pf-cover h1{font-size:38px}.pf-ties{grid-template-columns:minmax(0,1fr);gap:16px}.pf-shelf{padding:14px 12px}.pf-shelf>ul,.pf-shelf>ul.four{grid-template-columns:repeat(2,minmax(0,1fr))}.pf-cols{grid-template-columns:minmax(0,1fr);gap:24px}}
`;
