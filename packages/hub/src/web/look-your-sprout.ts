/**
 * The look of Your Sprout (VAN-5096) and of a writing voice (VAN-5097): the
 * cards and the meter of what a conversation reads, short forms, the two
 * answers a person picks between, groups of readers side by side, a
 * suggestion as a change, and a study's counts. A page's sections are the
 * settings' own (look-settings.ts).
 */
export const YOUR_SPROUT_CSS = `
.ys-leaf{color:var(--leaf);display:inline-grid;place-items:center;flex:none}
.ys-leaf>.sface{color:inherit}
.st-nv>.ys-leaf{width:16px}
.ys{display:flex;flex-direction:column;gap:16px;min-width:0}
.ys>.phead{margin-bottom:0;border-bottom:0;padding-bottom:0}
.ys-go,.ys-count{color:var(--muted);font-weight:400;font-size:var(--fs-s)}
.ys-go{display:none;font-size:var(--fs-xl)}
.ys-grid,.ys-g3{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.ys-g3{grid-template-columns:repeat(3,minmax(0,1fr))}
.ys-g3.ys-flat{grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}
.ys-card{display:grid;gap:5px;align-content:start;min-width:0;padding:12px 14px;border:1px solid var(--line);border-radius:var(--r-ml);background:var(--panel);color:var(--ink);font:inherit;text-align:left;text-decoration:none}
a.ys-card:hover,button.ys-card:hover{border-color:var(--line2);background:var(--hover)}
button.ys-card{cursor:pointer}
.ys-card.on{border-color:var(--leaf)}
.ys-card>b{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;font-size:var(--fs-m);font-weight:var(--w-medium)}
.ys-card p{margin:0;color:var(--ink2);font-size:var(--fs-m);line-height:1.5;overflow-wrap:anywhere}
.ys-card p.when{color:var(--muted);font-size:var(--fs-s)}
.ys-card p.blank{color:var(--muted)}
.ys-card p.when strong{color:var(--leaf);font-weight:var(--w-medium)}
.ys-card>.btn{justify-self:start;margin-top:4px}
.ys-reads{gap:8px}
.ys-meter{display:flex;height:10px;border-radius:var(--r-pill);overflow:hidden;background:var(--line)}
.ys-meter i{display:block}
.ys i.organization{background:var(--path-slate)}
.ys i.domains{background:color-mix(in srgb,var(--faint) 55%,var(--panel))}
.ys i.space{background:var(--path-blue)}
.ys i.style{background:var(--path-violet)}
.ys i.you{background:var(--leaf)}
.ys-part{border:1px solid var(--line);border-radius:var(--r-ml);background:var(--panel);min-width:0}
.ys-part>summary{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 14px;cursor:pointer;font-size:var(--fs-m)}
.ys-part>summary b{flex:1;font-weight:var(--w-medium)}
.ys-part>summary small{display:block;margin-top:2px;color:var(--muted);font-weight:400;font-size:var(--fs-s)}
.ys-ask{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.ys-pick{display:grid;gap:4px;min-width:0;color:var(--muted);font-size:var(--fs-s)}
.ys-part>summary i{width:10px;height:10px;border-radius:var(--r-pill);flex:none}
.ys-part>pre,.ys-old{margin:0;padding:12px 14px;border-top:1px solid var(--line);font:400 var(--fs-m)/1.55 var(--font);color:var(--ink2);white-space:pre-wrap;overflow-wrap:anywhere}
.ys-old{grid-column:1/-1;border:0;border-radius:var(--r-m);background:var(--sunken);max-height:420px;overflow:auto}
.ys-pill{display:inline-flex;align-items:center;gap:4px;padding:1px 9px;border:0;border-radius:var(--r-pill);background:var(--accent-soft);color:var(--accent-ink);font:var(--w-medium) var(--fs-xs)/1.7 var(--font);text-decoration:none;white-space:nowrap}
.ys-pill.n{background:var(--sunken);color:var(--muted);box-shadow:inset 0 0 0 1px var(--line)}
.ys-pill.k{background:var(--ok-bg);color:var(--ok-ink)}
.ys-pill.w{background:var(--warn-bg);color:var(--warn-ink)}
.ys-pill.x{background:var(--bad-bg);color:var(--bad-ink)}
button.ys-pill{cursor:pointer;min-height:26px;padding:1px 12px;font-size:var(--fs-s)}
.ys-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 20px;align-items:center;padding:10px 16px;border-top:1px solid var(--line)}
.st-h+.ys-row,.st-sec>.ys-row:first-child,.st-sec>.ys-week:first-child>.ys-row:first-child{border-top:0}
.ys-row b{font-weight:var(--w-medium);font-size:var(--fs-m)}
.ys-row small{display:block;margin-top:2px;color:var(--muted);font-size:var(--fs-s);line-height:1.45;white-space:pre-line;overflow-wrap:anywhere}
.ys-row.tall{grid-template-columns:minmax(0,1fr)}
.ys-row>.ys-pill,.ys-row>.btn{justify-self:end}
.ys-said{color:var(--ink2);font-size:var(--fs-m);line-height:1.5;white-space:pre-line}
.ys-none{color:var(--muted);font-size:var(--fs-m);margin:0}
.ys-in{padding:0 16px 14px}
.ys-chips{display:flex;flex-wrap:wrap;gap:6px;align-items:center;min-width:0}
.ys-chip{display:inline-flex;align-items:center;gap:6px;min-height:26px;padding:3px 10px;border:0;border-radius:var(--r-pill);background:var(--sunken);color:var(--ink);font:400 var(--fs-m)/1.4 var(--font);overflow-wrap:anywhere}
.ys-chip small{display:inline;margin:0;color:var(--muted);font-size:inherit}
.ys-chip button{display:inline-grid;place-items:center;width:24px;height:24px;margin:-3px -8px -3px -3px;padding:0;border:0;border-radius:var(--r-pill);background:none;color:var(--muted);cursor:pointer}
.ys-chip button:hover{background:var(--press);color:var(--ink)}
.ys-chip.add{border:1px dashed var(--line2);background:none;color:var(--muted);cursor:pointer;justify-self:start}
.ys-chip.add:hover{color:var(--ink);background:var(--hover)}
.ys-add{display:flex;flex-wrap:wrap;gap:6px;align-items:center;min-width:0;flex:1 1 auto}
.ys-add>.field{flex:1 1 180px;min-width:0}
.ys-words,.ys-form{display:grid;gap:8px;min-width:0}
.ys-form{padding:12px 16px 14px;border-top:1px solid var(--line)}
.ys .st-h+.ys-form{border-top:0}
.ys-words textarea.field,.ys-form .field,.ys-row textarea.field{width:100%;resize:vertical;line-height:1.5}
.ys-form label{display:grid;gap:4px;min-width:0}
.ys-form label>small{color:var(--muted);font-size:var(--fs-s)}
.ys-pairs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.ys-acts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ys-steps{display:flex;align-items:center;gap:2px;color:var(--muted);font-size:var(--fs-s)}
.ys-steps button{display:grid;place-items:center;width:24px;height:24px;padding:0;border:0;background:none;cursor:pointer}
.ys-steps button::before{content:'';width:20px;height:4px;border-radius:var(--r-pill);background:var(--line2)}
.ys-steps button.d::before{background:var(--leaf)}
.ys-steps>span{margin-left:8px;font-variant-numeric:tabular-nums}
.ys-ab{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.ys-ab button,.ys-picks button{display:grid;gap:6px;align-content:start;padding:12px 14px;border:1px solid var(--line2);border-radius:var(--r-ml);background:var(--panel);color:var(--ink);font:400 var(--fs-m)/1.55 var(--font);text-align:left;white-space:pre-line;cursor:pointer}
.ys-ab button b{font-weight:var(--w-strong)}
.ys-ab button:hover,.ys-picks button:hover{background:var(--hover)}
.ys-ab button[aria-pressed=true]{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.ys-picks{display:grid;gap:8px}
.ys-say{display:grid;gap:6px;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-ml);background:var(--bg);color:var(--ink);font-size:var(--fs-m);line-height:1.55;overflow-wrap:anywhere}
.ys-say>small{color:var(--muted);font-size:var(--fs-s)}
.ys-say>span{display:flex;gap:9px;align-items:flex-start;white-space:pre-line}
.ys-g3 .ys-say{align-content:start}
.ys-g3:not(.ys-flat)>.ys-card{grid-row:span 7;grid-template-rows:subgrid}
.ys-g3:not(.ys-flat){grid-template-rows:repeat(7,auto);row-gap:0}
.ys-g3:not(.ys-flat)>.ys-card{row-gap:6px}
.ys-lines{margin:0;padding:0 0 0 18px;color:var(--ink2);font-size:var(--fs-m);line-height:1.6}
.ys-lv{display:grid;grid-template-columns:64px minmax(0,1fr);gap:8px;align-items:center;color:var(--muted);font-size:var(--fs-s)}
.ys-lv i{position:relative;display:block;height:4px;margin-right:12px;border-radius:var(--r-pill);background:var(--line);box-shadow:12px 0 0 var(--line)}
.ys-lv i::after{content:'';position:absolute;top:-4px;left:var(--v);width:12px;height:12px;border-radius:var(--r-pill);background:var(--accent)}
.ys-range{width:220px;max-width:100%;accent-color:var(--accent)}
.ys-start{display:flex}
.ys-line{margin:0;padding:8px 12px;border-radius:var(--r-m);background:var(--accent-soft);color:var(--ink2);font-size:var(--fs-m);line-height:1.5}
.ys-line.bad{background:var(--bad-bg);color:var(--bad-ink)}
.ys-note{margin:0;padding:0 16px 14px;color:var(--muted);font-size:var(--fs-s);line-height:1.5}
.ys-df{display:grid;gap:8px;padding:12px 16px;border-top:1px solid var(--line)}
.st-h+.ys-df{border-top:0}
.ys-df .l{display:grid;gap:5px;font-size:var(--fs-m);line-height:1.5;color:var(--ink2)}
.ys-df .l>b{color:var(--ink);font-weight:var(--w-medium)}
.ys-df .l>b small{margin-left:8px;color:var(--muted);font-weight:400;font-size:var(--fs-s)}
.ys-df del,.ys-df ins{padding:5px 9px;border-radius:var(--r-m);text-decoration:none;white-space:pre-line;overflow-wrap:anywhere}
.ys-df del{background:var(--bad-bg);color:var(--bad-ink)}
.ys-df ins{background:var(--ok-bg);color:var(--ok-ink)}
.ys-df .ev{margin:0;color:var(--muted);font-size:var(--fs-s);line-height:1.5}
.ys-link{padding:0;border:0;background:none;color:var(--accent-ink);font:inherit;font-size:var(--fs-s);cursor:pointer}
.ys-link:hover{text-decoration:underline;text-underline-offset:2px}
.ys-seen{display:flex;flex-direction:column;gap:2px;margin-top:4px;font-size:var(--fs-s)}
.ys-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.ys-two q,.ys-eg q{quotes:none;padding:8px 10px;border-radius:var(--r-m);background:var(--sunken);font-size:var(--fs-m);line-height:1.5;white-space:pre-line}
.ys-two q small{display:block;color:var(--muted);font-size:var(--fs-s)}
.ys-eg{display:flex;gap:6px;align-items:flex-start}
.ys-eg q{flex:1;min-width:0}
.ys-prose{white-space:pre-line;overflow-wrap:anywhere;color:var(--ink2);font-size:var(--fs-m);line-height:1.55}
.ys-row .ys-prose{margin-top:8px}
.ys-prose:not(.all){display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:6;overflow:hidden}
p.ys-prose.ys-in{margin:0}
.ys-people{display:grid;gap:2px;justify-items:stretch;padding:4px 16px 12px}
.ys-people>div{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:32px;font-size:var(--fs-m)}
.ys-h3{margin:0;padding:6px 16px 0;font:var(--w-medium) var(--fs-m)/1.4 var(--font)}
.ys-bars{padding:6px 16px 12px}
.ys-bar{display:grid;grid-template-columns:150px minmax(0,1fr) 130px;gap:10px;align-items:center;min-height:28px;font-size:var(--fs-m)}
.ys-bar>span:nth-child(2){height:8px}
.ys-bar>span:last-child{text-align:right;color:var(--muted);font-size:var(--fs-s);font-variant-numeric:tabular-nums}
.ys-bar i{display:block;height:100%;border-radius:var(--r-pill);background:var(--leaf)}
.ys-bar i.warn{background:var(--warn-fill)}
.ys-bar i.dim{background:var(--line2)}
.ys-inset{margin:0 16px 14px}
.ys-rule>.st-h{padding-bottom:10px}
.ys-rule>.st-h+:is(.ys-row,.ys-df){border-top:1px solid var(--line)}
.ys-org{margin-top:8px}
.ys-orgh{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:10px}
.ys-orgh h2{margin:0;font:var(--w-strong) var(--fs-xl)/1.3 var(--font)}
.ys-orgh p{margin:2px 0 0;color:var(--muted);font-size:var(--fs-s);line-height:1.5}
@container main (max-width:760px){
.ys-wide,.ys-home>.phead .psub{display:none}
.ys-home>.phead{grid-template-columns:auto minmax(0,1fr) auto}
.ys-home>.phead>.pacts{grid-column:3;grid-row:1}
.ys-cards{display:block}
.ys-cards .ys-card{padding:11px 2px;border:0;border-bottom:1px solid var(--line);border-radius:0;background:none}
.ys-cards .ys-card p{display:none}
.ys-go{display:inline}
.ys-grid,.ys-g3,.ys-g3.ys-flat,.ys-ab,.ys-two,.ys-pairs{grid-template-columns:minmax(0,1fr)}
.ys-g3:not(.ys-flat){grid-template-rows:none;row-gap:10px}
.ys-g3:not(.ys-flat)>.ys-card{grid-row:auto;grid-template-rows:none}
.ys-row{grid-template-columns:minmax(0,1fr) auto;gap:8px 12px}
.ys-bar{grid-template-columns:110px minmax(0,1fr) 110px}
.ys-range{width:150px}
}
`;
