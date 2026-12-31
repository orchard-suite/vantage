/**
 * A finished sprint's review (VAN-3211), as its owner approved it drawn:
 * what it did, its time on one clock, then each piece of work with the
 * problem, how it is now, and its pictures, beside what the reader may do
 * next. An agent's mark on a picture wears the color of what needs a
 * person, and a comment's the color comments wear everywhere. A list of
 * plans beside the page takes room from it, so there the narrow rules come
 * sooner (LIST). First, what a request's card draws of the same pictures
 * (item-got.tsx).
 */

/** The list of plans at the left of Orchestrate (look-orchestrate.ts), and the widths under which the page is one column, and a phone's. */
const LIST = 264;
const ONE_COLUMN = 1080;
const PHONE = 700;

const narrow = (v: string): string => `
${v} .aar-cols,${v} .aar-cols.two{grid-template-columns:minmax(0,1fr)}
${v} .aar-cols.two .aar-sec+.aar-sec{border-top:1px solid var(--line)}
${v} .aar-next{border-left:0;border-top:1px solid var(--line);padding:26px 0 0}
${v} .aar-stay{position:static;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 36px}
${v} .aar-stay>h3{grid-column:1/-1}
${v} .aar-nx:nth-of-type(2){border-top:0}`;

const phone = (v: string): string => `
${v}{padding-bottom:32px}
${v} .aar-hd{padding:16px 0 20px;gap:12px}
${v} .aar-ttl h2{font-size:28px;flex:1 1 100%;order:-1}
${v} .aar-ttl>.oz-title{flex:1 1 100%;order:-1}
${v} .aar-ttl>.sp{display:none}
${v} .aar-acts{display:grid;grid-template-columns:1fr 1fr 44px;width:100%}
${v} .aar-acts .btn{height:44px;width:100%;justify-content:center;padding:0 8px}
${v} .aar-acts>.oz-drop{grid-area:1/3}
${v} .aar-acts>.to-chief{grid-area:1/1/2/3}
${v} .aar-acts>.btn.p{grid-column:2/4}
${v} .aar-says{font-size:20px}
${v} :is(.aar-bn,.aar-pp){grid-template-columns:minmax(0,1fr);gap:14px}
${v} .aar-pp.phn{grid-template-columns:1fr 1fr;gap:10px}
${v} .aar-pr{columns:1}
${v} .aar-c>header{flex-wrap:wrap}
${v} .aar-c h4{flex:1 1 100%}
${v} .btn.s{height:44px}
${v} .aar-w textarea{font-size:16px}
${v} :is(.aar-ft,.aar-nx,.aar-ep,.aar-bw,.aar-ok,.aar-fx) .aar-k{padding:13px 0;margin:-13px 0}
${v} .aar-nx>.aar-k{padding:7px 0 16px;margin:-7px 0 -16px;justify-self:start}
${v} .aar-ax{margin:0}
${v} .aar-lr{grid-template-columns:minmax(0,1fr) auto;padding-bottom:9px}
${v} .aar-lr>.aar-lw{grid-column:1/-1;grid-row:2;height:14px}
${v} .aar-lr>:is(.aar-lt,.aar-lm){padding:9px 0 5px}
${v} .aar-stay{grid-template-columns:minmax(0,1fr)}
${v} .aar-nx:nth-of-type(2){border-top:1px solid var(--line)}
${v} .aar-nx input:not([type=checkbox]){height:44px;font-size:16px}
${v} .aar-nx .btn{height:44px;font-size:var(--fs-m)}
${v} .aar-ch .sc{grid-template-columns:minmax(0,1fr);gap:22px}`;

export const REVIEW_CSS = `
.rq-c{display:grid;gap:8px;min-width:0}
.rq-c+.rq-c{padding-top:16px;border-top:1px solid var(--line)}
.rq-say{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}
.rq-say b{color:var(--ink);font-weight:var(--w-strong)}
.rq-why{color:var(--muted);font-size:var(--fs-s)}
.rq-why a{color:var(--accent-ink)}
.rq-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;align-items:start}
.rq-pair.one{grid-template-columns:minmax(0,calc(50% - 7px))}
.rq-pair.rq-tall{grid-template-columns:240px minmax(0,1fr)}
.rq-pair.rq-tall>.rq-p{max-width:240px}
.rq-p{margin:0;display:grid;gap:6px;min-width:0}
.rq-p figcaption{font-size:var(--fs-s);color:var(--muted)}
.rq-p figcaption b{color:var(--ink2);font-weight:var(--w-medium)}
.rq-i{position:relative;display:block;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--well)}
.rq-i img{display:block;width:100%;border-radius:calc(var(--r-m) - 1px)}
.rq-q{margin:0;border-left:2px solid var(--warn-line);padding-left:10px;color:var(--ink2);max-width:78ch;white-space:pre-wrap;overflow-wrap:anywhere}
.ra{display:grid;gap:14px;margin-top:14px}
.ra .rq-c+.rq-c{padding-top:14px}
.ra .rq-q{white-space:normal;font-size:inherit;line-height:inherit}
.ra .rq-why a{text-decoration:none}
.ra .rq-why a:hover{text-decoration:underline}
.ra .rq-q>:first-child,.ra-w p{margin-top:0}
.ra .rq-q>:last-child,.ra-w p{margin-bottom:0}
.ra-w{display:grid;gap:8px;min-width:0}
.ra-w+.ra-w{margin-top:10px}
.rq-tag{display:inline-flex;align-items:center;height:24px;padding:0 9px;border-radius:var(--r-pill);background:color-mix(in srgb,var(--group-you) 12%,var(--bg));color:color-mix(in srgb,var(--group-you) 80%,var(--ink));font-size:var(--fs-s);font-weight:var(--w-medium)}
.oz .sl small.you{color:color-mix(in srgb,var(--group-you) 76%,var(--ink))}
.aar{width:100%;max-width:1720px;margin-inline:auto;padding:0 var(--gap) 72px}
.aar :is(h2,h3,h4,p){margin:0}
.aar .btn.ic{width:32px;padding:0;justify-content:center}
.aar-hd{padding:22px 0 26px;display:grid;gap:14px}
.aar-ttl{display:flex;align-items:center;gap:10px 12px;flex-wrap:wrap}
.aar-ttl h2{font:400 34px/1.1 var(--display);overflow-wrap:anywhere}
.aar-acts{display:flex;gap:10px;flex-wrap:wrap}
.aar-says{font:400 23px/1.32 var(--display);color:var(--ink2);max-width:54ch;text-wrap:pretty}
.aar-fx{display:flex;flex-wrap:wrap;gap:6px 26px;color:var(--muted);font-size:var(--fs-l)}
.aar-fx>span{display:inline-flex;align-items:center;gap:7px}
.aar-fx b{color:var(--ink);font-weight:var(--w-strong)}
.aar-fx svg{flex:none}
.aar-fx .good svg{color:var(--group-building)}
.aar-fx .off svg{color:var(--group-you)}
.aar-fx .left svg{color:var(--group-ready)}
.aar-k{border:0;padding:0;background:none;color:var(--accent-ink);font:inherit;text-align:left;cursor:pointer}
.oz a.aar-k{color:var(--accent-ink)}
.aar-k:hover{text-decoration:underline;text-underline-offset:3px}
.aar-cols{display:grid;grid-template-columns:minmax(0,1fr) 336px;gap:0 64px;border-top:1px solid var(--line)}
.aar-cols.one{grid-template-columns:minmax(0,1fr)}
.aar-cols.two{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.aar-sec{padding:26px 0 30px;min-width:0}
.aar-sec+.aar-sec{border-top:1px solid var(--line)}
.aar-cols.two .aar-sec+.aar-sec{border-top:0}
.aar .aar-lab{font:var(--w-strong) var(--fs-l)/1.3 var(--font);color:var(--ink);display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.aar-lab span{color:var(--muted);font-weight:400;font-variant-numeric:tabular-nums}
.aar-lab+*{margin-top:14px}
.aar .aar-lab.off{color:var(--group-you);font-weight:700}
.aar-ep{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:4px 14px;padding-bottom:4px}
.aar-ep h3{font:400 26px/1.15 var(--display);color:var(--ink)}
.aar-ep>div{display:flex;align-items:baseline;gap:6px 14px;flex-wrap:wrap;color:var(--muted)}
.aar-ep>.btn{grid-area:1/2}
.aar-ep>.aar-w{grid-column:1/-1;margin-top:8px}
.aar-c{padding:26px 0 28px;display:grid;gap:14px;min-width:0;scroll-margin-top:16px}
.aar-c+.aar-c{border-top:1px solid var(--line)}
.aar-cols .aar-c:first-child{padding-top:0}
.aar-ep+.aar-c{padding-top:20px}
.aar-c>header{display:flex;gap:6px 14px;align-items:baseline}
.aar-c h4{font:var(--w-strong) 17px/1.35 var(--font);color:var(--ink);flex:1;min-width:0;text-wrap:pretty;overflow-wrap:anywhere}
.aar-c h4 span{color:var(--muted);font-weight:400;font-size:var(--fs-m);margin-left:6px;white-space:nowrap}
.aar-bn{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 36px}
.aar-bn.one{grid-template-columns:minmax(0,1fr)}
.aar-bn>div{display:grid;gap:5px;align-content:start}
.aar-bn small{font-size:var(--fs-s);color:var(--muted)}
.aar-bn p{font-size:15px;line-height:1.55;max-width:62ch;text-wrap:pretty;overflow-wrap:break-word;color:var(--ink)}
.aar-bn .was p{color:var(--muted)}
.aar-pr{list-style:none;margin:0;padding:0;columns:2;column-gap:36px;color:var(--muted)}
.aar-pr li{break-inside:avoid;display:grid;grid-template-columns:14px minmax(0,1fr);gap:8px;padding:3px 0;overflow-wrap:break-word}
.aar-pr svg{margin-top:2px;color:var(--group-building)}
.aar-pr .no svg{color:var(--group-ready)}
.aar-ft{display:flex;flex-wrap:wrap;gap:4px 18px;color:var(--muted)}
.aar-ft b{font-weight:var(--w-medium);color:var(--ink2)}
.aar-ft span>a:hover{text-decoration:underline;text-underline-offset:3px}
.aar-nt{border-left:2px solid var(--line2);padding-left:14px;color:var(--ink2);display:grid;gap:4px;max-width:96ch;overflow-wrap:break-word}
.aar-nt small{color:var(--muted);font-size:var(--fs-s)}
.aar-nt b{font-weight:var(--w-strong)}
.aar-nt.aar-q{border-left-color:var(--group-you)}
.aar-scr{display:grid;gap:8px}
.aar-scr>b{font-weight:var(--w-medium);color:var(--ink2)}
.aar-pp{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;align-items:start}
.aar-pp.one{grid-template-columns:minmax(0,var(--own,760px))}
.aar-pp.phn{grid-template-columns:repeat(2,minmax(0,250px))}
.aar-pp>p{align-self:center;color:var(--ink2);max-width:62ch}
.aar-p{margin:0;display:grid;gap:6px;min-width:0}
.aar-p figcaption{font-size:var(--fs-s);color:var(--muted)}
.aar-im{display:block;overflow:auto;max-height:680px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--well)}
.aar-pp.phn .aar-im{max-height:none}
.aar-im>span{position:relative;display:block;overflow:hidden}
.aar-im img{display:block;width:100%}
.aar-im img:not([data-in]){aspect-ratio:16/10}
.aar-hit{position:absolute;inset:0;width:100%;padding:0;border:0;background:none;cursor:crosshair;touch-action:pan-y pinch-zoom}
.aar-hit:focus-visible{outline:2px solid var(--accent);outline-offset:-3px}
.aar-mk{position:absolute;box-sizing:border-box;border:2px solid var(--group-you);border-radius:var(--r-s);padding:0;background:none;pointer-events:none}
.aar-mk.me{border-color:var(--warn-ink);background:color-mix(in srgb,var(--warn-ink) 9%,transparent)}
.aar-mk.all{inset:0;border:0;background:none}
button.aar-mk{cursor:pointer}
button.aar-mk:not(.all),button.aar-mk .aar-n{pointer-events:auto}
.aar-n{display:grid;place-items:center;flex:none;width:20px;height:20px;border-radius:50%;background:var(--warn-ink);color:var(--panel);font:normal var(--w-medium) var(--fs-xs)/1 var(--font)}
.aar-mk .aar-n{position:absolute;right:-10px;top:-10px}
.aar-mk.all .aar-n{right:8px;top:8px}
.aar-mk .aar-n.r{right:2px}
.aar-mk .aar-n.t{top:2px}
.aar-time{border-top:1px solid var(--line);padding:18px 0 22px;display:grid;gap:12px}
.aar-time>header{display:flex;flex-wrap:wrap;gap:6px 32px;justify-content:space-between;align-items:baseline}
.aar-time>header p{color:var(--ink2);font-size:var(--fs-l)}
.aar-lg{display:flex;flex-wrap:wrap;gap:6px 22px;color:var(--muted)}
.aar-lg span{display:inline-flex;align-items:center;gap:7px}
.aar-lg i{width:8px;height:8px;border-radius:var(--r-2xs)}
.aar-lg b{color:var(--ink);font-weight:var(--w-medium);font-variant-numeric:tabular-nums}
.aar-band{position:relative;display:block;height:12px;border-radius:var(--r-2xs);background:var(--line2);overflow:hidden}
.aar-band i{position:absolute;top:0;bottom:0;border-right:1px solid var(--bg);border-radius:var(--r-2xs)}
.aar-ln{display:grid;position:relative}
.aar-ax{position:relative;height:18px;margin:0 128px 0 calc(40% + 18px);color:var(--faint);font-size:var(--fs-xs)}
.aar-ax span{position:absolute;transform:translateX(-50%);white-space:nowrap}
.aar-lr{display:grid;grid-template-columns:40% minmax(0,1fr) 110px;column-gap:18px;border-top:1px solid var(--line);color:var(--ink);border-radius:var(--r-2xs)}
a.aar-lr:hover{background:var(--hover)}
.aar-lr>.aar-lt{padding:7px 0;line-height:1.35;font-weight:var(--w-medium);overflow-wrap:break-word;min-width:0}
.aar-lr>.aar-lt small{display:block;color:var(--muted);font-weight:400;font-size:var(--fs-s)}
.aar-lr:is(.all,.moved,.removed,.dropped,.open)>.aar-lt{color:var(--muted)}
.aar-lr.all>.aar-lt{font-weight:400}
.aar-lr>.aar-lw{position:relative}
.aar-lr>.aar-lw>.aar-band{position:absolute;inset:50% 0 auto;margin-top:-6px}
.aar-lr>.aar-lw>i{position:absolute;top:50%;height:12px;margin-top:-6px;border-radius:var(--r-2xs);min-width:3px}
.aar-lr>.aar-lw>i.g{top:0;bottom:0;height:auto;min-width:0;width:1px;margin:0;border-radius:0;background:var(--grid)}
.aar-lr>.aar-lm{padding:7px 0;text-align:right;color:var(--muted);font-variant-numeric:tabular-nums}
.aar-ch{padding-top:14px;border-top:1px solid var(--line)}
.aar-ch .sc{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 48px}
.aar-ch .sc.one{grid-template-columns:minmax(0,1fr)}
.aar-ch .sc h4{font:var(--w-medium) var(--fs-m)/1.4 var(--font);color:var(--ink2)}
.aar-next{border-left:1px solid var(--line);padding:26px 0 0 32px;min-width:0}
.aar-stay{position:sticky;top:22px;display:grid}
.aar-stay>h3{font:400 22px/1.2 var(--display);color:var(--ink);margin-bottom:6px}
.aar-nx{padding:14px 0 16px;display:grid;gap:7px;align-content:start;border-top:1px solid var(--line);min-width:0}
.aar-nx:first-of-type{border-top:0}
.aar-nx>b{font-weight:var(--w-strong);color:var(--ink)}
.aar-nx p{color:var(--muted);text-wrap:pretty}
.aar-fld{display:flex;gap:8px;margin-top:3px}
.aar-fld input{flex:1;width:0;min-width:0;height:32px;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--sunken);color:var(--ink);padding:0 10px;font:inherit}
.aar-row{display:flex;gap:10px;align-items:baseline;justify-content:space-between}
.aar-row>span{min-width:0;overflow-wrap:break-word}
.aar-row>small{color:var(--muted);font-size:var(--fs-s)}
.aar-cm{display:grid;grid-template-columns:20px minmax(0,1fr);gap:9px;align-items:start;width:100%;padding:0;border:0;border-radius:var(--r-s);background:none;color:inherit;font:inherit;text-align:left;overflow-wrap:anywhere;cursor:pointer}
.aar-cm:hover{background:var(--hover)}
.aar-cm small{display:block;color:var(--muted);font-size:var(--fs-s)}
.aar .aar-rule{display:inline-flex;align-items:center;gap:5px;color:var(--group-building)}
.aar-ok{display:grid;grid-template-columns:14px minmax(0,1fr);gap:9px;color:var(--ink2);overflow-wrap:break-word}
.aar-ok svg{margin-top:2px;color:var(--group-building)}
.aar-w{border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel);padding:12px;display:grid;gap:10px;width:100%;max-width:560px}
.aar-w.over{outline:2px dashed var(--accent)}
.aar-w textarea{field-sizing:content;width:100%;min-height:44px;max-height:240px;resize:none;border:1px solid var(--line2);border-radius:var(--r-m);padding:9px 10px;outline:0;background:var(--sunken);color:var(--ink);font:15px/1.5 var(--font)}
.aar-w>div{display:flex;gap:8px;align-items:center}
.aar-sw{display:grid;grid-template-columns:32px minmax(0,1fr);gap:10px;align-items:start;border-top:1px solid var(--line);padding-top:10px;cursor:pointer}
.aar .aar-w .aar-sw input{appearance:none;width:32px;height:18px;min-height:0;min-width:0;margin:1px 0 0;border-radius:var(--r-pill);background:var(--line2);position:relative;cursor:pointer}
.aar-sw input::after{content:"";position:absolute;left:2px;top:2px;width:14px;height:14px;border-radius:50%;background:var(--panel);transition:translate var(--d-1)}
.aar-sw input:checked{background:var(--group-building)}
.aar-sw input:checked::after{translate:14px 0}
.aar-sw input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.aar-sw small{display:block;color:var(--muted);font-size:var(--fs-s)}
.aar-nl{list-style:none;margin:0;padding:0}
.aar-nl li{display:grid;grid-template-columns:14px minmax(0,1fr) auto;gap:4px 10px;padding:9px 0;border-top:1px solid var(--line);font-size:15px;align-items:baseline;overflow-wrap:break-word}
.aar-nl li>svg{align-self:center;color:var(--group-building)}
.aar-nl .todo>svg{color:var(--group-ready)}
.aar-nl small{color:var(--muted);font-size:var(--fs-s)}
.aar-nl .pr-ask{grid-column:1/-1}
.aar-bw{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 16px;padding:10px 0;border-top:1px solid var(--line);overflow-wrap:break-word}
.aar-bw>div{display:grid;gap:2px;justify-items:end}
.aar-bw small{grid-column:1/-1;color:var(--muted);font-size:var(--fs-s)}
@container main (max-width:${ONE_COLUMN}px){${narrow('.aar')}
}
@container main (max-width:${ONE_COLUMN + LIST}px){${narrow('.oz-two .aar')}
}
@container main (max-width:${PHONE + LIST}px){${phone('.oz-two .aar')}
}
@container main (max-width:${PHONE}px){${phone('.aar')}
.rq-pair,.rq-pair.one{grid-template-columns:minmax(0,1fr)}
.rq-pair.rq-tall{grid-template-columns:240px}
}
`;
