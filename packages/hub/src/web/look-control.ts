/**
 * The look of what each agent starts with (VAN-5048): the Instructions
 * columns, a person's own page, and a source's sheet. Everything the whole
 * Control room shares is in look-hub.ts; `ad` marks the two pages these are.
 */
export const CONTROL_CSS = `
.op.ad{container-name:slot}
/* the line over the grid holds four answers, so the box that finds has less of it */
@media (min-width:761px) and (max-width:1699px){.op.four .scope .find-ic{flex:0 1 196px;min-width:150px}.op.four .scope{gap:8px 6px}.op.four .scope .bt{padding:0 9px}}
.ad .seg>a.sg{display:inline-flex;align-items:center;justify-content:center;padding:0 12px;border-radius:var(--r-s);color:var(--ink2);font:510 13px/1 var(--font);text-decoration:none;white-space:nowrap}
.ad .seg>a.sg[aria-current]{background:var(--panel);color:var(--ink);box-shadow:var(--shadow)}
/* the grid */
.ad .wg .oui-scroll{max-height:max(420px,min(590px,calc(100dvh - 276px)));border-radius:var(--r-m) var(--r-m) 0 0}
.ad .wg .hd-b small{display:block;font:400 11px/1.2 var(--font);color:var(--muted)}
.ad .wg a.hd-b{text-decoration:none}
.ad .wg .oui-end .hd-b{padding-left:2px}
.ad .wg .oui-tf{font-variant-numeric:tabular-nums}
.ad .wr{display:inline-flex;gap:6px;align-items:baseline;font-size:12.5px}
.ad .wr b{font-weight:590;padding:0 7px;border-radius:var(--r-s);line-height:20px;background:var(--warn-bg);color:var(--warn-ink);white-space:nowrap}
.ad .wr b.b{background:var(--bad-bg);color:var(--bad-ink)}
.ad .wr small{font-size:12px;color:var(--muted)}
.ad .rd{display:flex;align-items:center;gap:6px;width:100%;justify-content:flex-end}
.ad .rd .mtr{flex:1}
.ad .near{color:var(--warn-ink);font-weight:640}
.ad .wg .m.old{color:var(--warn-ink);font-weight:590;background:var(--warn-bg);border-radius:var(--r-s);padding:0 5px}
/* how full it is, and whose words fill it */
.mtr{display:flex;height:6px;border-radius:var(--r-pill);overflow:hidden;background:var(--line);min-width:40px}
.mtr i{display:block;flex:none}
.sw{width:10px;height:10px;border-radius:50%;flex:none;align-self:start;margin-top:5px}
:is(.mtr i,.sw).org{background:var(--from-org)}
:is(.mtr i,.sw).sty{background:var(--from-sty)}
:is(.mtr i,.sw).dom{background:var(--from-dom)}
:is(.mtr i,.sw).dom2{background:var(--from-dom2)}
:is(.mtr i,.sw).spc{background:var(--from-spc)}
:is(.mtr i,.sw).you{background:var(--from-you)}
.sw.none{box-shadow:inset 0 0 0 1.5px var(--line2)}
.ad .warn{color:var(--warn-ink)}
.ad .bad{color:var(--bad-ink);font-weight:590}
.noneyet{color:var(--warn-ink);font-weight:510}
.ad>div>.bpans{grid-template-columns:minmax(0,1fr)}
/* one row, wherever a source shows */
.ad .sr{display:grid;grid-template-columns:10px minmax(150px,1.15fr) 76px minmax(0,1.7fr) 64px;gap:4px 14px;align-items:start;padding:11px 0;border-top:1px solid var(--line);color:inherit;text-decoration:none;font-size:13px}
.ad a.sr:hover{background:var(--hover)}
.ad .sr.hdx{padding:4px 0 8px;border-top:0;font:510 12px/1.2 var(--font);color:var(--muted)}
.ad .sr .a b{display:block;font-weight:590;font-size:14px;overflow-wrap:anywhere}
.ad .sr small{display:block;color:var(--muted);font-size:12px;line-height:1.4}
.ad .sr :is(.w,.c),.ad .sr.hdx :is(.w,.c){text-align:right;font-variant-numeric:tabular-nums}
.ad .sr .w{white-space:nowrap}
.ad .sr small.warn{color:var(--warn-ink)}
.ad .sr .t{display:flex;flex-wrap:wrap;gap:5px 6px;align-items:center}
.ad .sr .t .mut{color:var(--faint)}
.ad .sr .sk{margin-left:4px}
.ad .sr em{display:none}
.ad .srl{border-bottom:1px solid var(--line)}
.ad .srl .sr{grid-template-columns:10px minmax(150px,1fr) 58px minmax(0,1.75fr) 12px}
.ad .sr .g{color:var(--faint);padding-top:3px}
.ad .sr.off,.ad .sr.off :is(b,.w){font-weight:510;color:var(--muted)}
.ad .sr.off .sw{opacity:.35}
/* a tool, as it stands for one person */
.tl{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border:1px solid var(--line2);border-radius:var(--r-pill);font:510 12.5px/1 var(--font);color:var(--ink);white-space:nowrap}
.tl small,.ad .sr .tl small{display:inline;font-size:12px;color:var(--muted);font-weight:400;line-height:1}
.tl.o .tlogo{opacity:.55}
.tl.f{background:var(--bad-bg);border-color:transparent;color:var(--bad-ink)}
.tl.f small,.ad .sr .tl.f small{color:inherit}
.tl.g{border:1.5px dashed var(--warn-fill);color:var(--warn-ink)}
.tl.g i{font-style:normal;font-weight:640}
.ad .lk{display:inline-flex;gap:6px;align-items:center}
.ad p.tkey{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:9px;font-size:12px;color:var(--muted)}
.ad .tkey span{display:inline-flex;gap:5px;align-items:center}
.ad .tkey small{font-size:12px}
/* a person */
.ad>.one{display:grid;grid-template-columns:156px minmax(0,1fr);gap:0 28px;align-items:start}
.ad .det{container:det/inline-size;min-width:0}
.ad .one .hd{flex-wrap:nowrap}
.ad .one .say{flex:1 1 0}
.ad .ppl{position:sticky;top:0;display:flex;flex-direction:column;max-height:calc(100dvh - 96px);border-right:1px solid var(--line);padding-right:12px}
.ad .ppl .lst{display:flex;flex-direction:column;gap:1px;overflow-y:auto;min-height:0;scrollbar-width:thin}
.ad .ppl a{flex:none;display:flex;justify-content:space-between;align-items:center;gap:6px;min-height:28px;padding:0 8px;border-radius:var(--r-s);text-decoration:none;color:var(--ink2);font-size:13px}
.ad .ppl a span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ad .ppl a:hover{background:var(--hover)}
.ad .ppl a[aria-current]{background:var(--press);color:var(--ink);font-weight:590}
.ad .ppl a.all{justify-content:flex-start;color:var(--accent-ink);font-weight:510}
.ad .ppl .field{flex:none;height:30px;margin:4px 0 6px;width:100%;border:1px solid var(--line2);background:var(--panel)}
.ad .ppl i{font:590 11.5px/18px var(--font);min-width:18px;text-align:center;border-radius:var(--r-pill);background:var(--warn-bg);color:var(--warn-ink)}
.ad .ppl i.b{background:var(--bad-bg);color:var(--bad-ink)}
.ad .back{display:none}
.ad p.fct{color:var(--muted);margin-top:6px}
.ad .acts2{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 14px}
.ad .flag{display:flex;gap:6px 14px;justify-content:space-between;align-items:baseline;margin-top:6px;padding:8px 12px;border-radius:var(--r-m);background:var(--warn-bg);color:var(--warn-ink)}
.ad .flag.b{background:var(--bad-bg);color:var(--bad-ink)}
.ad .flag .lnk{white-space:nowrap;color:inherit;text-decoration:underline;text-underline-offset:2px}
.ad .st1{margin-top:28px;border-top:1px solid var(--line2);padding-top:14px}
.ad .st1 .ph{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between}
.ad .pk{display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center;margin:12px 0}
.ad .pk .lb{color:var(--muted);font-size:13px}
.ad .pk .bt{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 11px;border:1px solid var(--line2);border-radius:var(--r-m);font:510 13px/1 var(--font);color:var(--ink2);white-space:nowrap}
.ad .pk .bt:hover{background:var(--hover)}
.ad .pk .bt b{color:var(--ink);font-weight:590}
.ad .tot{display:grid;grid-template-columns:1fr auto;gap:6px 12px;margin:2px 0 12px;font-size:13px;color:var(--ink2);font-weight:400}
.ad .tot b{font:400 22px/1 var(--display);color:var(--ink)}
.ad .tot .mtr{grid-column:1/-1;height:10px}
.ad .tot .lf{align-self:end;color:var(--warn-ink);font-weight:590}
.ad .two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:34px 36px;margin-top:34px}
.ad .two>section{border-top:1px solid var(--line2);padding-top:12px;min-width:0}
.ad .two h2{margin-bottom:6px}
.ad .two .nx{margin-top:24px}
.ad .kv{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1.1fr) 106px;gap:2px 12px;padding:8px 0;border-top:1px solid var(--line);font-size:13px;align-items:baseline}
.ad h2+.kv{border-top:0}
.ad .kv .k{font-weight:510;overflow-wrap:anywhere}
.ad .kv .v{overflow-wrap:anywhere}
.ad .kv .v small{display:block;font-size:12px;color:var(--muted);line-height:1.4}
.ad .kv .e{text-align:right}
.ad .kv .lnk{white-space:nowrap}
.ad p.em{padding:8px 0}
.ad .nums{display:flex;flex-wrap:wrap;gap:12px 30px;margin:12px 0 10px}
.ad .nums b{display:block;font:400 28px/1 var(--display)}
.ad .nums small{font-size:12px;color:var(--muted)}
.ad .tt .tr{display:grid;grid-template-columns:minmax(142px,1fr) minmax(0,1fr) 182px minmax(0,168px) 100px 104px;gap:4px 16px;align-items:center;padding:7px 0;border-top:1px solid var(--line);font-size:13px}
.ad .tt .hdx{border-top:0;font:510 12px/1.2 var(--font);color:var(--muted)}
.ad .tt .e{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.ad .tt small{display:block;font-size:12px;color:var(--muted)}
.ad .tt .tl small{display:inline}
.ad .tt .tr .tl{max-width:100%;overflow:hidden}
.ad .tt .no{grid-template-columns:auto 1fr auto}
.ad .tt .w2{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
/* the words themselves */
.ad .wds article{border-top:1px solid var(--line);padding:12px 0}
.ad .wds header{display:flex;gap:10px;align-items:center;margin-bottom:6px}
.ad .wds header .sw{margin:0;align-self:center}
.ad .wds header b{flex:1;font-weight:590}
.ad .wds header .w{color:var(--muted);font-size:12.5px}
.wd{font-size:14px;line-height:1.55;color:var(--ink2)}
.ad .wds article>.wd{padding-left:20px;max-width:64ch}
.wd b{display:block;color:var(--ink);font-weight:590}
.wd p,.op .wd p,.osheet .wd p{margin:0 0 6px}
.ad .wds article>.lkd{display:flex;gap:16px;align-items:center;justify-content:space-between;max-width:none}
.ad .lkd p{color:var(--muted)}
.ad .lkd p svg{vertical-align:-2px}
/* a source's sheet */
.osheet .r .m{color:var(--ok-fill)}
.osheet .flag .lnk{color:inherit;text-decoration:underline}
.osheet h3 small .lnk{font-size:12px;padding:0}
.osheet .tx+.tx{margin-top:12px}
.osheet .tx>b{display:block;font-weight:590}
.osheet .tx>b small{font-weight:400;font-size:12px}
@container slot (min-width:1000px){.ad .srl .sr{grid-template-columns:10px minmax(180px,1fr) 70px minmax(0,2fr) 12px}}
@container slot (max-width:840px){.ad .two{grid-template-columns:minmax(0,1fr)}}
@container slot (max-width:670px){.ad>.one{display:block}.ad .ppl{display:none}.ad .back{display:inline-flex;gap:4px;align-items:center;color:var(--accent-ink);text-decoration:none;font-weight:510;min-height:32px}}
@container det (max-width:780px){.ad .tt .tr:not(.no){grid-template-columns:minmax(0,1fr) 182px minmax(0,150px) 104px}.ad .tt .tr:not(.no)>:is(:nth-child(2),:nth-child(5)){display:none}}
@container det (max-width:560px){.ad .tt .hdx{display:none}.ad .tt .tr:not(.no):not(.hdx){grid-template-columns:182px minmax(0,1fr) auto}.ad .tt .tr:not(.no)>:first-child{grid-column:1/3;grid-row:1}.ad .tt .tr:not(.no)>:nth-child(6){grid-column:3;grid-row:1}.ad .tt .tr:not(.no)>:nth-child(4){grid-column:2/-1;grid-row:3}.ad .tt .tr:not(.no)>:nth-child(3){grid-row:3}.ad .tt .tr:not(.no)>:nth-child(3):empty+*{grid-column:1/-1}}
@media (min-width:1700px){.ad>.one{grid-template-columns:196px minmax(0,1fr)}.ad .ppl{padding-right:16px}}
@media (max-width:760px){
.ad .scope{flex-wrap:wrap;overflow:visible}
.op.ad .scope .find-ic{flex:1 1 100%;width:auto;justify-content:flex-start;position:relative;border:0;background:none}
.op.ad .scope .find-ic:focus-within{width:auto;padding:0}
.op.ad .scope .find-ic>svg{display:block;position:absolute;left:12px;color:var(--muted)}
.op.ad .scope .find-ic .fi{position:static;opacity:1;height:44px;width:100%;padding-left:38px;border:1px solid var(--line2);background:var(--panel)}
.ad .scope :is(.seg,.lists){overflow-x:auto;max-width:100%;scrollbar-width:none}
.ad .scope .bt{display:none}
.ad .scope .lists{display:flex;gap:6px;flex-wrap:nowrap;margin:0}
.ad .scope .lists .chip{flex:none}
.ad .ph-l{border-top:1px solid var(--line2);margin-top:6px}
.ad .pl{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px 12px;padding:11px 0;border-bottom:1px solid var(--line);text-decoration:none;color:inherit;width:100%;font-size:14px}
.ad .pl>b{font-weight:590}
.ad .pl>.num{text-align:right}
.ad .pl small{color:var(--muted);font-size:12.5px}
.ad .pl>.mtr{width:96px;align-self:center;justify-self:end}
.ad .pl .wr{grid-column:1/-1;flex-wrap:wrap}
.ad .pl.pl-all{display:block;text-align:center;color:var(--accent-ink);font-weight:510;border:0;min-height:44px}
.ad .sr,.ad .srl .sr{grid-template-columns:10px minmax(0,1fr) auto;gap:4px 10px}
.ad .sr.hdx{display:none}
.ad .sr .t{grid-column:2/-1;margin-top:4px}
.ad .sr :is(.t:empty,.t:has(>.mut)),.ad .sr>.g{display:none}
.ad .sr em{display:inline;font-style:normal}
.ad .srcs .sr .c{grid-column:2/-1;grid-row:3;text-align:left;color:var(--muted)}
.ad .srcs .sr .c small{display:inline;margin-left:8px}
.ad .tl{height:28px}
.ad .flag{flex-direction:column;gap:0}
.ad .seg>a.sg,.ad :is(.acts2,.rt) .btn,.ad .pk .bt,.ad .back,.ad .lnk{min-height:44px;display:inline-flex;align-items:center}
.ad .rt .btn{min-width:44px;justify-content:center}
.ad .st1 .ph .seg{width:100%}
.ad .st1 .ph .seg>a{flex:1}
.ad .pk .seg>a.sg{padding:0 10px}
.ad .two{grid-template-columns:minmax(0,1fr);gap:28px}
.ad .kv{align-items:center}
.ad .kv .e{justify-self:end}
.ad .tt .no{grid-template-columns:minmax(0,1fr) auto}
.ad .tt .tr:not(.no)>:nth-child(2){grid-column:1/-1;grid-row:2;color:var(--muted);font-size:12.5px}
.ad .tt .tr:not(.no)>:nth-child(2){display:block}
.ad .tt .no>.w2{grid-column:1/-1;grid-row:2}
.ad .tt .lnk{min-height:36px}
.ad .wds article>.lkd{flex-direction:column;align-items:flex-start}
}
`;
