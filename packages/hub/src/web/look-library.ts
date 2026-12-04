/** The Library (library-page.ts), the search page (search-page.ts), and a document inside the frame (doc-page.ts). Every color is a token. */
import { BUNDLE_CSS } from './bundle-page.ts';

export const LIBRARY_CSS = `${BUNDLE_CSS}
.libpage,.searchpage{display:flex;flex-direction:column;gap:20px;min-width:0}
.lfilters,.sfilters{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.lfilters .vt-seg,.sfilters .vt-seg{flex-wrap:wrap}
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

.lgroup{display:flex;flex-direction:column;gap:12px;min-width:0}
.lg-head{display:flex;align-items:center;gap:10px;padding-bottom:10px;border-bottom:1px solid var(--line);min-width:0}
.lg-head h2{margin:0;font:600 var(--fs-l)/1.3 var(--display);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lg-head h2 a{text-decoration:none;color:var(--ink);display:inline-block;min-height:24px;line-height:24px}
.lg-head h2 a:hover{text-decoration:underline;text-underline-offset:3px}
.lg-path{color:var(--muted);font-size:var(--fs-s);display:inline-flex;align-items:center;gap:4px;min-width:0;overflow:hidden;white-space:nowrap}
.lg-path svg{flex:none;opacity:.7}
.lg-ct{color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.lg-head .btn{flex:none}
.lg-head .sp,.lfilters .sp,.sfilters .sp{flex:1}

.lcards{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px}
.lc{position:relative;display:flex;flex-direction:column;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden;min-width:0;transition:border-color var(--d-1) var(--ease),box-shadow var(--d-1) var(--ease)}
.lc:hover{border-color:var(--line2);box-shadow:var(--shadow1)}
.lc .cover{position:absolute;inset:0;z-index:1;border-radius:inherit}
.lc-thumb{position:relative;aspect-ratio:16/9;background:var(--sunken);border-bottom:1px solid var(--line);display:grid;place-items:center;overflow:hidden}
.lc-thumb img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:12px;display:block}
.lc-mark{color:var(--faint);display:grid;place-items:center}
.lc-thumb .pill{position:absolute;left:10px;bottom:10px}
.lc-body{display:flex;flex-direction:column;gap:3px;padding:11px 14px 13px;min-width:0}
.lc-name{display:flex;align-items:center;gap:8px;font-weight:590;min-width:0}
.lc-name>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lc-name svg{color:var(--muted);flex:none}
.lc-path{font:var(--fs-xs)/1.5 var(--mono);color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lc-foot{display:flex;align-items:center;gap:6px 8px;color:var(--muted);font-size:var(--fs-s);margin-top:3px;min-width:0;flex-wrap:wrap}
.lc-foot .nm{color:var(--ink2)}
.lc-acts{position:absolute;top:8px;right:8px;z-index:2;display:flex;gap:4px}
.lc:hover .star-btn,.lc:focus-within .star-btn,.lc:hover .card-more,.lc:focus-within .card-more,.lr .star-btn,.lr .card-more{opacity:1}
.lc-new{border-style:dashed;background:transparent}
.lc-new:hover{box-shadow:none}
.lc-new button{flex:1;min-height:190px;display:flex;align-items:center;justify-content:center;gap:10px;border:none;background:none;color:var(--muted);cursor:pointer;font:inherit;text-align:left;border-radius:inherit}
.lc-new button:hover{color:var(--ink);background:var(--hover)}
.lc-new button>span{display:flex;flex-direction:column}
.lc-new b{color:var(--ink);font-weight:590}
.lc-new button span span{font-size:var(--fs-s)}

.lrows{list-style:none;margin:0;padding:0}
.lr{display:flex;align-items:center;gap:4px;border-bottom:1px solid var(--line);min-width:0}
.lr-main{flex:1;min-width:0;display:flex;align-items:center;gap:10px;padding:9px 6px;text-decoration:none;color:var(--ink);border-radius:var(--r-s)}
.lr-main:hover{background:var(--hover)}
.lr-ico{color:var(--muted);display:grid;place-items:center;flex:none}
.lr-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:510}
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

@container main (max-width:720px){
  .lg-head .btn,.lg-path{display:none}
  .lfilters>.sp,.sfilters>.sp{display:none}
}
@media (max-width:640px){
  .lcards{grid-template-columns:minmax(0,1fr)}
  .lc-new button{min-height:88px}
  .lstar-row{grid-template-columns:minmax(0,1fr)}
  .sr{grid-template-columns:24px minmax(0,1fr)}
  .lr-main{min-height:44px}
  .lc-acts .star-btn,.lc-acts .card-more>summary,.lr .star-btn,.lr .card-more>summary{width:44px;height:44px}
  .sbox input{font-size:var(--fs-m)}
}
`;
