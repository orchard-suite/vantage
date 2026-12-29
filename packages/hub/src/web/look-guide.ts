/**
 * The look of a guide: its home, its pages between the tree and what is on
 * the page, the panel beside a page, the small question mark, and how a
 * program's guide covers its features. The panel wears the dock's frame
 * (look-dock.ts), so it is a column, an overlay, or a phone's sheet where
 * the dock is.
 */
export const GUIDE_CSS = `
.wrap:has(>.g-guide){max-width:none;padding:0;gap:0;flex:1 0 auto}
.g-guide{background:var(--panel);min-height:calc(100dvh - var(--topbar,56px))}
.g-guide a{text-decoration:none}
.g-film{position:relative;display:block;border:1px solid var(--line2);border-radius:var(--r-l);overflow:hidden;background:var(--sunken);margin:0 0 4px}
.g-pic{display:block;width:fit-content;max-width:100%;border:1px solid var(--line2);border-radius:var(--r-l);overflow:hidden;background:var(--sunken);margin:6px auto 20px;cursor:zoom-in}
.g-pic img{display:block;max-width:100%;height:auto}
.g-screen{position:relative;cursor:pointer}
.g-film video{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;object-position:top}
.g-play{position:absolute;left:50%;top:50%;width:52px;height:52px;margin:-26px;padding:0;border:0;border-radius:var(--r-pill);background:var(--accent);color:var(--on-accent);display:grid;place-items:center;box-shadow:var(--shadow2);cursor:pointer;transition:opacity var(--d-1) var(--ease)}
.g-play.on{opacity:0}
.g-screen:hover .g-play.on,.g-play.on:focus-visible{opacity:1}
.g-bar{display:flex;gap:10px;align-items:center;min-height:34px;padding:0 12px;font-size:var(--fs-s);color:var(--muted);background:var(--panel);border-top:1px solid var(--line);font-variant-numeric:tabular-nums}
.g-bar input[type=range]{flex:1;min-width:0;height:18px;margin:0;appearance:none;background:none;cursor:pointer}
.g-bar input[type=range]::-webkit-slider-runnable-track{height:3px;border-radius:var(--r-2xs);background:linear-gradient(90deg,var(--accent) var(--at),var(--line2) var(--at))}
.g-bar input[type=range]::-moz-range-track{height:3px;border-radius:var(--r-2xs);background:linear-gradient(90deg,var(--accent) var(--at),var(--line2) var(--at))}
.g-bar input[type=range]::-webkit-slider-thumb{appearance:none;width:11px;height:11px;margin-top:-4px;border-radius:var(--r-pill);background:var(--accent)}
.g-bar input[type=range]::-moz-range-thumb{width:11px;height:11px;border:0;border-radius:var(--r-pill);background:var(--accent)}
.g-bar button{display:inline-grid;place-items:center;min-width:28px;height:28px;padding:0;border:0;border-radius:var(--r-s);background:none;color:inherit;font:inherit;cursor:pointer}
.g-bar button:hover:not(:disabled){background:var(--hover);color:var(--ink)}
.g-bar button:disabled{opacity:.4;cursor:default}
.g-bar .g-present{padding:0 8px;margin-right:-8px}
.g-bar .sp{flex:1}
.g-slide svg{display:block;width:100%;height:auto}
.g-slide.live{position:relative;aspect-ratio:16/9;overflow:hidden}
.g-slide iframe{position:absolute;left:0;top:0;border:0;transform-origin:0 0;pointer-events:none}
.g-draw{margin:6px 0 18px;overflow-x:auto}
.g-draw svg{display:block;max-width:100%;height:auto;margin:0 auto}
.g-over{width:100vw;height:100dvh;max-width:none;max-height:none;padding:0;border:0;background:var(--panel);color:var(--ink)}
.g-over[open]{display:flex;flex-direction:column}
.g-over .g-slide{flex:1;min-height:0;display:grid;place-items:center}
.g-over .g-slide svg{width:auto;height:auto;max-width:100%;max-height:calc(100dvh - 48px)}
.g-over .g-slide.live{flex:none;width:min(100vw,calc((100dvh - 48px)*16/9));margin:auto}
.g-over .g-bar{min-height:48px}
.g-doc{display:grid;grid-template-columns:264px minmax(0,1fr) 216px;min-height:inherit}
.g-tree{border-right:1px solid var(--line);background:var(--bg);font-size:13.5px;position:sticky;top:var(--topbar,56px);align-self:start;height:calc(100dvh - var(--topbar,56px));overflow:auto;padding:16px 12px 24px}
.g-tree a.t{display:block;font-size:15px;font-weight:var(--w-strong);padding:0 8px 10px;color:var(--ink)}
.g-tree h2{font-size:var(--fs-s);line-height:1.4;color:var(--muted);font-weight:var(--w-medium);margin:16px 8px 4px;letter-spacing:0}
.g-tree a:not(.t),.g-tree section>button{display:flex;align-items:center;gap:6px;width:100%;padding:6px 8px;border:0;border-radius:var(--r-s);background:none;color:var(--ink2);font:inherit;line-height:1.4;text-align:left;cursor:pointer}
.g-tree a:not(.t):hover,.g-tree section>button:hover{background:var(--hover)}
.g-tree a[aria-current]{background:var(--press);color:var(--ink);font-weight:var(--w-medium)}
.g-tree a.k{padding-left:28px}
.g-tree section>button svg{color:var(--faint);flex:none}
.g-tree .no{width:20px;flex:none;color:var(--faint);font-size:12.5px;text-align:right}
.g-tree a[aria-current] .no{color:var(--ink)}
.g-tree a.dn .no{color:var(--ok-ink)}
.g-tree .sw{display:flex;border:1px solid var(--line2);border-radius:var(--r-m);overflow:hidden;margin:0 0 12px;background:var(--panel)}
.g-tree .sw button{flex:1;padding:6px 0;border:0;background:none;font:inherit;font-size:13px;color:var(--muted);cursor:pointer}
.g-tree .sw .on{background:var(--press);color:var(--ink);font-weight:var(--w-medium)}
.g-path .select{display:block}
.g-path .selbtn{display:flex;justify-content:space-between;width:100%;height:auto;padding:4px 8px;border-color:transparent;background:none;box-shadow:none;font-size:13px;color:var(--ink2)}
.g-path .selbtn:hover{background:var(--hover)}
.g-find{display:flex;gap:8px;align-items:center;border:1px solid var(--line2);background:var(--panel);border-radius:var(--r-m);padding:0 10px;color:var(--faint);margin:0 0 14px}
.g-find:focus-within{border-color:var(--accent)}
.g-find input{flex:1;min-width:0;border:0;outline:0;background:none;padding:7px 0;font:inherit;color:var(--ink)}
.g-find svg{flex:none}
.g-no{margin:0;padding:6px 8px;color:var(--muted)}
.g-art{padding:34px 48px 60px;max-width:800px;width:100%;min-width:0;margin:0 auto;font-size:15px;line-height:1.6;color:var(--ink2)}
.g-art h1{font-size:30px;line-height:1.2;margin:0 0 8px;color:var(--ink);font-weight:var(--w-strong);letter-spacing:-.01em}
.g-art .lede{font-size:16.5px;margin:0 0 18px}
.g-kick{font-size:13px;color:var(--muted);margin:0 0 6px}
.g-know{border-top:1px solid var(--line);border-bottom:1px solid var(--line);display:grid;grid-template-columns:1fr 1fr;gap:24px;padding:12px 0;margin:0 0 20px;font-size:14px}
.g-know small{display:block;color:var(--muted);font-size:12.5px;margin-bottom:2px}
.g-taught{display:flex;gap:10px;align-items:center;border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding:12px 0;margin:0 0 20px;font-size:14px}
.g-taught svg{color:var(--muted);flex:none}
.g-taught a{color:var(--accent-ink);margin-left:auto;text-align:right}
.g-words a{color:var(--accent-ink)}
.g-words a:hover,.g-nx a:hover,.g-taught a:hover,.g-tip>a:hover{text-decoration:underline}
.g-words :is(b,strong){color:var(--ink);font-weight:var(--w-strong)}
.g-words p{margin:0 0 12px}
.g-words h2{font-size:19px;line-height:1.3;color:var(--ink);margin:26px 0 6px;font-weight:var(--w-strong);scroll-margin-top:calc(var(--topbar,56px) + 12px)}
.g-words h3{font-size:15.5px;color:var(--ink);margin:20px 0 4px;font-weight:var(--w-strong);scroll-margin-top:calc(var(--topbar,56px) + 12px)}
.g-words :is(h2,h3) a{color:inherit}
.g-art>.g-words:first-of-type h2:first-child{margin-top:4px}
.g-words ul{margin:0 0 12px;padding-left:20px}
.g-words ul li{margin:0 0 4px}
.g-words ol{list-style:none;padding:0;margin:22px 0 0;counter-reset:s}
.g-words ol>li{counter-increment:s;position:relative;padding:0 0 18px 42px}
.g-words ol>li::before{content:counter(s);position:absolute;left:0;top:-1px;width:26px;height:26px;border-radius:var(--r-pill);background:var(--accent-soft);color:var(--accent-ink);display:grid;place-items:center;font-size:13px;font-weight:var(--w-strong)}
.g-words ol>li>p{margin:0}
.g-words code{font-family:var(--mono);font-size:.9em;background:var(--sunken);border-radius:var(--r-xs);padding:1px 5px}
.g-words pre{margin:0 0 14px;padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--sunken);overflow-x:auto;font-size:13px;line-height:1.5}
.g-words pre code{padding:0;background:none;font-size:inherit}
.g-words img{display:block;max-width:100%;border:1px solid var(--line2);border-radius:var(--r-l);margin:6px 0 16px}
.g-words .v-table{overflow-x:auto}
.g-words table{width:100%;border-collapse:collapse;font-size:14.5px;margin:6px 0 14px}
.g-words th{text-align:left;font-weight:var(--w-medium);color:var(--muted);font-size:13px;padding:6px 16px 6px 0;border-bottom:1px solid var(--line)}
.g-words td{padding:10px 16px 10px 0;border-bottom:1px solid var(--line);vertical-align:top}
.g-words tr{scroll-margin-top:calc(var(--topbar,56px) + 12px)}
.g-words td:first-child{color:var(--ink);white-space:nowrap}
.g-words tr:target td{background:var(--accent-soft)}
.g-nx{display:flex;justify-content:space-between;gap:20px;border-top:1px solid var(--line);padding-top:16px;margin-top:26px;font-size:14px}
.g-nx a{color:var(--accent-ink)}
.g-nx a:last-child{text-align:right;margin-left:auto}
.g-toc{border-left:1px solid var(--line);padding:34px 16px;font-size:13px;line-height:1.45;position:sticky;top:var(--topbar,56px);align-self:start;max-height:calc(100dvh - var(--topbar,56px));min-height:calc(100dvh - var(--topbar,56px));overflow:auto}
.g-toc h2{font-size:var(--fs-s);color:var(--muted);font-weight:var(--w-medium);margin:0 0 8px;letter-spacing:0}
.g-toc nav+nav{margin-top:20px}
.g-toc a{display:block;padding:4px 0;color:var(--ink2)}
.g-toc a:hover{color:var(--ink)}
.g-toc a.on{color:var(--accent-ink);font-weight:var(--w-medium)}
.g-toc .f{margin-top:22px;padding-top:14px;border-top:1px solid var(--line);color:var(--muted);line-height:1.5}
.g-toc .f span{display:flex;gap:6px;align-items:center;color:var(--ok-ink)}
.g-toc .f .maybe{color:var(--warn-ink)}
.g-here{display:none}
.g-home{max-width:1120px;margin:0 auto;padding:40px 40px 60px}
.g-home h1{font-size:34px;line-height:1.15;margin:0 0 8px;color:var(--ink);font-weight:var(--w-strong);letter-spacing:-.015em}
.g-home .lede{font-size:17px;line-height:1.5;color:var(--ink2);margin:0 0 24px;max-width:62ch}
.g-who{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:26px}
.g-who button{border:1px solid var(--line2);border-radius:var(--r-m);padding:9px 14px;font:inherit;font-size:14px;line-height:20px;color:var(--ink2);background:var(--panel);cursor:pointer}
.g-who button:hover{background:var(--hover)}
.g-who .on,.g-who .on:hover{background:var(--accent-soft);border-color:var(--accent);color:var(--accent-ink);font-weight:var(--w-medium)}
.g-cols{display:grid;grid-template-columns:minmax(0,1fr) 290px;gap:52px}
.g-part{display:grid;grid-template-columns:190px minmax(0,1fr);gap:24px;border-top:1px solid var(--line);padding:14px 0 12px}
.g-part h2{margin:0;color:var(--ink);font-size:15px;line-height:1.5;font-weight:var(--w-strong);letter-spacing:0}
.g-part h2 small{display:block;color:var(--muted);font-size:13px;font-weight:var(--w-text,400);margin-top:2px;line-height:1.4}
.g-part ol{list-style:none;margin:0;padding:0}
.g-part a{display:flex;gap:10px;padding:4px 6px;margin:0 -6px;border-radius:var(--r-s);font-size:14.5px;line-height:1.5;color:var(--ink2)}
.g-part a:hover{background:var(--hover)}
.g-part a i{font-style:normal;width:20px;text-align:right;color:var(--faint);flex:none}
.g-part a i svg{vertical-align:-2px}
.g-part a.dn i{color:var(--ok-ink)}
.g-part a.at,.g-part a.at i{color:var(--accent-ink);font-weight:var(--w-medium)}
.g-part .g-on{margin-left:auto;white-space:nowrap}
.g-side h2{font-size:15px;color:var(--ink);margin:0 0 4px;font-weight:var(--w-strong);letter-spacing:0}
.g-side p{font-size:13.5px;color:var(--muted);margin:0 0 10px;line-height:1.45}
.g-side a{display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--line);padding:8px 0;font-size:14px;color:var(--ink2)}
.g-side a:hover{color:var(--ink)}
.g-side a svg{color:var(--faint)}
.g-hb{display:inline-grid;flex:none;place-items:center;width:32px;height:32px;padding:0;border-radius:var(--r-m);border:0;background:none;color:var(--muted);cursor:pointer}
.g-hb:hover{background:var(--hover);color:var(--ink)}
.g-hb.on{background:var(--accent-soft);color:var(--accent-ink)}
.g-m{display:inline-grid;place-items:center;width:20px;height:20px;margin-left:2px;border:0;background:none;color:var(--faint);vertical-align:middle;border-radius:var(--r-xs);padding:0;cursor:pointer}
.g-m:hover{color:var(--ink)}
.g-m.on{color:var(--accent-ink);background:var(--accent-soft)}
.g-tip{position:fixed;z-index:60;width:min(340px,calc(100vw - 20px));max-height:60dvh;overflow:auto;background:var(--raise);border:1px solid var(--line);border-radius:var(--r-l);box-shadow:var(--shadow3);padding:14px 16px;font-size:13.5px;line-height:1.5;color:var(--ink2)}
.g-tip>b{color:var(--ink);display:block;margin-bottom:4px;font-size:14px;font-weight:var(--w-strong)}
.g-tip .g-words p{margin:0}
.g-tip>a:not(:hover){text-decoration:none}
.g-tip>a{color:var(--accent-ink);display:inline-block;margin-top:8px}
.g-dock{outline:0}
.g-dock .sdock-face{color:var(--muted)}
.g-dock .sdock-title{cursor:default}
.g-dock .sdock-title:hover{background:none}
.g-dock a{text-decoration:none}
.g-p{padding:16px 18px 20px;overflow:auto;flex:1;font-size:14px;line-height:1.55;color:var(--ink2)}
.g-p h2{font-size:19px;line-height:1.25;color:var(--ink);margin:0 0 6px;font-weight:var(--w-strong)}
.g-p h3{font-size:13px;color:var(--muted);font-weight:var(--w-medium);margin:20px 0 6px}
.g-p>p{margin:0 0 12px}
.g-says{font-size:12.5px;color:var(--muted);margin-top:6px}
.g-row{display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--line);color:var(--ink);cursor:pointer;list-style:none}
.g-row::-webkit-details-marker{display:none}
.g-row:hover{color:var(--accent-ink)}
.g-row small{margin-left:auto;color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.g-row svg{flex:none;color:var(--muted)}
.g-part-of[open] .g-row svg{transform:rotate(90deg)}
.g-part-of .g-words{padding:0 0 12px 24px}
.g-part-of .g-words p{margin:0}
.g-foot{padding:10px 12px;border-top:1px solid var(--line);display:flex;gap:8px;align-items:center}
.g-ask{flex:1;display:flex;align-items:center;gap:8px;border:1px solid var(--line2);border-radius:var(--r-l);padding:9px 12px;color:var(--muted);background:var(--raise);font:inherit;font-size:13.5px;text-align:left;cursor:pointer}
.g-ask:hover{background:var(--hover);color:var(--ink)}
.g-ask .sface{color:var(--leaf)}
.g-cov{padding:4px 0 40px}
.g-sum{display:flex;border:1px solid var(--line);border-radius:var(--r-l);overflow:hidden;margin:14px 0 22px;background:var(--panel)}
.g-sum div{flex:1;padding:14px 18px;border-right:1px solid var(--line)}
.g-sum div:last-child{border:0}
.g-sum dd{margin:0;font-size:26px;line-height:1.2;color:var(--ink);font-weight:var(--w-strong);font-variant-numeric:tabular-nums}
.g-sum dt{font-size:13px;color:var(--muted)}
.g-sum .ok dd{color:var(--ok-ink)}
.g-sum .warn dd{color:var(--warn-ink)}
.g-sum .bad dd{color:var(--bad-ink)}
.g-cov :is(h2,summary){font-size:15px;line-height:1.5;color:var(--ink);margin:22px 0 4px;display:flex;gap:8px;align-items:center;font-weight:var(--w-strong);letter-spacing:0}
.g-cov summary{cursor:pointer;list-style:none}
.g-cov summary::-webkit-details-marker{display:none}
.g-cov em{font-style:normal;color:var(--muted);font-weight:var(--w-text,400)}
.g-cov ul{list-style:none;margin:0;padding:0}
.g-dot{width:9px;height:9px;border-radius:var(--r-pill);flex:none}
.g-dot.warn{background:var(--warn-fill)}
.g-dot.bad{background:var(--bad-fill)}
.g-dot.ok{background:var(--ok-fill)}
.g-l{display:grid;grid-template-columns:230px 116px minmax(0,1fr) auto;gap:16px;align-items:center;border-top:1px solid var(--line);padding:11px 0;font-size:14px;color:var(--ink2)}
.g-l b,.g-l b a{color:var(--ink);font-weight:var(--w-medium)}
.g-l b a:not(:hover){text-decoration:none}
.g-l small{color:var(--muted);font-size:13px}
.g-l .acts{display:flex;gap:6px}
@media (max-width:1100px){
.g-doc{grid-template-columns:240px minmax(0,1fr)}
.g-toc{display:none}
.g-art{padding:28px 32px 60px}
.g-cols{gap:36px}
}
@media (max-width:760px){
.g-doc{display:block}
.g-tree{display:none;position:static;height:auto;border-right:0;border-bottom:1px solid var(--line)}
.g-tree.open{display:block}
.g-here{display:flex;justify-content:space-between;align-items:center;width:100%;min-height:44px;padding:0 18px;border:0;border-bottom:1px solid var(--line);font:inherit;font-size:14px;color:var(--ink2);background:var(--bg);cursor:pointer}
.g-here[aria-expanded=true] svg{transform:rotate(180deg)}
.g-art{padding:22px 18px 90px}
.g-art h1,.g-home h1{font-size:27px}
.g-know{grid-template-columns:1fr;gap:10px}
.g-taught{flex-wrap:wrap}
.g-taught a{margin-left:26px;text-align:left}
.g-home{padding:24px 18px 90px}
.g-cols{grid-template-columns:minmax(0,1fr);gap:28px}
.g-part{grid-template-columns:minmax(0,1fr);gap:6px}
.g-part a,.g-tree a:not(.t),.g-tree section>button,.g-side a{min-height:40px;align-items:center}
.g-who{display:grid;grid-template-columns:1fr 1fr}
.g-who button{text-align:center;padding:9px 6px}
.g-words td:first-child{white-space:normal}
.g-sum{display:grid;grid-template-columns:1fr 1fr}
.g-sum div:nth-child(2){border-right:0}
.g-sum div:nth-child(-n+2){border-bottom:1px solid var(--line)}
.g-l{grid-template-columns:minmax(0,1fr) auto;gap:4px 12px}
.g-l>span:not(.acts){grid-column:1/-1}
.g-l .acts{grid-column:1/-1;margin-top:4px}
}
`;
