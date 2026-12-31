/**
 * The look of a guide a reader learns from by doing (VAN-5098): its home,
 * with a practice to try and a drawn card for each part; the practice, a
 * copy of the screen a reader presses; a picture whose parts light up; a
 * table that hides its answers; and what the reader's organization adds.
 * What it shares with the rest of the guide is look-guide.ts.
 */
export const GUIDE_USE_CSS = `
.g-guide h1,.g-guide h2{letter-spacing:-.01em}
.gh-paths{gap:4px}
.gh-paths button{border:0;border-radius:var(--r-pill);background:none;padding:7px 14px;font:inherit;font-size:14px;color:var(--ink2);cursor:pointer}
.gh-paths button:hover{background:var(--hover)}
.gh-paths .on{background:var(--ink);color:var(--panel)}
.gh-ref{border-top:1px solid var(--line);margin:36px 0 0;padding-top:18px;font-size:15px;color:var(--ink2)}
.gh-ref a{display:inline-flex;gap:10px;align-items:center;color:inherit}
.gh-ref b{color:var(--ink)}
.gh-ref p{margin:0}
.gart{display:block;width:100%;height:100%}
.gart .mv,.gart .up,.gart .up2{transition:translate var(--d-3) var(--ease)}
.gh-part:hover .gart .up,.gh-part:hover .up{translate:0 -7px}
.gh-part:hover .up2{translate:0 -12px}
.gh-part:hover .mv{translate:9px 0}
.gx-stage{border-radius:var(--r-card);overflow:hidden;background:var(--blueprint);box-shadow:var(--shadow2);display:flex;flex-direction:column;min-width:0}
.gx-view{position:relative;overflow:hidden;aspect-ratio:1280/760;margin:10px 10px 0;border-radius:var(--r-m);background:var(--bg)}
.gx-cam{position:absolute;left:0;top:0;width:1280px;height:760px;transform-origin:0 0;transition:transform var(--d-glide) var(--ease)}
.gx-cam img{position:absolute;inset:0;width:100%;height:100%;user-select:none}
.gx-hit{position:absolute;border:0;padding:0;background:none;border-radius:var(--r-m);cursor:pointer;box-shadow:0 0 0 3px var(--g-amber),0 0 0 9px color-mix(in srgb,var(--g-amber) 34%,transparent)}
.gx-hit.look{animation:gx-pop var(--d-glide) var(--ease) 2}
@keyframes gx-pop{50%{box-shadow:0 0 0 3px var(--g-amber),0 0 0 26px color-mix(in srgb,var(--g-amber) 0%,transparent)}}
.gx-say{display:flex;gap:12px;align-items:center;color:var(--on-blueprint);padding:12px 16px;min-height:56px;font-size:16px}
.gx-say .gx-n{display:flex;gap:5px}
.gx-say .gx-n i{width:9px;height:9px;border-radius:var(--r-2xs);background:var(--on-blueprint);opacity:.28}
.gx-say .gx-n i.c{opacity:1}
.gx-say .gx-n i.d{opacity:1;background:var(--g-amber)}
.gx-say .gx-t{flex:1;font-weight:var(--w-medium);min-width:0}
.gx-say button{border:1px solid color-mix(in srgb,var(--on-blueprint) 40%,transparent);background:none;color:inherit;border-radius:var(--r-pill);font:inherit;font-size:13.5px;padding:5px 13px;cursor:pointer;white-space:nowrap}
.gx-end{position:absolute;inset:0;display:none;place-items:center;background:color-mix(in srgb,var(--blueprint) 62%,transparent)}
.gx-stage.fin .gx-end{display:grid}
.gx-end>div{background:var(--panel);border-radius:var(--r-card);padding:22px 26px;text-align:center;box-shadow:var(--shadow3);max-width:88%}
.gx-end svg.k{width:86px;height:34px;display:block;margin:0 auto 10px}
.gx-end b{font-family:var(--display);font-size:27px;font-weight:400;display:block;line-height:1.15;color:var(--ink)}
.gx-end p{margin:14px 0 0;display:flex;gap:8px;justify-content:center;flex-wrap:wrap}
.gx-end a,.gx-end button{border-radius:var(--r-pill);padding:8px 16px;font:inherit;font-size:14px;border:1px solid var(--line2);background:var(--panel);color:var(--ink);cursor:pointer}
.gx-end a{background:var(--accent);color:var(--on-accent);border-color:transparent}
.gh-page{max-width:1240px;margin:0 auto;padding:30px 36px 70px}
.gh-top{display:flex;align-items:center;justify-content:space-between;gap:16px 28px;margin-bottom:20px}
.gh-page h1,.gp h1{font-family:var(--display);font-weight:400;font-size:42px;line-height:1.05;margin:0;color:var(--ink)}
.gh-try{display:grid;grid-template-columns:270px minmax(0,1fr);gap:22px;align-items:stretch}
.gh-tasks{display:flex;flex-direction:column;gap:4px}
.gh-tasks button{display:grid;gap:2px;text-align:left;border:0;border-left:3px solid var(--line2);background:none;padding:13px 16px;font:inherit;cursor:pointer;color:var(--ink2)}
.gh-tasks button b{font-size:17px;font-weight:var(--w-medium);color:inherit}
.gh-tasks small{color:var(--muted);font-size:13px}
.gh-tasks button:hover{background:var(--hover)}
.gh-tasks .on{border-left-color:var(--g-amber);color:var(--ink);background:color-mix(in srgb,var(--g-amber) 12%,transparent)}
.gh-tasks p{margin:auto 0 0;font-size:13px;line-height:1.5;color:var(--muted);padding:14px 16px 0}
.gh-try .gx-view{aspect-ratio:1280/640}
.gh-next{display:flex;align-items:center;gap:16px;margin:26px 0 34px;padding:14px 20px;border-radius:var(--r-card);background:var(--panel);border:1px solid var(--line2);color:var(--ink)}
.gh-next:hover{border-color:var(--accent)}
.gh-next>svg{margin-left:auto}
.gh-next small{display:block;color:var(--muted);font-size:13.5px}
.gh-next span>b{font-size:19px;font-weight:var(--w-medium)}
.gh-ring{flex:none;width:46px;height:46px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(closest-side,var(--panel) 78%,transparent 80%),conic-gradient(var(--ok-fill) calc(var(--p)*360deg),var(--line2) 0)}
.gh-next .gh-ring b{font-size:15px}
.gh-parts{columns:3;column-gap:22px}
.gh-part{break-inside:avoid;position:relative;border:1px solid var(--line);border-radius:var(--r-card);overflow:hidden;background:var(--panel);margin-bottom:22px}
.gh-art{height:150px;overflow:hidden}
.gh-w{padding:16px 18px 14px}
.gh-w h2{font-family:var(--display);font-weight:400;font-size:25px;line-height:1.15;margin:0;color:var(--ink)}
.gh-w p{margin:3px 0 10px;color:var(--muted);font-size:14px}
.gh-w ol{list-style:none;margin:0;padding:0}
.gh-w li a{display:flex;gap:10px;padding:5px 8px;margin:0 -8px;border-radius:var(--r-s);color:var(--ink2);font-size:14.5px;line-height:1.4}
.gh-w li a:hover{background:var(--hover);color:var(--ink)}
.gh-w li i{font-style:normal;color:var(--faint);width:20px;flex:none;text-align:right}
.gh-w li .dn i{color:var(--ok-ink)}
.gh-w li .at,.gh-w li .at i{color:var(--accent-ink);font-weight:var(--w-medium)}
.gh-got{position:absolute;right:10px;top:10px;display:flex;gap:5px;align-items:center;background:var(--panel);color:var(--ink);border-radius:var(--r-pill);font-size:12.5px;padding:3px 10px}
.gp{font-size:15.5px;line-height:1.6;color:var(--ink2)}
.gp .g-words h2,.gp>h2{font-size:21px;line-height:1.3;color:var(--ink);margin:38px 0 10px;font-weight:var(--w-strong)}
.gp .lede{margin:8px 0 0;font-size:16.5px}
.gp-top+*{margin-top:26px}
.gp-top{display:grid;grid-template-columns:200px minmax(0,1fr);gap:24px;align-items:center}
.gp-art{height:128px;border-radius:var(--r-card);overflow:hidden}
.gp .g-kick{margin:0 0 4px}
/* On a phone the top bar says the page's name and opens the tree, so a page starts at its words, with its picture after the first of them. */
@media (max-width:640px){.gp .g-kick{display:none}
.gh-top{gap:0;margin-bottom:14px}.gh-top>.ptitle{display:contents}.gh-top .help-at{display:none}.gh-top>.gh-paths{min-width:0}
:is(.gh-page,.gp) h1{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.gp{display:flex;flex-direction:column;padding-top:14px}.gp>*{order:3}.gp>.g-words:first-of-type{order:1}.gp-top{display:contents}.gp-top>div{order:0}.gp-top>.gp-art{order:2;flex:none;margin:18px 0}}
.gx-look{border:1px solid var(--line2);border-radius:var(--r-card);overflow:hidden;background:var(--panel)}
.gp .g-film{margin-bottom:16px}.gp .gx-at+div>.g-film{margin-top:22px}
.gx-pic{position:relative;overflow:hidden}
.gx-pic img{display:block;width:100%;height:auto}
.gx-pic a{display:block;cursor:zoom-in}
.gx-dot{position:absolute;width:28px;height:28px;margin:-14px;border-radius:50%;border:2px solid var(--panel);background:var(--g-dot);color:var(--g-dot-ink);font:600 13px/1 var(--font);cursor:pointer;box-shadow:var(--shadow2);transition:scale var(--d-2) var(--ease);z-index:2}
.gx-dot:hover,.gx-dot.on{scale:1.22}
.gx-dot.on{background:var(--blueprint)}
.gx-spot{position:absolute;border-radius:var(--r-ml);box-shadow:0 0 0 2000px var(--g-shade);transition:all var(--d-3) var(--ease);opacity:0;pointer-events:none}
.gx-spot.on{opacity:1}
.gx-parts{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid var(--line)}
.gx-parts li{border-right:1px solid var(--line);border-bottom:1px solid var(--line);margin:0 -1px -1px 0}
.gx-parts li{font-size:14px;line-height:1.45;padding:12px 14px;color:var(--ink2)}
.gx-parts li>b{display:block;margin-bottom:2px;color:var(--ink);font-weight:var(--w-strong)}
.gx-parts :is(b,strong){color:var(--ink);font-weight:var(--w-strong)}
.gx-parts a{color:var(--accent-ink)}
.gx-parts li.on{background:color-mix(in srgb,var(--g-amber) 13%,transparent)}
.gp kbd{font:500 .85em var(--font);border:1px solid var(--line2);border-bottom-width:2px;border-radius:var(--r-xs);padding:1px 7px;background:var(--raise);color:var(--ink)}
.gp-go{display:inline-flex;gap:8px;align-items:center;background:var(--accent);color:var(--on-accent);border-radius:var(--r-pill);padding:9px 18px;font-size:15px;font-weight:var(--w-medium)}
.gx-cards{position:relative}
.gx-ch{display:flex;justify-content:flex-end;margin-bottom:8px}
.gx-ch.up{position:absolute;right:0;top:-44px;margin:0}
.gx-ch button{border:1px solid var(--line2);border-radius:var(--r-pill);background:var(--panel);font:inherit;font-size:14px;padding:5px 14px;cursor:pointer;color:var(--ink)}
.gx-cards table{width:100%;border-collapse:collapse}
.gx-cards th{text-align:left;color:var(--muted);font-weight:var(--w-medium);font-size:13px;padding:6px 0;border-bottom:1px solid var(--line)}
.gx-cards td{padding:10px 16px 10px 0;border-bottom:1px solid var(--line)}
.gx-cards td:first-child{color:var(--ink);font-weight:var(--w-medium);width:34%}
.gx-cards.q td:nth-child(2)>span{color:transparent;background:repeating-linear-gradient(135deg,var(--sunken) 0 8px,var(--press) 8px 16px);border-radius:var(--r-s);cursor:pointer;padding:3px 8px;margin-left:-8px;transition:color var(--d-2),background var(--d-2)}
.gx-cards.q td:nth-child(2)>span *{visibility:hidden}
.gx-cards.q td:nth-child(2)>span.s{color:inherit;background:none}
.gx-cards.q td:nth-child(2)>span.s *{visibility:visible}
.gp-nx{display:grid;grid-template-columns:auto minmax(0,1fr);gap:14px;margin-top:40px}
.gp-nx a{display:flex;gap:18px;align-items:center;border:1px solid var(--line2);border-radius:var(--r-card);color:var(--ink);overflow:hidden}
.gp-nx a>:not(.gp-na):not(small):not(b){padding:14px 18px 14px 0}
.gp-nx a:first-child{flex-direction:column;align-items:flex-start;justify-content:center;gap:0;padding:14px 20px}
.gp-nx small{display:block;color:var(--muted);font-size:13px}
.gp-nx b{font-size:17px;font-weight:var(--w-medium)}
.gp-nx i{display:block;font-style:normal;font-size:14px;color:var(--ink2)}
.gp-na{width:150px;align-self:stretch;min-height:92px;flex:none}
.gh-more{display:none}
.go-mark{--m:44px;width:var(--m);height:var(--m);flex:none;object-fit:contain}
.go-mark.wide{width:auto;max-width:calc(var(--m)*3)}
.go-mark.letter{display:grid;place-items:center;border-radius:25%;background:var(--blueprint);color:var(--on-blueprint);font-size:calc(var(--m)*.56);font-weight:var(--w-strong);line-height:1}
.go-band{border-radius:var(--r-card);background:color-mix(in srgb,var(--g-amber) 13%,var(--panel));padding:22px 26px 20px;margin:0 0 34px}
.go-band header{display:flex;gap:14px;align-items:center;margin-bottom:12px}
.go-band h2{font-family:var(--display);font-weight:400;font-size:28px;line-height:1.1;margin:0;color:var(--ink)}
.go-band header p{margin:2px 0 0;font-size:14.5px;color:var(--ink2)}
.go-cols{display:grid;grid-template-columns:1.6fr 1fr;gap:0 40px}
.go-cols h3{font-size:13.5px;font-weight:var(--w-medium);color:var(--ink2);margin:10px 0 4px}
.go-cols :is(a,:where(div:first-child)>p){display:flex;gap:14px;padding:6px 8px;margin:0 -8px;border-radius:var(--r-s);color:var(--ink);font-size:14.5px;line-height:1.45}
.go-cols a:hover{background:color-mix(in srgb,var(--g-amber) 16%,transparent)}
.go-cols b{font-weight:var(--w-medium)}
.go-cols div:first-child>:is(a,p) b:not(:only-child){width:120px;flex:none}
.go-cols span{color:var(--ink2)}
.go-chips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 12px}
.go-cols .go-chips a{margin:0;background:var(--panel);border-radius:var(--r-pill);padding:4px 13px}
.go-note{display:flex;gap:14px;background:color-mix(in srgb,var(--g-amber) 13%,var(--panel));border-radius:var(--r-l);padding:14px 18px;margin:4px 0 20px}
.go-note .go-mark{--m:32px}
.go-note p{margin:2px 0 0}
.go-note b{color:var(--ink)}
.go-t-top{display:flex;gap:16px;align-items:center}
.go-t-top .go-mark{--m:58px}
.go-t-top .g-kick{margin:0 0 2px}
.go .lede{margin:16px 0 22px}
.go-cards{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.go-cards>*{border:1px solid var(--line2);border-radius:var(--r-card);padding:16px 18px;color:var(--ink2);display:flex;flex-direction:column}
.go-cards a:hover{border-color:var(--g-amber)}
.go-cards b{font-family:var(--display);font-weight:400;font-size:24px;color:var(--ink);line-height:1.15}
.go-cards p{margin:5px 0 12px;font-size:14.5px;line-height:1.5}
.go-cards span{margin-top:auto;align-self:flex-start;border:1px solid var(--line2);border-radius:var(--r-pill);font-size:13px;padding:2px 11px;color:var(--ink)}
.go-cards .on{background:var(--ok-bg);border-color:transparent;color:var(--ok-ink)}
.go .g-words h2{margin-bottom:16px}
.go .gx-cards td:first-child{width:auto;white-space:nowrap;padding-right:24px}
.go-more{margin-top:20px}
.go p a,.go-by a{color:var(--accent-ink)}
.go-facts{display:grid;grid-template-columns:repeat(4,1fr);margin:0;border-radius:var(--r-card);overflow:hidden;background:var(--blueprint);color:var(--on-blueprint)}
.go-facts div{padding:14px 16px;border-right:1px solid color-mix(in srgb,var(--on-blueprint) 18%,transparent)}
.go-facts dt{font-size:13px;opacity:.75}
.go-facts dd{margin:2px 0 0;font-size:15px;line-height:1.4;font-weight:var(--w-medium)}
.go-src{font-size:13.5px;color:var(--muted);margin:8px 0 0}
.g-art.go>.go-src+.g-words h2:first-child{margin-top:38px}
.go-by{display:flex;flex-wrap:wrap;gap:6px 22px;border-top:1px solid var(--line);margin-top:36px;padding-top:14px;font-size:14px}
.go-by b{color:var(--ink);font-weight:var(--w-medium)}
.go-by a{margin-left:auto}
.go-sum{display:grid;grid-template-columns:repeat(4,1fr);border:1px solid var(--line2);border-radius:var(--r-card);margin:22px 0}
.go-sum div{padding:14px 18px;font-size:14px;border-right:1px solid var(--line)}
.go-sum div:last-child{border:0}
.go-sum b{display:block;font-family:var(--display);font-weight:400;font-size:34px;line-height:1.1;color:var(--ink)}
.go-sum .ok b{color:var(--ok-ink)}
.go-sum .warn b{color:var(--warn-ink)}
.go-sum .bad b{color:var(--bad-ink)}
.go-rows>div{display:grid;grid-template-columns:10px 130px minmax(0,1fr) auto;gap:14px;align-items:center;border-top:1px solid var(--line);padding:11px 0;font-size:14.5px}
.go-rows i{width:9px;height:9px;border-radius:50%;background:var(--warn-fill)}
.go-rows .bad i{background:var(--bad-fill)}
.go-rows b{color:var(--ink);font-weight:var(--w-medium)}
.go-rows p{margin:0;display:flex;gap:8px}
.go-rows p :is(a,button){border:1px solid var(--line2);border-radius:var(--r-pill);background:var(--panel);font:inherit;font-size:13.5px;padding:4px 13px;color:var(--ink);cursor:pointer;white-space:nowrap}
.go-rows p :is(a,button):hover{background:var(--hover)}
.go-pick{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.g-tree .go-tree{margin:0 0 8px;padding:8px;border-radius:var(--r-ml);background:color-mix(in srgb,var(--g-amber) 13%,transparent)}
.go-tree>b{display:flex;gap:8px;align-items:center;font-weight:var(--w-strong);padding:2px 4px 6px}
.go-tree .go-mark{--m:20px}
@media (min-width:1500px){
.gh-page{max-width:1360px}
}
@media (max-width:1100px){
.gh-page{padding:24px 24px 60px}
.gh-parts{columns:2}
.gh-try{grid-template-columns:minmax(0,1fr)}
.gh-tasks{flex-direction:row}
.gh-tasks button{flex:1;border-left:0;border-top:3px solid var(--line2);padding:10px 12px}
.gh-tasks .on{border-top-color:var(--g-amber)}
.gh-tasks p{display:none}
}
@media (max-width:760px){
.gh-page{padding:20px 16px 90px}
.gh-page h1,.gp h1{font-size:33px}
.gh-parts{columns:1}
.gh-paths{margin:0 -16px;padding:0 16px}
.gh-paths button{white-space:nowrap}
.gh-tasks{overflow-x:auto;margin:0 -16px;padding:0 16px}
.gh-tasks button{flex:none;max-width:200px}
.gh-try .gx-view,.gx-view{aspect-ratio:1/1.02}
.gx-say{flex-wrap:wrap;font-size:15.5px}
.gx-say .gx-n{width:100%}
.gp-top{grid-template-columns:minmax(0,1fr);gap:16px}
.gx-parts{grid-template-columns:minmax(0,1fr)}
.gx-dot{width:24px;height:24px;margin:-12px;font-size:12px}
.gp-nx{grid-template-columns:minmax(0,1fr)}
.gp-nx a.n{order:-1}
.gp-na{width:96px}
.gx-ch.up{position:static;margin-bottom:8px}
.go-cols,.go-cards{grid-template-columns:minmax(0,1fr)}
.go-cols :is(a,div:first-child>p){flex-direction:column;gap:0}
.go-cols .go-chips a{flex-direction:row}
.go-band{padding:18px 16px;margin:0 0 26px}
.go-facts,.go-sum{grid-template-columns:1fr 1fr}
.go-rows>div{grid-template-columns:10px minmax(0,1fr) auto}
.go-rows span{grid-column:2/-1;grid-row:2}
.go .gx-cards{overflow-x:auto}
.gh-more{display:inline-flex;gap:6px;align-items:center;border:0;background:none;padding:6px 0;font:inherit;font-size:14.5px;color:var(--accent-ink);min-height:40px}
.gh-more svg{transition:rotate var(--d-2) var(--ease)}
.gh-part:not(.here) ol{display:none}
.here .gh-more svg{rotate:90deg}
.gh-art{height:120px}
.gh-w li a{min-height:40px;align-items:center}
.gh-paths button{min-height:44px;border:1px solid var(--line2)}
.gh-paths .on{border-color:transparent}
.gh-tasks{flex-direction:column;margin:0;padding:0;overflow:visible;gap:0}
.gh-tasks button{max-width:none;display:flex;justify-content:space-between;align-items:center;border-top:0;border-left:3px solid var(--line2);min-height:46px}
.gh-tasks button b{font-size:16px}
.gh-tasks .on{border-left-color:var(--g-amber)}
.gx-hit::after{content:'';position:absolute;inset:-14px}
.gx-say button,.go-rows p>*,.go-by a{min-height:40px}
.go-rows b a,.gx-parts b a{display:inline-block;padding:4px 0;margin:-4px 0;min-width:24px}
:is(.go-sum,.go-facts)>:nth-child(2n){border-right:0}
.go-by a,.go-rows p>a{display:inline-flex;align-items:center}
}
@media (prefers-reduced-motion:reduce){
.gx-cam,.gx-spot,.gart *{transition:none!important}
}
`;
