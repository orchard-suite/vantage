/**
 * How a written link looks (VANW-7790): the icon of where it goes, its
 * words in the link's color, and a small arrow when it leaves the hub; and
 * the card a rest on a link that leaves opens. And the list of what names a
 * thing (`nm`), at the foot of its page.
 */
export const LINKS_CSS = `
a.lm.lm{color:var(--accent-ink);text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--accent-ink) 33%,transparent);text-underline-offset:3px}
a.lm.lm:hover{text-decoration-color:currentColor}
.wrap a.lm.lm{display:inline}
.lm{overflow-wrap:break-word}
.lm-w{overflow-wrap:anywhere}
.lm-n{white-space:nowrap}
.lm-i.lm-i{display:inline-block;width:15px;height:15px;margin:0 4px 0 1px;vertical-align:-2.5px;object-fit:contain}
svg.lm-i,.lm-o{fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}
.lm-own,.lm-o{color:var(--muted)}
.lm-i .lm-fill{fill:currentColor;stroke:none}
.lm-o{display:inline-block;width:9px;height:9px;margin-left:3px;vertical-align:1px}
.hcard.hc-away{flex-direction:row;align-items:center;gap:6px;padding:6px 10px;font-size:var(--fs-s)}
.hc-away .lm-i.lm-i{margin:0;flex:none}
.hc-away b{min-width:0;overflow-wrap:anywhere}
.hc-away span{flex:none;color:var(--muted)}
ul.nm{list-style:none;margin:0;padding:0}
.nm li{display:flex;gap:10px;padding:4px 0}
.nm svg{flex:none;margin-top:6px;color:var(--muted)}
.nm li>div{display:flex;flex-wrap:wrap;gap:2px 10px;align-items:baseline;min-width:0}
.nm a{padding:3px 0;color:var(--ink);font-weight:var(--w-medium);text-decoration:none;overflow-wrap:anywhere}
.nm a:hover{text-decoration:underline;text-underline-offset:2px}
.nm span,.nm-more{color:var(--ink2);font-size:var(--fs-s)}
`;
