/**
 * One decision record's page (record-view.ts) and the view of what it
 * connects to (record-ties.ts), set as an official paper is: a contents
 * rail, a column of text with its numbers hung in the margin, and a margin
 * of notes beside it. The page lays itself out by the room it has, in three
 * steps: with its margin, without it, and as one column.
 */
export const RECORD_CSS = `
.rd{container:rd/inline-size;color:var(--ink);font:400 14px/1.45 var(--font)}
.rd p{margin:0}
.rd h2{margin:0;font:400 27px/1.15 var(--display);letter-spacing:-.01em;color:var(--ink)}
.rd-mute{color:var(--muted)}
.rd-key{font:var(--w-medium) 12px/18px var(--mono);color:var(--ink2);white-space:nowrap}
.rd-st{display:inline-flex;align-items:center;gap:6px;font:var(--w-medium) 12px/18px var(--font);color:var(--ok-ink)}
.rd-st::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
.rd-st:is(.superseded,.deprecated,.declined){color:var(--muted)}
.rd-st:is(.superseded,.deprecated,.declined)::before{background:none;border:1.5px solid currentColor}
.rd-st.proposed{color:var(--warn-ink)}
.rd-page{display:grid;grid-template-columns:176px minmax(0,1fr);gap:56px;max-width:1148px;margin:0 auto}
.rd-toc{position:sticky;top:calc(var(--topbar) + 16px);align-self:start;display:flex;flex-direction:column;max-height:calc(100vh - var(--topbar) - 32px);padding-top:6px;overflow-y:auto;scrollbar-width:none;font:400 13px/1.35 var(--font)}
.rd-toc>a{display:flex;justify-content:space-between;gap:8px;flex:none;padding:6px 0 6px 12px;border-left:2px solid var(--line);color:var(--muted);text-decoration:none}
.rd-toc>a:hover{color:var(--ink)}
.rd-toc>a[aria-current]{border-color:var(--ink);color:var(--ink);font-weight:var(--w-medium)}
.rd-toc>a.sub{padding-left:24px}
.rd-toc>a i{font-style:normal;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.rd-toc>a.bad i{color:var(--bad-ink)}
.rd-toc>a.rd-back{justify-content:flex-start;padding:0 0 14px;border:0;color:var(--accent-ink);font-weight:var(--w-medium)}
.rd-step{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;flex:none;margin-top:20px;color:var(--muted);font-size:12px}
.rd-step kbd{padding:1px 5px;border:1px solid var(--line2);border-radius:var(--r-xs);font:var(--w-medium) 11px var(--mono)}
.rd-step a{display:inline-flex;align-items:center;min-height:24px;color:var(--accent-ink);text-decoration:none}
.rd-step a:hover{text-decoration:underline}
.rd-paper{--in:40px;--tx:calc(644px - var(--in));max-width:916px;min-width:0}
.rd-paper.flat{--in:0px}
.rd-paper section{scroll-margin-top:calc(var(--topbar) + 24px)}
.rd-top{display:grid;grid-template-columns:minmax(0,1fr) 236px;gap:0 36px;align-items:stretch;margin-bottom:28px;padding-bottom:22px;border-bottom:1px solid var(--ink)}
.rd-head{display:flex;flex-direction:column;min-width:0}
.rd-head .rd-cat{margin-left:10px;color:var(--muted);font-size:13px}
.rd-head h1{margin:6px 0 12px;font:400 34px/1.12 var(--display);letter-spacing:-.012em;text-wrap:balance;overflow-wrap:anywhere;color:var(--ink)}
.rd-facts{display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px;color:var(--ink2);font:400 13px/20px var(--font)}
.rd-head .rd-facts{margin-top:auto}
.rd-facts b{font-weight:var(--w-medium);color:var(--ink)}
.rd-card{display:grid;grid-template-columns:1fr 1fr;gap:0 16px;align-self:start;padding:10px 14px 8px;border:1px solid var(--line2);border-radius:var(--r-ml);background:var(--raise);color:var(--ink);font:400 13px/1.4 var(--font);text-decoration:none}
.rd-card:hover{border-color:var(--ink2)}
.rd-card>span{display:flex;justify-content:space-between;gap:10px;padding:3px 0;border-top:1px solid var(--line)}
.rd-card>span:nth-of-type(-n+3){border-top:0}
.rd-card>.h{grid-column:1/-1;padding-top:0;font-weight:var(--w-strong)}
.rd-card>.h span{font-weight:var(--w-medium);color:var(--accent-ink)}
.rd-card b{font-weight:var(--w-strong);font-variant-numeric:tabular-nums}
.rd-card .no,.rd-card .no b{color:var(--muted)}
.rd-card .bad,.rd-card .bad b{color:var(--bad-ink)}
.rd-card svg{display:block;grid-column:1/-1;width:100%;height:46px;margin:0 0 4px}
.rd-card circle{fill:var(--ink2)}
.rd-card path{fill:none;stroke:var(--line2);stroke-width:1.25}
.rd-card rect{fill:var(--raise);stroke:var(--ink);stroke-width:1.75}
.rd-card rect.bad{stroke:var(--bad-ink)}
.rd-menu{display:none}
.rd-dead{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px;margin:0 0 20px;padding:12px 16px;border-radius:var(--r-m);background:var(--ink);color:var(--panel);font:400 15px/1.45 var(--font)}
.rd-dead b{font-weight:620}
.rd-dead a,.rd-flag a{color:inherit;text-decoration:underline;text-underline-offset:3px}
.rd-paper.dead .rd-head h1,.rd-paper.dead .rd-sec,.rd-paper.dead .rd-sec .rd-prose,.rd-paper.dead .rd-sec .rd-n{color:var(--muted)}
.rd-flag{margin:0 0 24px;padding:10px 14px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink);font:400 14px/1.45 var(--font)}
.rd-paper>.alert{margin:0 0 24px}
.rd-paper>.rc-ask{margin:0 0 40px}
.rd-sec{margin:0 0 20px}
.rd-sec>h2{margin:0 0 18px}
.rd-sub{margin:22px 0 10px var(--in);font:var(--w-strong) 16px/1.35 var(--font);scroll-margin-top:calc(var(--topbar) + 24px)}
.rd-sub.small{margin-top:14px;font-size:14.5px;color:var(--ink2)}
.rd-row{display:grid;grid-template-columns:var(--in) minmax(0,1fr) 236px;align-items:start;padding:0 0 20px}
.rd-row>.rd-prose{grid-column:2;min-width:0;margin-right:36px}
.rd-n{font:400 23px/26px var(--display);color:var(--ink)}
.rd-row>aside{grid-column:3;display:flex;flex-direction:column;gap:12px;padding-top:3px}
.rd-row.bullet{position:relative;padding-bottom:8px}
.rd-row.bullet>.rd-prose{padding-left:20px}
.rd-row.bullet::before{content:"";position:absolute;left:calc(var(--in) + 5px);top:11px;width:5px;height:5px;border-radius:50%;background:var(--ink2)}
.rd-row.bullet+.rd-row:not(.bullet){margin-top:12px}
.rd-note,.rd-chg{display:block;padding-left:12px;border-left:1px solid var(--line2);color:var(--muted);font:400 12.5px/1.4 var(--font);text-decoration:none;overflow-wrap:anywhere}
.rd-note .rd-key{display:block;color:var(--accent-ink);line-height:17px}
.rd-note>a{display:block;color:inherit;text-decoration:none}
.rd-note>a:hover{color:var(--ink)}
.rd-note.old{border-color:var(--warn-ink)}
.rd-note em{display:block;font-style:normal;color:var(--warn-ink)}
.rd-note em a{color:inherit;text-decoration:underline;text-underline-offset:3px}
.rd-prose{font:400 16px/1.62 var(--font);color:var(--ink);overflow-wrap:break-word}
.rd .rd-prose p{margin:0 0 12px}
.rd-prose :is(ul,ol){margin:0 0 12px;padding-left:20px}
.rd-prose li{margin:0 0 6px}
.rd-prose :is(h2,h3,h4,h5){margin:20px 0 6px;font:var(--w-strong) 15px/1.4 var(--font);letter-spacing:0;color:var(--ink)}
.rd-prose>:first-child{margin-top:0}
.rd .rd-prose>:last-child{margin-bottom:0}
.rd-prose code{padding:1px 5px;border-radius:var(--r-xs);background:var(--sunken);font:500 .84em/1.4 var(--mono);overflow-wrap:anywhere;font-variant-ligatures:none}
.rd-prose pre{max-width:100%;margin:0 0 14px;padding:10px 12px;overflow-x:auto;border-radius:var(--r-m);background:var(--sunken);font-size:14px}
.rd-prose pre code{padding:0;background:none;overflow-wrap:normal}
.rd-prose a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.rd-prose :is(a.key,a.v-key,.key){font:var(--w-medium) .84em var(--mono);color:var(--accent-ink);text-decoration:none}
.rd-prose strong{font-weight:620}
.rd-prose .none{color:var(--muted)}
.rd-prose .v-table{overflow-x:auto;margin:0 0 14px}
.rd-prose table{border-collapse:collapse;font-size:13.5px;line-height:1.45}
.rd-prose :is(th,td){padding:7px 14px 7px 0;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
.rd-prose th{font-weight:var(--w-strong)}
.rd-prose th code,.rd-prose table code{font-size:12px}
.rd-prose th code{white-space:nowrap}
.rd-prose blockquote{margin:0 0 14px;padding:2px 0 2px 16px;border-left:2px solid var(--line2);color:var(--ink2)}
.rd .rd-prose blockquote>:last-child{margin-bottom:0}
.rd-part{margin:44px 0 0;padding-top:26px;border-top:1px solid var(--line)}
.rd-part>h2{margin-bottom:16px}
.rd-part>h2+.rd-mute{margin:-12px 0 16px;font-size:13px}
.rd-in{margin-left:var(--in)}
.rd-in>*{max-width:var(--tx)}
.rd-in.rd-prose>.v-table{max-width:none}
.rd-rule,.rd-work{max-width:var(--tx);margin:22px 0 0 var(--in)}
.rd-rule{padding:12px 0 12px 16px;border-left:3px solid var(--ink)}
.rd-rule p{font:var(--w-medium) 16px/1.5 var(--font)}
.rd-rule small{display:block;color:var(--muted);font-size:12.5px}
.rd-rule small a{color:inherit;text-decoration:underline;text-underline-offset:3px}
.rd-work h3{margin:0 0 8px;font:var(--w-strong) 14px/1.4 var(--font)}
.rd-work ol{margin:0;padding:0;list-style:none;border-bottom:1px solid var(--line)}
.rd-work li a{display:grid;grid-template-columns:76px minmax(0,1fr) auto;gap:12px;padding:9px 0;border-top:1px solid var(--line);color:inherit;text-decoration:none}
.rd-work li a:hover .t{text-decoration:underline;text-underline-offset:3px}
.rd-work .t{min-width:0;overflow-wrap:anywhere}
.rd-work small{color:var(--muted);font-size:12.5px;line-height:20px;text-align:right}
.rd-work small::first-letter{text-transform:uppercase}
.rd-work>p{margin-top:8px;color:var(--muted);font-size:13px}
.rd-sign{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:18px 28px;margin:30px 0 0 var(--in);padding-top:14px;border-top:1px solid var(--ink)}
.rd-sign small{display:block;color:var(--muted);font-size:12.5px;line-height:18px}
.rd-sign b{display:block;font:var(--w-medium) 15px/22px var(--font)}
.rd-sign .rd-cite{display:inline-flex;align-items:center;gap:6px;min-height:24px;padding:0;border:0;background:none;color:var(--ink);font:var(--w-medium) 13px/22px var(--mono);cursor:pointer}
.rd-sign .rd-cite svg{color:var(--muted)}
.rd-sign .rd-cite.soft,.rd-sign .rd-cite.soft svg{color:var(--ok-ink)}
.rd-exact{margin-top:12px;color:var(--ink2)}
.rd-exact summary{min-height:24px;color:var(--muted);font-size:13px;cursor:pointer}
.rd-exact p{margin-top:10px}
.rd-two{display:grid;grid-template-columns:1fr 1fr;gap:36px;margin-left:var(--in)}
.rd-two>div{min-width:0}
.rd-two h3{margin:0 0 8px;padding-bottom:7px;border-bottom:1px solid var(--line);font:var(--w-strong) 14px/1.4 var(--font)}
.rd-two .rd-prose,.rd-alts .rd-prose{font-size:15px;line-height:1.55}
.rd-two .rd-prose ul{padding-left:18px}
.rd-alts{margin-left:var(--in)}
.rd-alts>div{display:grid;grid-template-columns:minmax(0,260px) minmax(0,1fr);gap:28px;padding:14px 0;border-top:1px solid var(--line)}
.rd-alts>div>.rd-prose:first-child{font-weight:var(--w-strong)}
.rd-dare{max-width:var(--tx);margin:0 0 20px;padding-left:14px;border-left:2px solid var(--line2);font-size:15px;line-height:1.55}
.rd-dare h3{margin:0;font:var(--w-strong) 15px/24px var(--font)}
.rd-dare h3 a{display:inline-block;min-height:24px;color:var(--ink);text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.rd-dare small{display:block;margin-top:12px;color:var(--muted);font-size:12.5px;line-height:18px}
.rd-dare p+p{margin-top:10px}
.rd-more>summary,button.rd-more{display:inline-flex;align-items:center;min-height:32px;padding:0;border:0;background:none;color:var(--accent-ink);font:var(--w-medium) 13px var(--font);list-style:none;cursor:pointer}
.rd-more>summary::-webkit-details-marker{display:none}
.rd-more[open]>summary{display:none}
.rd-hist{margin-left:var(--in)}
.rd-hist .r>span::first-letter{text-transform:uppercase}
.rd-hist .r{display:grid;align-items:baseline;grid-template-columns:104px minmax(0,1fr) auto;gap:0 12px;padding:8px 0;border-top:1px solid var(--line)}
.rd-hist .r>small{color:var(--muted);font-size:12.5px;line-height:20px}
.rd-hist .r>span{min-width:0;overflow-wrap:anywhere}
.rd-hist .r>button{min-height:24px;padding:0;border:0;background:none;color:var(--accent-ink);font:400 13px/20px var(--font);cursor:pointer}
.rd-hist .r>button:hover{text-decoration:underline}
.rd-hist .d{grid-column:2/-1;padding:8px 0 6px;color:var(--muted);font-size:12.5px}
.rd-hist .d .rec-rev{margin-top:8px}
.rd-hist .rd-more{display:flex;width:100%;border-top:1px solid var(--line)}
.rd-low,.rd-one{display:none}
.rd-view{max-width:916px;min-width:0}
.rd-view>header{margin:0 0 22px}
.rd-view h1{max-width:820px;margin:5px 0 8px;font:400 28px/1.15 var(--display);letter-spacing:-.012em;text-wrap:balance;overflow-wrap:anywhere}
.rd-view h2{margin:0 0 2px}
.rd-view section{margin:0 0 44px;padding-top:24px;border-top:1px solid var(--line);scroll-margin-top:calc(var(--topbar) + 16px)}
.rd-view section:first-of-type{border-top-color:var(--ink)}
.rd-view section>p.rd-mute{margin:0 0 18px;font-size:13px}
.rd-go{display:none}
.rd-line{display:grid;grid-template-columns:minmax(0,1fr) 220px minmax(0,1fr);gap:0 64px;align-items:stretch}
.rd-col{display:flex;flex-direction:column;gap:8px;min-width:0}
.rd-col h3{margin:0 0 4px;font:var(--w-medium) 12px/18px var(--font);color:var(--muted)}
.rd-col .cards{display:flex;flex-direction:column;gap:8px;margin:auto 0}
.rd-box{position:relative;display:block;padding:9px 12px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--raise);color:var(--ink);font:400 13px/1.4 var(--font);text-decoration:none;overflow-wrap:anywhere}
.rd-box:hover{border-color:var(--ink2)}
.rd-box>.rd-key{display:flex;justify-content:space-between;gap:10px}
.rd-box small{min-width:0;color:var(--muted);font:400 12px/18px var(--font);white-space:normal;text-align:right}
.rd-box::before{content:"";position:absolute;top:50%;width:32px;border-top:1.5px solid var(--line2)}
.rd-box i{position:absolute;top:-5px;bottom:-5px;border-left:1.5px solid var(--line2)}
.rd-box:first-child i{top:50%}
.rd-box:last-of-type i{bottom:50%}
.rd-col.from .rd-box::before,.rd-col.from .rd-box i{right:-33px}
.rd-col.to .rd-box::before,.rd-col.to .rd-box i{left:-33px}
.rd-me{position:relative;top:15px;align-self:center;padding:18px;border:1.5px solid var(--ink);border-radius:var(--r-l);background:var(--raise);text-align:center}
.rd-me .rd-key{display:block;color:var(--ink);font-size:14px}
.rd-me small{display:block;margin-top:4px;color:var(--muted);font-size:12.5px}
.rd-me:is(.from,.both)::before,.rd-me:is(.to,.both)::after{content:"";position:absolute;top:50%;width:33px;border-top:1.5px solid var(--line2)}
.rd-me::before{left:-34px}
.rd-me::after{right:-34px}
.rd-group{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 8px;margin:24px 0 4px;font:var(--w-strong) 15px/1.4 var(--font)}
:is(h2,.rd-mute)+.rd-group{margin-top:0}
.rd-group a{color:inherit;text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:3px}
.rd-group span{color:var(--muted);font-weight:400;font-size:13px}
.rd-r{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 20px;padding:10px 0;border-top:1px solid var(--line);color:inherit;text-decoration:none}
a.rd-r:hover b{text-decoration:underline;text-underline-offset:3px}
.rd-r b{font-weight:var(--w-medium);overflow-wrap:anywhere}
.rd-r .rd-key{margin-right:10px;color:var(--accent-ink)}
.rd-r p{grid-column:1;color:var(--ink2);font-size:13px;line-height:1.5}
.rd-r p.rd-mute{color:var(--muted)}
.rd-r>small{color:var(--muted);font-size:12.5px;line-height:20px;text-align:right}
.rd-r>small.bad{color:var(--bad-ink)}
.rd-none{color:var(--muted);font-size:14px}
.rd-view section>h2+.rd-none{margin-top:6px}
.rd-hid{margin-top:8px;color:var(--muted);font-size:13px}
::highlight(rd-found){background-color:color-mix(in srgb,var(--star) 30%,transparent)}
@container rd (max-width:1120px){
.rd-page{grid-template-columns:150px minmax(0,1fr);gap:36px}
.rd-paper{--tx:680px}
.rd-top{grid-template-columns:minmax(0,1fr)}
.rd-row{grid-template-columns:var(--in) minmax(0,1fr)}
.rd-row>.rd-prose{margin-right:0}
.rd-row>.rd-prose>:is(p,ul,ol){max-width:var(--tx)}
.rd-row>aside{grid-column:2;gap:6px;margin:8px 0 0;padding-top:0}
.rd-note .rd-key{display:inline;margin-right:6px}
.rd-note>a{display:inline-block}
.rd-room{display:none}
.rd-top{position:relative}
.rd-id{min-height:24px}
.rd-top>.rd-card{position:absolute;top:-5px;right:0;display:flex;gap:0 16px;padding:3px 12px}
.rd-card svg,.rd-top>.rd-card>.h{display:none}
.rd-top>.rd-card>span{gap:6px;border-top:0}
}
@container rd (max-width:880px){
.rd-top>.rd-card{display:none}
div.rd-low{display:block;margin:28px 0 0 var(--in)}
a.rd-low{display:inline;color:var(--bad-ink);text-decoration:none}
a.rd-low:hover{text-decoration:underline;text-underline-offset:3px}
.rd-card{grid-template-columns:repeat(4,auto);gap:0 24px;padding:10px 14px}
.rd-card.five{grid-template-columns:repeat(5,auto)}
.rd-card>span{justify-content:flex-start;border-top:0}
.rd-card>.h{justify-content:space-between}
}
@container rd (max-width:760px){
.rd-page{display:block}
.rd-toc{display:none}
.rd-paper{--in:28px}
.rd-paper.flat{--in:0px}
.rd-top{margin-bottom:16px;padding-bottom:12px}
.rd-id,.rd-wide{display:none}
.rd-one{display:inline}
a.rd-low{display:inline-flex;align-items:center;min-height:44px;margin:-12px 0}
div.rd-low{margin-left:0}
.rd-head h1{margin-top:0}
.rd-head h1{font-size:28px;line-height:1.15;text-wrap:wrap}
.rd-card,.rd-card.five{grid-template-columns:1fr 1fr;gap:0 18px}
.rd-card>span{justify-content:space-between}
.rd-menu{display:block;margin:0 0 20px;border:1px solid var(--line2);border-radius:var(--r-m)}
.rd-menu>summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;padding:0 12px;font:var(--w-medium) 14px var(--font);list-style:none;cursor:pointer}
.rd-menu>summary::-webkit-details-marker{display:none}
.rd-menu>summary span{display:inline-flex;align-items:center;gap:6px}
.rd-menu>summary svg{color:var(--muted)}
.rd-menu>a{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;padding:0 12px;border-top:1px solid var(--line);color:var(--ink);text-decoration:none}
.rd-menu>a.sub{padding-left:28px}
.rd-menu>a.back{color:var(--accent-ink)}
.rd-menu>a i{font-style:normal;color:var(--muted)}
.rd-n{font-size:21px}
.rd-in,.rd-work,.rd-rule,.rd-sign,.rd-two,.rd-alts,.rd-hist{margin-left:0}
.rd-sign{grid-template-columns:1fr 1fr}
.rd-two,.rd-alts>div{grid-template-columns:minmax(0,1fr)}
.rd-two{gap:24px}
.rd-alts>div{gap:10px}
.rd-work li a{grid-template-columns:minmax(0,1fr) auto}
.rd-work .t{grid-column:1/-1;grid-row:2}
.rd-hist .r{grid-template-columns:minmax(0,1fr);gap:2px}
.rd-hist .r>button{justify-self:start;min-height:44px}
.rd-hist .d{grid-column:1}
.rd-note>a{display:flex;flex-wrap:wrap;align-items:center;min-height:44px}
.rd-more>summary,button.rd-more,.rd-sign .rd-cite,a.rd-r{min-height:44px}
.rd-sign .rd-cite{margin:-11px 0}
.rd-r p{grid-column:1/-1}
.rd-group a,.rd-dare h3 a,.rd .alert-act>a{display:inline-block;padding:12px 0;margin:-12px 0}
.rd .ro a{display:inline-block;padding:5px 0;margin:-5px 0}
.rd .ro .caps{font-size:12px}
.rd-prose td a{display:inline-block;min-height:30px}
.rd-go{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:12px;font:var(--w-medium) 14px var(--font)}
.rd-go a{display:inline-flex;align-items:center;gap:6px;min-height:44px;color:var(--accent-ink);text-decoration:none}
.rd-go a.bad{color:var(--bad-ink)}
.rd-line{display:flex;flex-direction:column;gap:20px}
.rd-me,.rd-box::before,.rd-box i{display:none}
}
`;
