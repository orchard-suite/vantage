/** One item's page (item-page.ts): its head (what it is, its title, what it is part of), the controls of its facts, its question card, its proposal's cards, and its forms. Its card, folds, and columns are look-item-card.ts. */
export const ITEM_CSS = `
.item-case{max-width:1180px;gap:14px}
/* Three lines over the one card (VAN-5084): what it is, its title as wide as the page, and what it is part of. */
.it-top{display:flex;flex-direction:column;gap:7px;min-width:0}
.it-top h1{margin:0;font:400 var(--fs-3xl)/1.12 var(--display);letter-spacing:-.01em;overflow-wrap:anywhere;text-wrap:pretty}
.it-top>form{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.it-top>form .field{flex:1 1 260px}
/* What an epic is for: its first sentence, as wide as its card. */
.it-for{max-width:866px;margin:0;color:var(--muted);font:400 14px/1.5 var(--font);text-wrap:pretty}
@container (max-width:640px){.it-for{font-size:14.5px}}
.it-mark{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;min-height:26px;color:var(--ink2);font-size:var(--fs-s)}
.it-mark>.ls-ty{flex:none;height:25px;padding:0 10px;font-size:var(--fs-m)}
.it-key{display:none}
.peek-b .it-key{display:inline-flex}
.it-acts{display:inline-flex;align-items:center;gap:20px;margin-left:auto}
.it-act{position:relative;display:inline-flex;align-items:center;gap:7px;min-height:26px;padding:0;border:0;background:none;color:var(--ink);font:inherit;cursor:pointer}
.it-act::after{content:"";position:absolute;inset:-9px -8px}
.it-act:hover:not(:disabled){text-decoration:underline 1px;text-underline-offset:3px}
.it-act:disabled{color:var(--faint);cursor:default}
.it-act .sface{color:var(--leaf)}
.ic-up{display:flex;align-items:center;gap:8px;min-width:0;color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.ic-up>:not(.ic-parent){flex:none}
.ic-up.open{flex-wrap:wrap;white-space:normal}
.ic-up-step{display:inline-flex;align-items:center;gap:6px;color:var(--faint)}
.ic-up.open>.ic-up-step{flex:0 1 auto}
.ic-up-step a{color:var(--muted);text-decoration:none;overflow-wrap:anywhere}
.ic-up-step a:hover{color:var(--ink);text-decoration:underline}
.ic-up-more{position:relative;display:inline-flex;align-items:center;min-height:24px;padding:0 4px;border:0;background:none;color:var(--muted);cursor:pointer}
.ic-up-more:hover{color:var(--ink)}
.ic-parent{position:relative;display:inline-flex;align-items:center;gap:8px;min-width:0;color:var(--ink);text-decoration:none}
.ic-parent .t{min-width:0;overflow:hidden;text-overflow:ellipsis}
.ic-up.open .t{overflow-wrap:anywhere}
.ic-parent:hover .t{text-decoration:underline 1px;text-underline-offset:3px}
:is(.ic-up-more,.ic-parent)::after{content:"";position:absolute;inset:-10px -2px}
.ic-up-ask{display:inline-flex;align-items:center;min-height:20px;padding:0 8px;border-radius:var(--r-pill);background:var(--accent-soft);color:var(--accent-ink);font-weight:var(--w-strong)}
/* A fact a person may set reads as the fact, with a chevron: no box until it is opened. */
.it-choice{width:auto;max-width:100%;field-sizing:content;height:auto;min-height:24px;padding:0 20px 0 0;border:0;border-radius:var(--r-xs);background-color:transparent;background-position:right 2px center}
.case .psub{margin:0;color:var(--muted);font-size:var(--fs-s)}
.case .psub a{display:inline-flex;align-items:center;min-height:24px;color:var(--ink2);text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.case .psub a:hover{color:var(--ink);text-decoration-color:currentColor}
.case .psub .key-chip,.case .psub a.key{color:var(--muted);text-decoration:none}
.ic-says{margin:0;font:var(--w-medium) var(--fs-xl)/1.45 var(--font);color:var(--ink);text-wrap:pretty}
.ip-ev a{color:var(--ink2);text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.ic-nobody{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}
.work-body.ic-nobody>.none{margin:0;color:var(--ink2);font-size:15px}
.work-body.ic-nobody>.btn{margin:0}
.ic-nobody>form{flex-basis:100%}
.it-fact-btn{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.it-fact-btn:hover{color:var(--accent-ink)}
.it-sited{display:flex;flex-direction:column;gap:2px}
.it-sited a{color:inherit;text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.it-sited a:hover{text-decoration-color:var(--accent)}
.it-pick-feature{flex-direction:column;align-items:stretch}
.it-pick-list{list-style:none;margin:0;padding:0;max-height:240px;overflow:auto;display:flex;flex-direction:column}
.it-pick-list [aria-pressed=true]{color:var(--accent-ink)}
.it-pick-dom{margin:0;display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center}
.it-pick-dom [aria-pressed=true]{background:var(--accent-soft);color:var(--accent-ink)}
.it-pick-acts{display:flex;gap:6px;justify-content:flex-end}
/* What a request still lacks is said in the color of a thing that waits on a person. */
.it-look,.wl-t .wl-look{color:var(--warn-ink)}
form.it-note,form.it-link{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
form.it-note .field,form.it-link .field{flex:1 1 220px;height:30px}
.it-days label{display:inline-flex;align-items:center;gap:6px;color:var(--muted);font-size:var(--fs-s)}
.it-days .field{flex:0 1 auto}
.it-holder{display:inline-flex;align-items:center;gap:6px}
/* What under it can be worked now, and how long each step took: grouped lists of keys. */
.item-links{display:flex;flex-direction:column;gap:14px}
.item-links h3{margin:0 0 4px;font-size:var(--fs-s);font-weight:600;color:var(--muted)}
.item-links ul{list-style:none;margin:0;padding:0}
.item-links li{margin:2px 0;overflow-wrap:anywhere}
.item-links li>a{display:inline-block;min-height:24px;line-height:24px}
.item-links .t{color:var(--muted)}
@container main (max-width:640px){
.ip-card .ip-tick{width:44px;height:44px;margin:-14px}
.it-fact-btn,.ic-up.open .ic-up-step a,.case:not(.item-case) .psub a{min-height:44px}
.ic-up-st{margin-left:auto}
}
.ins-card .ins-lead{font-size:var(--fs-l);line-height:1.45;margin:0 0 12px;text-wrap:pretty}
.ins-card .ins-acts{display:flex;flex-wrap:wrap;align-items:flex-start;gap:6px}
.ins-card .ins-place{color:var(--muted);font-size:var(--fs-s);margin:8px 0 16px}
.item-more{position:relative;margin-left:auto}
.item-more>summary{list-style:none}
.item-more:not(.item-hand)>summary{width:28px;padding:0;justify-content:center}
.item-more>summary::-webkit-details-marker{display:none}
.item-hand+.item-more{margin-left:0}
.iq{margin:12px 0}.iq-card{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:16px;border:1px solid var(--line2);border-radius:var(--r-card);background:var(--panel);font-size:var(--fs-l);line-height:1.5}.iq-card.in{margin:0;padding:0;border:0;border-radius:0;background:none}.iq-box{display:flex;flex-direction:column;gap:6px;padding:8px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel)}.iq-card .iq-box{padding:0;border:0;border-radius:0;background:none}.iq-box .field{max-width:none;resize:vertical;field-sizing:content}
.rate{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px 8px;margin:0;padding:0;border:0;max-width:340px}.rate label{position:relative;display:grid;margin:0}.rate input{position:absolute;inset:0;margin:0;opacity:0;cursor:pointer}.rate span{display:grid;place-items:center;height:44px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel);font-size:var(--fs-l);color:var(--ink)}.rate input:hover+span{border-color:var(--accent)}.rate input:checked+span{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}.rate input:focus-visible+span{outline:2px solid var(--accent);outline-offset:2px}.rate small{grid-column:1/3;color:var(--muted);font-size:var(--fs-s)}.rate small:last-child{grid-column:4/6;text-align:right}.oi-main>.nw+.iq{margin-top:14px}.iq-two{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.iq-solved>.iq-box{margin-top:10px}.iq-box .ap-in{flex:none}.iq-field{display:grid;gap:4px;font-size:var(--fs-s);color:var(--muted)}.iq-field .field{color:var(--ink)}.iq-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px;justify-content:flex-end}.iq-said{margin-right:auto;color:var(--muted);font-size:var(--fs-s)}.iq-acts{display:flex;flex-wrap:wrap;gap:8px;margin-left:auto;justify-content:flex-end}
.iq-head{display:grid;gap:8px}.iq-top{display:flex;align-items:flex-start;gap:8px}.iq-top>:first-child{flex:1;min-width:0}.iq-top>.btn{flex:none}.iq-h{margin:0;font:600 var(--fs-xl)/1.3 var(--font);color:var(--ink);overflow-wrap:anywhere}
.iq-why{margin:0;color:var(--ink2);max-width:80ch}.iq-why b{color:var(--ink);font-weight:600}
.iq-silent{margin:0;color:var(--muted);font-size:var(--fs-s)}
.iq-steps{display:grid;gap:8px}.iq-list{margin:0;padding:0;list-style:none;display:grid;gap:8px}.iq-step{display:grid;gap:6px;padding:10px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel)}.iq-step .iq-acts{justify-content:flex-end}.iq-need{margin:0;color:var(--muted);font-size:var(--fs-s)}.iq-look{margin:0;color:var(--ink2);font-size:var(--fs-s)}.iq-look p{margin:4px 0 0}.iq-found{padding:0 12px;color:var(--muted);font-size:var(--fs-s)}.iq-found>summary{display:inline-flex;align-items:center;gap:6px;cursor:pointer;list-style:none;color:var(--ok-ink)}.iq-found>summary::-webkit-details-marker{display:none}.iq-found>ul{margin:6px 0 0;padding:0 0 0 20px;display:grid;gap:4px;color:var(--ink2)}.iq-back>summary{color:var(--muted)}.iq-secret{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 8px;align-items:center}.iq-secret .iq-said{grid-column:1/-1;margin:0}
.iq-ways{display:grid;gap:6px}.iq-out{display:flex;flex-wrap:wrap;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-s)}.iq-explained{margin:0;padding:8px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--well);color:var(--ink);max-width:80ch;display:grid;gap:4px}.iq-explained p{margin:0;white-space:pre-wrap}.iq-explained span{color:var(--muted);font-size:var(--fs-s)}.iq-explained .iq-as-written{color:inherit;font-size:inherit;white-space:pre-wrap}
.iq-agent{padding-top:10px;border-top:1px solid var(--line2);color:var(--muted);font-size:var(--fs-m)}.iq-agent>summary{cursor:pointer}.iq-agent>summary:hover{color:var(--ink)}.iq-agent[open]{display:grid;gap:8px}.iq-agent>:not(summary){margin-block:8px 0}.iq-agent .ap-in{flex:none}.iq-agent .field{max-width:none;resize:vertical;field-sizing:content}.iq-checks{margin:0;padding:0 0 0 18px;display:grid;gap:4px}
.snooze-day{display:flex;flex-wrap:wrap;align-items:end;gap:6px;padding:8px;border-top:1px solid var(--line)}.snooze-day label{display:flex;flex-direction:column;gap:4px;font-size:var(--fs-s);color:var(--muted)}
.item-more>.menu{position:absolute;right:0;top:calc(100% + 4px);z-index:6;min-width:180px}
.item-quiet>summary{list-style:none;display:inline-flex;align-items:center;gap:6px;min-height:28px;color:var(--muted);font-size:var(--fs-s);cursor:pointer}
.item-quiet>summary::-webkit-details-marker{display:none}
.item-quiet>summary:hover{color:var(--ink)}
.item-quiet[open]>summary{margin-bottom:8px}
.work-note textarea{resize:vertical}
.rq-acts{display:flex;flex-wrap:wrap;gap:8px}
.item-sec h2,.work-body>h2{margin:0 0 10px;font:var(--w-strong) var(--fs-l) var(--font);letter-spacing:var(--tight);color:var(--ink)}
.work-body{padding:0;border:0;background:none;margin-bottom:8px;max-width:68ch}
.work-body>.rec-body{margin:0}
.work-body>*+*{margin-top:22px}
.work-body .rec-body h2{margin:28px 0 10px;font:var(--w-strong) var(--fs-m) var(--font);letter-spacing:0;color:var(--ink)}
.work-body .rec-body>h2:first-child{margin-top:0}
/* The box that writes on a request, and what its asker may change (VAN-3155). */
.rp-acts{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px}
.rp-acts>.ghost:first-child{margin-right:auto}
.rp-files{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:4px 12px;color:var(--ink2);font-size:var(--fs-s)}
.rp-files>li{display:inline-flex;align-items:center;gap:2px}
.rp-own{display:flex;flex-direction:column;gap:12px;margin-top:18px!important}
.rp-own>.rp-acts{justify-content:flex-start}
.rp-who{display:flex;align-items:flex-start;gap:10px}
.rp-who>span{display:flex;flex-direction:column;color:var(--muted);font-size:var(--fs-s);line-height:1.45}
.rp-who b{color:var(--ink);font-weight:var(--w-medium);font-size:var(--fs-m)}
/* The help pages a team answers with, under the box it writes in. */
.rp-help{display:flex;flex-direction:column;align-items:stretch;gap:8px;margin:0 0 14px}
.rp-on{margin:0 0 14px}
.rp-help b{color:var(--ink2);font-size:var(--fs-s);font-weight:var(--w-medium)}
.rp-help ul{gap:6px}
.rp-help li{display:flex;align-items:center;justify-content:space-between;gap:12px}
.rp-help li>a{min-width:0;overflow-wrap:anywhere}
.rp-help li>.btn{flex:none}
/* The jobs that do what a request asks, under its card, for its team. */
.item-case .rj{margin-top:14px}
.rj{padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.rj h2{margin:0 0 10px;font:var(--w-strong) var(--fs-s) var(--font);color:var(--ink2)}
.rj li{display:flex;align-items:flex-start;gap:10px}
.rj li>svg{flex:none;margin-top:2px;color:var(--muted)}
.rj li>div{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:0}
.rj li b,.rj li a{font-weight:var(--w-medium);overflow-wrap:anywhere}
.rj li span{color:var(--muted);font-size:var(--fs-s);line-height:1.45}
.rj li .btn{margin-top:6px}
/* A proposal's changes on its move card, each drawn as the card it would be (VAN-5017). */
.ip-ev{margin:0;color:var(--muted);font-size:var(--fs-s);line-height:1.6;text-wrap:pretty}
.ip-ev>span{margin-left:4px}
.ip-ev .key-t{color:var(--ink2)}
.ip-ev .key-t::before{content:"\\00b7  ";color:var(--faint)}
.ip-sep{display:inline-block;width:10px}
.ip-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px;margin-top:6px}
.ip-card{display:flex;flex-direction:column;gap:8px;min-width:0;padding:14px 14px 12px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--raise)}
.ip-card.off{border-style:dashed;background:none}
.ip-card.off h3{color:var(--muted)}
.ip-top{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:var(--fs-s)}
.ip-tick{display:inline-grid;place-items:center;width:24px;height:24px;margin:-4px;cursor:pointer}
.ip-tick>input{width:16px;height:16px;margin:0;accent-color:var(--accent);cursor:pointer}
.ip-verb{font:var(--w-strong) var(--fs-s)/1 var(--font);letter-spacing:.04em;text-transform:uppercase;color:var(--chg)}
.ch-new .ip-verb{color:var(--add)}
.ch-drop .ip-verb{color:var(--del)}
.ip-where{margin-left:auto;text-align:right;overflow-wrap:anywhere}
.ip-card h3{margin:0;font:var(--w-medium) var(--fs-xl)/1.35 var(--font);color:var(--ink);overflow-wrap:anywhere}
.ip-lead{margin:0;color:var(--ink2);font-size:var(--fs-m)}
.ip-page{display:grid;gap:8px;min-width:0;font-size:var(--fs-m);line-height:1.5}
.ip-page ul{margin:0;padding-left:18px;color:var(--ink2)}
.ip-swap{display:grid;border:1px solid var(--line);border-radius:var(--r-m);overflow:hidden}
.ip-swap>*{padding:6px 10px;text-decoration:none;white-space:pre-wrap;overflow-wrap:anywhere}
.ip-swap del{background:var(--bad-bg);color:var(--ink)}
.ip-swap ins{background:var(--ok-bg);color:var(--ink)}
.ip-diff{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin:0;font-size:var(--fs-m)}
.ip-diff>span{color:var(--muted)}
.ip-diff del{color:var(--muted)}
.ip-diff ins{text-decoration:none;color:var(--ink)}
.ip-tags{display:flex;flex-wrap:wrap;gap:6px}
.ip-tags>span{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:var(--r-pill);background:var(--hover);color:var(--ink2);font-size:var(--fs-s);white-space:nowrap}
.ip-more>summary{display:inline-flex;align-items:center;min-height:24px;color:var(--accent-ink);font-size:var(--fs-s);cursor:pointer;list-style:none}
.ip-more>summary::-webkit-details-marker{display:none}
.ip-more>.rec-body{margin-top:8px;font-size:var(--fs-m)}
.ip-lens h3{margin:8px 0 4px;font:var(--w-strong) var(--fs-s) var(--font);color:var(--muted)}
.ip-lens ul{margin:0;padding-left:18px;color:var(--ink2);font-size:var(--fs-m)}
.work-part,.work-unknown,.work-stamp{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.work-part .field,.work-unknown .field,.work-stamp .field{height:30px;min-width:min(200px,100%)}
.ip{display:flex;flex-direction:column;gap:8px;flex-basis:100%}
.ip>.btn{align-self:flex-start}
.ip-sheet{display:flex;flex-direction:column;gap:8px}
.ip-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.ip-row{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--sunken)}
.ip-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.ip-title,.ip-meta,.ip-preview,.ip-none{margin:0}
.ip-title{color:var(--ink);overflow-wrap:anywhere}
.ip-meta{font-size:var(--fs-s);color:var(--muted)}
.ip-preview{font-size:var(--fs-s);color:var(--ink2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ip-none{color:var(--ink2)}
`;

/** A goal on its page and in its workspace's goals view (goal-view.ts, VAN-3085). */
export const GOAL_CSS = `
.gl-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin-bottom:10px}
.gl-bar{--gl-c:var(--accent);--gl-ink:var(--ink2);display:inline-flex;align-items:center;gap:8px;min-width:140px}
.gl-bar.met,.gl-bar.track,.gl.met,.gl.track{--gl-c:var(--path-emerald);--gl-ink:var(--health-ok)}
.gl-bar.risk,.gl.risk{--gl-c:var(--path-amber);--gl-ink:var(--health-risk)}
.gl-track{position:relative;display:inline-flex;width:120px;height:8px;border-radius:var(--r-pill);background:var(--well)}
.gl-fill{position:absolute;inset:0;display:flex;border-radius:inherit;overflow:hidden}
.gl-pace{position:absolute;top:-4px;bottom:-4px;width:2px;margin-left:-1px;border-radius:var(--r-2xs);background:var(--ink)}
.gl-gap{position:absolute;top:0;bottom:0;background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--gl-c) 70%,transparent) 0 3px,transparent 3px 6px)}
.gl-past{position:absolute;right:-7px;top:50%;margin-top:-5px;width:0;height:0;border-left:6px solid var(--gl-c);border-top:5px solid transparent;border-bottom:5px solid transparent}
.gl-st{display:inline-flex;align-items:center;gap:5px;color:var(--gl-ink);font-size:var(--fs-s);white-space:nowrap}
.gl-st::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--gl-c)}
.gl-pacew.behind{color:var(--warn-ink)}
.gl-pacew{color:var(--muted);font-size:var(--fs-s)}
.gl-track i{display:block;height:100%}
.gl-a{background:var(--gl-c,var(--accent))}
.gl-t{background:color-mix(in srgb,var(--gl-c,var(--accent)) 45%,var(--panel))}
.gl-parts{display:flex;flex-wrap:wrap;gap:4px 16px;margin:0 0 10px;color:var(--muted);font-size:var(--fs-s)}
.gl-parts i{display:inline-block;width:10px;height:10px;margin-right:6px;vertical-align:-1px;border-radius:var(--r-2xs)}
.gl-area-a{fill:var(--gl-c,var(--accent))}
.gl-area-t{fill:color-mix(in srgb,var(--gl-c,var(--accent)) 45%,var(--panel))}
.gl-att{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.gl-att li{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;font-size:var(--fs-s)}
.gl-att .m{color:var(--muted);font-family:var(--mono)}
.gl-bar b{font-weight:var(--w-strong);font-size:var(--fs-s)}
.gl-basis,.gl-none,.gl-src{color:var(--muted);font-size:var(--fs-s)}
.gl-tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 10px}
.gl-tiles div{padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.gl-tiles small{display:block;color:var(--muted);font-size:var(--fs-xs)}
.gl-tiles strong{font-size:var(--fs-m);font-weight:var(--w-strong)}
.gl-chart{display:block;width:100%;max-width:640px;height:auto;margin:4px 0 10px}
.gl-dot{fill:var(--accent)}
.gl-base,.gl-target{stroke:var(--line2);stroke-dasharray:4 4}
.gl-target{stroke:var(--ok-line)}
.gl-tick{fill:var(--muted);font-size:11px}
@media (max-width:640px){.gl-tick{font-size:15px}}
@media (max-width:480px){.gl-tick{font-size:20px}}
.gl-form{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 10px}
.gl-form .field{height:30px;min-width:min(160px,100%)}
.gl-form [name=value],.gl-form [name=points]{flex:0 1 200px}
.gl-form [name=note]{flex:1;min-width:min(220px,100%)}
.gl-conf{display:inline-flex;align-items:center;gap:6px;font-size:var(--fs-s);color:var(--ink2);white-space:nowrap}
.gl-conf-steps{display:inline-flex;align-items:flex-end;gap:2px;height:12px}
.gl-conf-steps i{width:4px;border-radius:var(--r-2xs);background:var(--line2)}
.gl-conf-steps i:nth-child(1){height:5px}.gl-conf-steps i:nth-child(2){height:8px}.gl-conf-steps i:nth-child(3){height:12px}
.gl-conf.high .on{background:var(--ok-ink)}.gl-conf.medium .on{background:var(--warn-ink)}.gl-conf.low .on{background:var(--bad-ink)}
.gl-conf.low{color:var(--bad-ink)}
.gl-sure{margin:0 0 10px;font-size:var(--fs-s)}
.gl-conf-pick{display:inline-flex;gap:4px}
.gl-flag{color:var(--warn-ink);font-size:var(--fs-s)}
.gl h3{margin:14px 0 6px;font-size:var(--fs-m)}
.gl-line{margin:0 0 12px}
.gl-steps{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
.gl-step{margin-left:calc(var(--depth) * 20px)}
.gl-step-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:8px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.gl-step.self>.gl-step-row{border-color:var(--accent);border-left-width:3px}
.gl-step-row .k{font:510 var(--fs-s) var(--mono)}
.gl-step-row .t{flex:1;min-width:min(200px,100%)}
.gl-step-row .m{color:var(--muted);font-size:var(--fs-s)}
.gl-beside{margin:4px 0 0 20px;font-size:var(--fs-s)}
.gl-beside summary{color:var(--muted);cursor:pointer}
.gl-beside ul{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:4px}
.gl-kids,.gl-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.gl-kids li,.gl-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:8px 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.gl-row{margin-left:calc(var(--depth) * 20px)}
.gl-kids .k,.gl-row .k{font:510 var(--fs-s) var(--mono)}
.gl-kids a.k,a.gl-all{display:inline-flex;align-items:center;min-height:24px}
.gl-key{margin:4px 0 0}
.gl-kids .t,.gl-row .t{flex:1;min-width:min(200px,100%)}
.gl-kids .m,.gl-row .m{color:var(--muted);font-size:var(--fs-s)}
.gl-row .gl-flag{flex-basis:100%;margin:0}
.gl-up{margin:0 0 10px;font-size:var(--fs-s);color:var(--ink2)}
.gl-boards{display:flex;flex-wrap:wrap;gap:4px 16px;margin:8px 0 0;font-size:var(--fs-s)}
.gl-total{margin:0 0 10px;font-size:var(--fs-s);color:var(--ink2)}
.dec-page section > h2 .ct{margin-left:8px;color:var(--muted);font-weight:400}
.gl-dropped{margin:14px 0 0}
.gl-dropped summary{cursor:pointer;font-size:var(--fs-s);color:var(--muted)}
.gl-reports{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px 16px}
.gp-round{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--well)}
.gp-round.done{border-color:var(--ok-line);background:var(--ok-bg)}
.gp-round-text{flex:1;min-width:min(260px,100%);font-size:var(--fs-s);color:var(--ink2)}
.gp-round-text b{color:var(--ink)}
.gp-ask{margin-left:6px;color:var(--muted)}
.gp-goal{display:flex;flex-direction:column;gap:10px;padding:14px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.gp-goal-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
.gp-goal-head h2{flex:1;min-width:min(200px,100%);margin:0;font-size:var(--fs-m)}
.gp-goal-head .k{font:510 var(--fs-s) var(--mono)}
.gp-goal-head .m{color:var(--muted);font-size:var(--fs-s)}
.gp-goal .gl-form{margin:0}
.gp-sent{display:inline-flex;align-items:center;gap:4px;font-size:var(--fs-s);color:var(--ok-ink)}
.gp-sent.changed{color:var(--warn-ink)}
.gp-field{display:flex;flex-direction:column;gap:6px;padding-top:10px;border-top:1px solid var(--line)}
.gp-field-head{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;min-height:28px}
.gp-name{font-weight:var(--w-strong);font-size:var(--fs-s)}
.gp-how{color:var(--muted);font-size:var(--fs-xs)}
.gp-field.drafted .gp-how:first-of-type{color:var(--warn-ink)}
.gp-acts{display:inline-flex;gap:4px;margin-left:auto}
.gp-acts .btn{display:inline-flex;align-items:center;gap:4px}
.gp-words{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}
.gp-edit{display:flex;flex-direction:column;gap:6px}
.gp-text{width:100%;height:auto;min-height:96px;padding:8px 10px;line-height:1.5;resize:vertical}
.gp-edit-row{display:flex;align-items:center;gap:6px}
.gp-count{margin-right:auto;color:var(--muted);font-size:var(--fs-xs)}
.gp-count.over{color:var(--bad-ink)}
@media (max-width:640px){.gl-tiles{grid-template-columns:1fr}.gl-row{margin-left:calc(var(--depth) * 10px)}}
`;
