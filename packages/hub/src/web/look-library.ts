/** The Library (library-page.ts), the search page (search-page.ts), and a document inside the frame (doc-page.ts). Every color is a token. */
import { BUNDLE_CSS } from './bundle-page.ts';

export const LIBRARY_CSS = `${BUNDLE_CSS}
.libpage,.searchpage{display:flex;flex-direction:column;gap:20px;min-width:0}
.sfilters{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.sfilters .vt-seg{flex-wrap:wrap}
.libgrid{display:grid;grid-template-columns:190px minmax(0,1fr);gap:20px 36px;align-items:start;min-width:0}
.lib-main{display:flex;flex-direction:column;gap:26px;min-width:0}
.lfacets{display:flex;flex-direction:column;gap:20px;position:sticky;top:64px}
.lfacet{display:flex;flex-direction:column;min-width:0}
.lfacet .caps{margin-bottom:4px}
.lfacet a{display:flex;justify-content:space-between;align-items:baseline;gap:10px;min-height:30px;padding:5px 0;color:var(--ink2);font-size:var(--fs-m);text-decoration:none}
.lfacet a span{font:var(--fs-xs)/1 var(--mono);color:var(--faint)}
.lfacet a:hover{color:var(--ink)}
.lfacet a[aria-current]{color:var(--ink);font-weight:var(--w-medium)}
.lgrp{display:flex;flex-direction:column;min-width:0}
.lgrp-h{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;margin:0;padding-bottom:8px;border-bottom:1px solid var(--line);font:400 var(--fs-2xl)/1.2 var(--display);color:var(--ink)}
.lgrp-h>span{font:400 var(--fs-s)/1.4 var(--font);color:var(--muted)}
.lown>summary{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;min-height:52px;padding:8px 0;border-bottom:1px solid var(--line);cursor:pointer;list-style:none;color:var(--ink2);font-size:var(--fs-m)}
.lown>summary::-webkit-details-marker{display:none}
.lown>summary b{font:400 var(--fs-2xl)/1 var(--display);color:var(--ink)}
.lown>summary .btn{margin-left:auto}
.dp-row{display:flex;flex-direction:column;gap:6px;padding:4px 0}
.dp-row+.dp-row{margin-top:8px}

.lstar{display:flex;flex-direction:column;gap:10px}
.lstar-h{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:var(--fs-s);min-width:0}
.lstar-h>svg{color:var(--star);fill:currentColor;flex:none}
.lstar-h h2{margin:0;font:590 var(--fs-s)/1.3 var(--font);color:var(--ink)}
.lstar-h .ct{font-variant-numeric:tabular-nums}
.lstar-row{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px}
.lstar-row>.st{display:flex;gap:10px;align-items:flex-start;padding:11px 12px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);text-decoration:none;color:var(--ink);min-width:0;transition:border-color var(--d-1) var(--ease)}
.lstar-row>.st:hover{border-color:var(--line2)}
.lstar-row>.st>svg{color:var(--muted);flex:none;margin-top:2px}
.lstar-row>.st>span:last-child{display:flex;flex-direction:column;min-width:0}
.lstar-row>.st b{font-weight:590;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lstar-row>.st span span{color:var(--muted);font-size:var(--fs-s);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}



.lrows{list-style:none;margin:0;padding:0}
.lr{display:flex;align-items:center;gap:4px;border-bottom:1px solid var(--line);min-width:0}
.lr-main{flex:1;min-width:0;display:flex;align-items:center;gap:10px;padding:9px 6px;text-decoration:none;color:var(--ink);border-radius:var(--r-s)}
.lr-main:hover{background:var(--hover)}
.lr-ico{color:var(--muted);display:grid;place-items:center;flex:none;width:30px;height:30px;border-radius:var(--r-s);background:var(--sunken);border:1px solid var(--line)}
.lr-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:510}
.lr-b{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.lr-m{display:flex;flex-wrap:wrap;gap:2px 10px;color:var(--muted);font-size:var(--fs-s)}
.lr-m .key{font:var(--fs-xs)/1.5 var(--mono)}
.lr-ico.lr-rec{color:var(--accent-ink)}
.lr-path{font:var(--fs-xs) var(--mono);color:var(--muted);white-space:nowrap;max-width:30%;overflow:hidden;text-overflow:ellipsis}
.lr-held,.lr-when{color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.lr .star-btn{border-color:transparent;background:none}

.lempty,.sempty{display:flex;flex-direction:column;align-items:flex-start;gap:8px;padding:28px;border:1px dashed var(--line2);border-radius:var(--r-l);color:var(--muted)}
.lempty b,.sempty b{color:var(--ink);font-weight:590}
.lempty p,.sempty p{margin:0}
p.sempty{display:block}

.sbox{display:flex;align-items:center;gap:10px;min-height:52px;padding:0 16px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--raise);color:var(--muted);box-shadow:var(--shadow1)}
.sbox:focus-within{border-color:var(--accent);box-shadow:var(--halo)}
.sbox svg{flex:none}
.sbox input{flex:1;min-width:0;height:48px;border:none;background:none;font:500 var(--fs-l)/1.3 var(--font);color:var(--ink);outline:none}
.sbox input::-webkit-search-cancel-button{display:none}
.sbox-n{font-size:var(--fs-s);white-space:nowrap;font-variant-numeric:tabular-nums}
.shint{margin:0;color:var(--muted);font-size:var(--fs-s)}
.srs{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
.sr{display:grid;grid-template-columns:24px minmax(0,1fr) auto;gap:2px 12px;padding:14px 4px;border-bottom:1px solid var(--line);align-items:start}
.sr-mk{display:grid;place-items:center;min-height:22px;color:var(--muted)}
.sr-b{min-width:0;display:flex;flex-direction:column;gap:3px}
.sr-t{font-weight:590;min-width:0;overflow-wrap:anywhere;line-height:1.4}
.sr-t>a:not(.key){color:var(--ink);text-decoration:none;display:inline-block;min-height:24px;line-height:24px}
.sr-t>a:not(.key):hover{text-decoration:underline;text-underline-offset:3px}
.sr-snip{margin:0;color:var(--ink2);font-size:var(--fs-s);overflow-wrap:anywhere}
.sr-snip mark{background:var(--accent-soft);color:var(--accent-ink);border-radius:var(--r-2xs);padding:0 2px}
.sr-where{display:inline-flex;align-items:center;gap:6px;color:var(--muted);font-size:var(--fs-s)}
.sr-kind{color:var(--muted);font-size:var(--fs-s);white-space:nowrap;line-height:22px}

.nv .t .sub{color:var(--muted);font-size:var(--fs-s)}

.main:has(>.wrap>.vt-doc){height:100vh;height:100dvh}
.wrap:has(>.vt-doc){max-width:none;padding:0;gap:0;flex:1 1 0;min-height:0}
.vt-doc{flex:1 1 0;min-height:0;position:relative;background:var(--bg)}
.topbar .ib[data-star][aria-pressed=true]{color:var(--star)}
.topbar .ib[data-star][aria-pressed=true] svg{fill:currentColor}

@container main (max-width:860px){
  .libgrid{grid-template-columns:minmax(0,1fr)}
  .lfacets{position:static;gap:8px;min-width:0}
  .lfacet{flex-direction:row;gap:8px;overflow-x:auto;scrollbar-width:none;margin:0 -4px;padding:0 4px}
  .lfacet .caps{display:none}
  .lfacet a{flex:none}
  .lr-name{white-space:normal}
  .lfacet a{min-height:44px;padding:0 12px;align-items:center;border:1px solid var(--line2);border-radius:var(--r-pill)}
  .lfacet a[aria-current]{background:var(--sunken)}
}
@container main (max-width:720px){
  .sfilters>.sp{display:none}
}
@media (max-width:640px){
  .lstar-row{grid-template-columns:minmax(0,1fr)}
  .sr{grid-template-columns:24px minmax(0,1fr)}
  .lr-main{min-height:44px}
  .lr .star-btn,.lr .card-more>summary{width:44px;height:44px}
  .sbox input{font-size:var(--fs-m)}
}
`;
