/**
 * My work's look (VAN-5044 point 4, VAN-5045): a serif heading with the
 * lens beside it, the year's goals in one line that opens, then the work
 * in columns under serif titles with a rule between each. On a narrow
 * screen the columns stack, and each folds to its title but the first.
 */
export const MINE_CSS = `
.mw-page{display:flex;flex-direction:column;gap:22px;width:100%;max-width:1680px;margin:0 auto;padding:8px 0 48px}
.mw-head{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:14px 24px}
.mw-head h1{margin:0;font:400 clamp(34px,4.4cqi,52px)/1.06 var(--display);letter-spacing:-.015em;color:var(--ink)}
.mw-head p{margin:8px 0 0;font-size:var(--fs-m);color:var(--muted)}
.mw-goals{border-block:1px solid var(--line)}
.mw-goals>summary{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;min-height:44px;padding:8px 0;cursor:pointer;list-style:none}
.mw-goals>summary::-webkit-details-marker{display:none}
.mw-goals>summary>svg{color:var(--muted)}
.mw-goals[open]>summary>svg{transform:rotate(180deg)}
.mw-goals>.td-goals{padding:4px 0 14px;max-width:900px}
.mw-orders{border-bottom:1px solid var(--line)}
.mw-orders>summary{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;min-height:44px;padding:8px 0;cursor:pointer;list-style:none}
.mw-orders>summary::-webkit-details-marker{display:none}
.mw-orders>.ord-list{padding-bottom:10px;max-width:900px}
.mw-gy{font:400 var(--fs-2xl)/1.1 var(--display);color:var(--ink)}
.mw-gb{font:var(--w-medium) var(--fs-s)/1.3 var(--font);color:var(--ok-ink)}
.mw-gb.behind{color:var(--warn-ink)}
.mw-gm{display:flex;flex:1 1 160px;gap:4px;max-width:440px}
.mw-gm i{flex:1;height:5px;border-radius:var(--r-pill);background:var(--ok-ink)}
.mw-gm i.behind{background:var(--warn-ink)}
.mw-gd{margin-left:auto;font-size:var(--fs-s);color:var(--muted)}
.mw-cols{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);border-top:1px solid var(--line)}
.mw-cols[data-lens=when]{grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) minmax(0,1fr) minmax(0,.8fr);grid-auto-flow:row}
.mw-col{min-width:0;padding:18px 22px 0;border-left:1px solid var(--line)}
.mw-col:first-child{padding-left:0;border-left:0}
.mw-col:last-child{padding-right:0}
.mw-ch{margin:0 0 10px}
.mw-fold{all:unset;box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;width:100%;cursor:default}
.mw-fold>svg{display:none}
.mw-cn{font:400 var(--fs-3xl)/1.1 var(--display);color:var(--ink)}
.mw-col[data-col=now] .mw-cn{color:var(--accent-ink)}
.mw-cc{font:400 var(--fs-s)/1 var(--mono);color:var(--faint)}
.mw-cs{margin-left:auto;font-size:var(--fs-s);color:var(--muted)}
.mw-grp{margin:0 0 18px}
.mw-grp h3,.mw-ph{display:flex;gap:8px;margin:0 0 4px;font:var(--w-medium) var(--fs-xs)/1.4 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--muted)}
.mw-grp h3 span{font-family:var(--mono);color:var(--faint)}
.mw-grp ul{list-style:none;margin:0;padding:0}
.mw-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:baseline;gap:3px 10px;padding:8px 0}
.mw-dot{width:7px;height:7px;transform:translateY(-2px) rotate(45deg);border-radius:var(--r-2xs);background:var(--faint)}
.mw-row[data-tone=ask] .mw-dot{background:var(--warn-ink)}
.mw-row[data-tone=agent] .mw-dot{background:var(--ok-ink)}
.mw-row[data-tone=stopped] .mw-dot{background:var(--bad-ink)}
.mw-row[data-tone=review] .mw-dot{background:var(--accent-ink)}
.mw-t{grid-column:2;font-size:var(--fs-m);line-height:1.35;color:var(--ink);text-decoration:none;overflow-wrap:anywhere}
.mw-t:hover{text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--line2)}
.mw-size{grid-column:3;grid-row:1;padding:1px 5px;border-radius:var(--r-s);box-shadow:inset 0 0 0 1px var(--line2);font:400 var(--fs-xs)/1.3 var(--mono);color:var(--muted)}
.mw-meta{grid-column:2/-1;display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;font-size:var(--fs-s);color:var(--muted)}
.mw-st{color:var(--ink2)}
.mw-rest,.mw-none{margin:2px 0 0;font-size:var(--fs-s);color:var(--faint)}
.mw-cluster{display:flex;flex-direction:column;align-items:flex-start;gap:6px;margin:0 0 18px;padding:4px 0 4px 16px;border-left:2px solid var(--warn-ink)}
.mw-cluster p{margin:0}
.mw-cl{font-size:var(--fs-l);color:var(--ink)}
.mw-cl b{margin-right:6px;font:400 var(--fs-3xl)/1 var(--display);color:var(--warn-ink)}
.mw-ck{font:400 var(--fs-xs)/1.5 var(--mono);color:var(--muted);overflow-wrap:anywhere}
.mw-pile{display:flex;flex-direction:column;align-items:flex-start;gap:10px}
.mw-pile p{margin:0}
.mw-big{font:400 clamp(44px,4cqi,64px)/1 var(--display);color:var(--ink)}
.mw-pl{font-size:var(--fs-m);line-height:1.5;color:var(--muted)}
.mw-ph{margin-top:6px}
.mw-lacks{display:flex;flex-direction:column;gap:6px;width:100%;margin:0}
.mw-lacks div{display:grid;grid-template-columns:minmax(0,1fr) 64px 2.6em;align-items:center;gap:10px;font-size:var(--fs-s)}
.mw-lacks div.lack:first-of-type,.mw-lacks div:not(.lack)+div.lack{margin-top:8px}
.mw-lacks dt{color:var(--ink2);overflow-wrap:anywhere}
.mw-lacks dd{display:contents;font-family:var(--mono);color:var(--muted)}
.mw-lb{position:relative;height:5px;border-radius:var(--r-pill);background:var(--sunken);overflow:hidden}
.mw-lb i{position:absolute;inset:0 auto 0 0;background:var(--faint)}
.mw-lacks .lack .mw-lb i{background:var(--warn-ink)}
.mw-lacks dd{text-align:right}
@container main (max-width:1099px){
.mw-cols,.mw-cols[data-lens=when]{grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-flow:row}
.mw-col:nth-child(odd){padding-left:0;border-left:0}
.mw-col:nth-child(even){padding-right:0}
.mw-col:nth-child(n+3){border-top:1px solid var(--line)}
}
@container main (max-width:699px){
.mw-cols,.mw-cols[data-lens=when]{grid-template-columns:minmax(0,1fr)}
.mw-col,.mw-col:nth-child(n){padding:0;border-left:0;border-top:1px solid var(--line)}
.mw-col:first-child{border-top:0}
.mw-ch{margin:0}
.mw-fold{min-height:52px;padding:10px 0;cursor:pointer}
.mw-fold>svg{display:block;align-self:center;color:var(--muted)}
.mw-fold[aria-expanded=true]>svg{transform:rotate(180deg)}
.mw-cs{margin-left:0;flex:1}
.mw-col[data-folded=true] .mw-body{display:none}
.mw-body{padding-bottom:16px}
.mw-t,.mw-gd{min-height:24px}
.mw-pile .btn,.mw-cluster .btn,.mw-head .seg button{min-height:44px}
}
`;
