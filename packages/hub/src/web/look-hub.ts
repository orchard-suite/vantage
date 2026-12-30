/**
 * The Control room's look (VAN-5048): a serif masthead and headline, the
 * map's boxes in three columns over a layer of wires, the band of who runs
 * it under a dashed rule, a drawer that stays in view beside the map, and
 * Needs an admin beside Changed by people. On a phone the columns stack,
 * the wires go, and the drawer opens under its box. The Changes room
 * (`cg-`) shares its sections: filters, then people beside machines.
 */
export const HUB_CSS = `
.hb-page{display:flex;flex-direction:column;width:100%;padding:8px 0 64px}
.hb-head-rooms{display:flex;gap:8px;margin-left:auto}
.hb-say{margin:18px 0 26px;max-width:36ch;font:400 clamp(22px,2.4cqi,30px)/1.25 var(--display);color:var(--ink)}
.hb-say a{text-decoration:none;border-bottom:2px solid currentColor;padding-bottom:1px}
.hb-say a.bad{color:var(--bad-ink)}
.hb-say a.warn{color:var(--warn-ink)}
.hb-say a:hover{border-bottom-style:dashed}
.hb-sprout{display:grid;gap:12px;margin:0 0 22px;padding:14px 16px;border:1px solid color-mix(in srgb,var(--leaf) 34%,var(--line));border-radius:var(--r-card);background:color-mix(in srgb,var(--leaf) 6%,var(--panel));color:var(--ink);text-decoration:none}
.hb-sprout:hover{border-color:var(--leaf)}
.hb-sprout>span:first-child{display:flex;gap:10px;align-items:center;font:var(--w-strong) var(--fs-l)/1.3 var(--font)}
.hb-sprout>span:first-child>.ys-pill{margin-left:auto}
.hb-sprout dl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:0}
.hb-sprout dt{color:var(--muted);font-size:var(--fs-s)}
.hb-sprout dd{margin:0;font-size:19px;font-weight:560;line-height:1.35;font-variant-numeric:tabular-nums}
.hb-page{container:hb/inline-size}
.hb-room{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:28px;align-items:start}
.hb-map{position:relative;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 56px;padding-top:4px}
.hb-wires{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}
.hb-wires path{fill:none;stroke:var(--line2);stroke-linecap:butt}
.hb-wires circle{fill:var(--bg);stroke:var(--muted);stroke-width:1.5}
.hb-col{position:relative;z-index:1;display:grid;gap:12px;align-content:start;min-width:0}
.hb-lbl{display:block;padding:0 0 4px;font:var(--w-medium) var(--fs-xs)/1.4 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--muted)}
.hb-cell{display:grid;gap:10px;min-width:0}
.hb-node{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;width:100%;padding:12px 14px 13px;border:0;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow);color:var(--ink);font-family:var(--font);text-align:left;cursor:pointer}
.hb-node:hover{background:var(--raise)}
.hb-node.bad{box-shadow:inset 3px 0 0 var(--bad-ink),var(--shadow)}
.hb-node.warn{box-shadow:inset 3px 0 0 var(--warn-ink),var(--shadow)}
.hb-node[aria-pressed=true]{box-shadow:inset 0 0 0 2px var(--accent),var(--shadow2)}
.hb-node.bad[aria-pressed=true]{box-shadow:inset 3px 0 0 var(--bad-ink),inset 0 0 0 2px var(--accent),var(--shadow2)}
.hb-node.warn[aria-pressed=true]{box-shadow:inset 3px 0 0 var(--warn-ink),inset 0 0 0 2px var(--accent),var(--shadow2)}
.hb-node b{font:var(--w-strong) var(--fs-m)/1.25 var(--font)}
.hb-node small{min-width:0;font-size:var(--fs-s);line-height:1.4;color:var(--muted);overflow-wrap:anywhere}
.hb-n{grid-row:1/span 2;grid-column:2;align-self:center;font:400 var(--fs-3xl)/1 var(--display);font-variant-numeric:lining-nums tabular-nums;white-space:nowrap}
.hb-st{grid-column:1/-1;display:flex;align-items:center;gap:7px;margin-top:6px;font-size:var(--fs-s);color:var(--ink2)}
.hb-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--ok-ink)}
.hb-dot.warn{background:var(--warn-ink)}
.hb-dot.bad{background:var(--bad-ink)}
.hb-dot.idle{background:var(--faint)}
.hb-band{grid-column:1/-1;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-top:26px;padding-top:16px;border-top:1px dashed var(--line2)}
.hb-band>.hb-lbl{grid-column:1/-1}
.hb-band .hb-cell,.hb-band .hb-node{height:100%}
.hb-band .hb-node{grid-template-rows:auto 1fr auto}
.hb-band .hb-st{align-self:end}
.hb-drawer{position:sticky;top:calc(var(--topbar) + 72px);padding:20px 20px 22px;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow)}
.hb-drawer[data-inline]{position:static;box-shadow:inset 0 0 0 1px var(--line)}
.hb-drawer h2{margin:2px 0 6px;font:400 var(--fs-3xl)/1.05 var(--display);color:var(--ink)}
.hb-drawer>p{margin:0 0 14px;font-size:var(--fs-m);color:var(--ink2)}
.hb-issue{margin:0 0 12px;padding:12px 14px;border-radius:var(--r-m);background:var(--warn-bg);box-shadow:inset 0 0 0 1px var(--warn-line)}
.hb-issue.bad{background:var(--bad-bg);box-shadow:inset 0 0 0 1px var(--bad-line)}
.hb-issue b{display:block;font-size:var(--fs-m)}
.hb-issue small{display:block;margin-top:2px;font-size:var(--fs-s);color:var(--muted)}
.hb-lines{list-style:none;margin:0;padding:0}
.hb-lines li{display:grid;gap:2px;padding:9px 0;border-top:1px solid var(--line);font-size:var(--fs-s);overflow-wrap:anywhere}
.hb-lines li.bad>span{color:var(--bad-ink)}
.hb-lines li.warn>span{color:var(--warn-ink)}
.hb-lines small{font-size:var(--fs-xs);color:var(--muted)}
.hb-rooms{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.hb-below{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:44px;margin-top:40px}
.hb-below-s{min-width:0}
.hb-below h2{margin:0 0 4px;font:400 var(--fs-3xl)/1.1 var(--display);color:var(--ink)}
.hb-sub{margin:0 0 12px;font-size:var(--fs-s);color:var(--muted)}
.hb-needs{list-style:none;margin:0;padding:0;counter-reset:hbn}
.hb-needs li{display:grid;grid-template-columns:26px minmax(0,1fr) auto;gap:2px 12px;align-items:start;padding:13px 0;border-top:1px solid var(--line)}
.hb-needs li::before{counter-increment:hbn;content:counter(hbn);font:400 var(--fs-xl)/1 var(--display);color:var(--faint)}
.hb-needs li.bad::before{color:var(--bad-ink)}
.hb-needs b{font-weight:var(--w-medium);font-size:var(--fs-m)}
.hb-needs small{display:block;font-size:var(--fs-s);color:var(--muted)}
.hb-trail{list-style:none;margin:0;padding:0}
.hb-trail li{display:grid;grid-template-columns:80px minmax(0,1fr) auto;gap:12px;align-items:baseline;padding:11px 0;border-top:1px solid var(--line);font-size:var(--fs-m)}
.hb-trail time{font:400 var(--fs-xs)/1.4 var(--mono);color:var(--faint)}
.hb-trail li.hb-apart{display:block;padding-top:10px;font-size:var(--fs-s);color:var(--muted)}
.cg-filters{display:flex;flex-wrap:wrap;align-items:end;gap:10px 14px;margin:18px 0 26px}
.cg-pick{display:grid;gap:4px;font-size:var(--fs-xs);color:var(--muted)}
.cg-pick .field{min-width:170px}
.cg-cols{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:44px}
.cg-cols h2{margin:0 0 4px;font:400 var(--fs-3xl)/1.1 var(--display);color:var(--ink)}
.cg-day h3{margin:18px 0 2px;font:var(--w-medium) var(--fs-xs)/1.4 var(--font);letter-spacing:var(--caps-track);text-transform:uppercase;color:var(--muted)}
.cg-list{list-style:none;margin:0;padding:0}
.cg-list li{display:grid;grid-template-columns:72px minmax(0,1fr) auto;gap:12px;align-items:baseline;padding:10px 0;border-top:1px solid var(--line);font-size:var(--fs-m);overflow-wrap:anywhere}
.cg-list time{font:400 var(--fs-xs)/1.4 var(--mono);color:var(--faint)}
.cg-list small{font-size:var(--fs-s);color:var(--muted)}
.cg-list li.bad small{color:var(--bad-ink)}
.cg-none{margin:12px 0;font-size:var(--fs-m);color:var(--muted)}
/* The room the page itself has: Admin's nav and the rail take theirs first. */
@container hb (max-width:1060px){.hb-room{grid-template-columns:1fr}.hb-drawer{position:static}}
@media (max-width:900px){.cg-cols{grid-template-columns:1fr}.hb-map{gap:0 28px}.hb-band{grid-template-columns:repeat(2,minmax(0,1fr))}.hb-below{grid-template-columns:1fr}}
@container hb (max-width:480px){.hb-sprout dl{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:720px){
.cg-list li{grid-template-columns:56px minmax(0,1fr);gap:4px 10px}
.cg-list li>.cg-undo{grid-column:2;justify-self:start}
.hb-map{grid-template-columns:1fr;gap:18px}
.hb-band{grid-template-columns:1fr;margin-top:8px}
.hb-head-rooms{margin-left:0}
.hb-n{font-size:var(--fs-2xl)}
.hb-trail li{grid-template-columns:56px minmax(0,1fr);gap:4px 10px}
.hb-trail li>.btn{grid-column:2;justify-self:start}
.hb-needs li{grid-template-columns:22px minmax(0,1fr)}
.hb-needs li>.btn{grid-column:2;justify-self:start;margin-top:8px}
}
`;
