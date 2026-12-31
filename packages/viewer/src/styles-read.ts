/**
 * The reader: a doc view's page over the stage, or beside it when the page
 * names a view to read with. The page's contents list rides at its right,
 * or behind a button where there is no room.
 */
import { PROMPT_CSS } from '@vantage/render/prompt';
import { RESTRICTED_CSS } from '@vantage/render/restricted';
import { COMPACT } from './compact.ts';
import { READ_WIDTH } from '../../render/src/tokens.ts';
export const READ_STYLES = `
.v-read{position:absolute;inset:0;z-index:3;display:none;background:var(--bg);min-width:0}
.v-reading .v-read{display:flex}
.v-reading .v-viewcard,.v-reading .v-minimap,.v-reading .v-story{display:none!important}
.v-reading:not(.v-reading-beside) .v-canvas{visibility:hidden}
.v-reading:not(.v-reading-beside) .v-zoom,.v-reading:not(.v-reading-beside) .v-zoom+.v-sep,.v-reading:not(.v-reading-beside) .v-detail,.v-reading:not(.v-reading-beside) .v-sep-detail{display:none}
.v-reading-beside .v-read{right:auto;width:min(580px,46%);border-right:1px solid var(--line);box-shadow:var(--shadow)}
.v-reading-beside .v-toolbar{left:calc(min(580px,46%) + 16px)}
.v-read-scroll{flex:1;min-width:0;overflow:auto;overscroll-behavior:contain}
.v-read-page{max-width:var(--read-w,${READ_WIDTH.comfortable}px);margin:0 auto;padding:36px 40px 120px}
.v-reading-beside .v-read-page{padding:26px 28px 60vh}
.v-read-group{font:var(--caps);letter-spacing:var(--caps-track);color:var(--muted);margin:0 0 6px}
.v-read-title{font-size:var(--fs-3xl);line-height:1.2;font-weight:650;letter-spacing:var(--tight);margin:0}
.v-read-head>:not(.v-read-lede,.v-read-tocbtn){grid-column:1/-1}
.v-read-lede{grid-column:1;color:var(--ink2);font-size:var(--fs-xl);line-height:1.55;margin:10px 0 0}
.v-read-titles{position:relative;display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px}.v-read-titles>.v-read-title{flex:1 1 10ch;max-width:max-content;min-width:0;overflow-wrap:break-word}.v-read-stamp{flex:0 1 auto;min-width:0}.v-present .v-read-stamp{display:none}
.v-read-head{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;padding-bottom:18px;margin-bottom:22px;border-bottom:1px solid var(--line)}
.v-read-tocbtn{display:none;justify-self:start;margin-top:14px}.v-read-lede+.v-read-tocbtn{grid-column:2;margin:10px 0 0 14px}
.v-prose{font-size:var(--fs-l);line-height:1.68;color:var(--ink);overflow-wrap:anywhere}
.v-prose>:first-child{margin-top:0}
.v-prose h1,.v-prose h2,.v-prose h3,.v-prose h4,.v-prose h5,.v-prose h6{position:relative;letter-spacing:var(--tight);line-height:1.3;margin:1.9em 0 .55em;scroll-margin-top:20px}
.v-prose h1{font-size:var(--fs-2xl);font-weight:650}
.v-prose h2{font-size:var(--fs-2xl);font-weight:590;padding-top:.9em;border-top:1px solid var(--line)}
.v-read-head+.v-prose>h2:first-child{padding-top:0;border-top:0}
.v-prose h3{font-size:var(--fs-xl);font-weight:590}
.v-prose h4,.v-prose h5,.v-prose h6{font-size:var(--fs-l);font-weight:590}
.v-prose p,.v-prose ul,.v-prose ol,.v-prose pre,.v-prose blockquote,.v-prose .v-table,.v-prose .v-figure{margin:0 0 1em}
.v-prose ul,.v-prose ol{padding-left:1.5em}
.v-prose li{margin:.2em 0}
.v-prose li>p{margin:0 0 .4em}
.v-prose a{color:var(--accent-ink);text-decoration:underline;text-decoration-color:var(--line2);text-underline-offset:2.5px}
.v-prose a:hover{text-decoration-color:currentColor}
.v-prose code{font:510 .92em/1.5 var(--mono);background:var(--sunken);border:1px solid var(--line);border-radius:var(--r-xs);padding:.05em .32em}
.v-prose pre{background:var(--sunken);border:1px solid var(--line);border-radius:var(--r-m);padding:12px 14px;overflow:auto;line-height:1.55}
.v-prose pre code{background:none;border:none;padding:0;font-size:var(--fs-s);white-space:pre}
.v-prose blockquote{border-left:3px solid var(--line2);padding:2px 0 2px 14px;color:var(--ink2)}
.v-prose hr{border:none;border-top:1px solid var(--line);margin:2em 0}
.v-prose img{max-width:100%;border-radius:var(--r-m)}
${RESTRICTED_CSS}
${PROMPT_CSS}
.v-table{overflow:auto;border:1px solid var(--line);border-radius:var(--r-m)}
.v-table table{border-collapse:collapse;width:100%;font-size:var(--fs-m)}
.v-table th,.v-table td{text-align:left;vertical-align:top;padding:7px 11px;border-bottom:1px solid var(--line)}
.v-table th{background:var(--sunken);font-weight:590;white-space:nowrap}
.v-table tr:last-child td{border-bottom:none}
.v-prose .v-anchor{position:absolute;right:100%;top:0;padding-right:6px;color:var(--faint);text-decoration:none;opacity:0;font-weight:400}
.v-prose :hover>.v-anchor,.v-prose .v-anchor:focus-visible{opacity:1}
.v-prose .v-flash{animation:v-flash var(--d-flash) var(--ease)}
@keyframes v-flash{0%,35%{background:var(--accent-soft)}100%{background:transparent}}
.v-prose a.v-ref{padding:1px 4px;margin:0 -1px;border-radius:var(--r-xs);background:var(--accent-soft);color:var(--accent-ink);font-weight:510;text-decoration:none;cursor:pointer;box-shadow:0 0 0 1px transparent;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.v-prose a.v-ref:hover,.v-prose a.v-ref.on{box-shadow:0 0 0 1px var(--accent)}
.v-prose a.v-ref.plain{cursor:default;background:var(--sunken);color:var(--ink2)}
.v-prose a.v-away{color:var(--accent-ink);font-weight:510;text-decoration:underline;text-decoration-color:var(--accent);text-underline-offset:3px}
.v-prose a.v-away.on{border-radius:var(--r-xs);box-shadow:0 0 0 1px var(--accent)}
.v-prose a.v-away-broken{color:var(--bad-ink);text-decoration:line-through dotted;cursor:help}
.v-film{display:block;margin:0 0 1em}
.v-film video{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.v-film-says{display:block;margin-top:6px;font-size:13px;color:var(--muted)}
.v-figure{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.v-figure-pic{display:block;padding:14px;cursor:zoom-in;text-decoration:none}
.v-figure-pic svg{display:block;width:100%;height:auto;max-height:70vh}
[data-theme=dark] .v-app[data-pic=light] .v-figure svg,[data-theme=light] .v-app[data-pic=dark] .v-figure svg{filter:invert(.92) hue-rotate(180deg)}
.v-figure figcaption{display:flex;align-items:center;gap:10px;padding:9px 14px;border-top:1px solid var(--line);background:var(--sunken);font-size:var(--fs-s);color:var(--ink2)}
.v-figure figcaption span{flex:1;min-width:0}
.v-prose .v-embedded{display:block;margin:0 0 1em;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.v-embedded:not([data-drawn]){padding:10px 14px;color:var(--muted);font-size:var(--fs-s)}
.v-embedded-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;padding:9px 14px;font-size:var(--fs-m);line-height:1.45}
.v-embedded-head b{flex:1 1 240px;min-width:0;font-weight:590}
.v-embedded-head b>a{color:var(--ink);text-decoration:none}
.v-embedded-head b>a:hover{text-decoration:underline;text-decoration-color:currentColor}
.v-embedded-key{margin-right:7px;color:var(--muted);font:590 var(--fs-s) var(--mono)}
.v-embedded-facts{color:var(--muted);font-size:var(--fs-s)}
.v-embedded-says{margin:0;padding:0 14px 10px;color:var(--ink2);font-size:var(--fs-s);line-height:1.5}
.v-embedded-pic{display:block;padding:14px;border-top:1px solid var(--line)}
.v-embedded-pic svg{display:block;width:100%;height:auto;max-height:70vh}
[data-theme=dark] .v-embedded[data-pic=light] .v-embedded-pic svg,[data-theme=light] .v-embedded[data-pic=dark] .v-embedded-pic svg{filter:invert(.92) hue-rotate(180deg)}
.v-embedded-words{padding:12px 14px 2px;border-top:1px solid var(--line)}
.v-embedded-rows{list-style:none;margin:0!important;padding:0!important;border-top:1px solid var(--line)}
.v-embedded-rows li{display:flex;align-items:baseline;gap:10px;margin:0;padding:6px 14px;font-size:var(--fs-m);line-height:1.45}
.v-embedded-rows li+li{border-top:1px solid var(--line)}
.v-embedded-rows li>a{flex:1;min-width:0;color:var(--ink);text-decoration:none}
.v-embedded-rows li>a:hover{text-decoration:underline;text-decoration-color:currentColor}
.v-embedded-rows li>span{flex:none;color:var(--muted);font-size:var(--fs-s)}
.v-fig-missing{color:var(--bad-ink);font-size:var(--fs-s)}
.v-linked{margin-top:48px;padding-top:18px;border-top:1px solid var(--line);font-size:var(--fs-m)}
.v-linked h2{margin:0 0 6px;font-size:var(--fs-l);font-weight:590}
.v-linked p{margin:0;color:var(--muted)}
.v-linked ul,.v-named ul{list-style:none;margin:0;padding:0}
.v-linked li,.v-named li{display:flex;flex-wrap:wrap;gap:2px 10px;align-items:baseline;margin:0;padding:6px 0}
.v-linked a,.v-named a{color:var(--accent-ink);text-decoration:none;overflow-wrap:anywhere}
.v-linked a:hover,.v-named a:hover{text-decoration:underline;text-underline-offset:2.5px}
.v-linked li>span,.v-named li>span,.v-linked-more{color:var(--muted);font-size:var(--fs-s)}
.v-named{margin:0 0 1em;font-size:var(--fs-m)}
.v-named>summary{width:fit-content;padding:4px 0;color:var(--muted);cursor:pointer}
.v-named>summary:hover{color:var(--ink)}
.v-read-toc{flex:none;width:272px;border-left:1px solid var(--line);background:var(--panel);display:flex;flex-direction:column;min-height:0}
.v-read-toc h4{font:var(--caps);letter-spacing:var(--caps-track);color:var(--muted);margin:0;padding:16px 16px 8px}
.v-read-find{margin:0 12px 8px;height:30px;padding:0 10px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--sunken);color:var(--ink);font:inherit;outline:none}
.v-read-find:focus{border-color:var(--accent);box-shadow:var(--halo)}
.v-read-list{flex:1;overflow:auto;padding:0 8px 16px}
.v-read-list a{display:block;padding:4px 8px 4px calc(8px + var(--depth,0) * 12px);border-radius:var(--r-s);color:var(--ink2);font-size:var(--fs-s);line-height:1.4;text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.v-read-list a:hover{background:var(--hover);color:var(--ink)}
.v-read-list a.on{background:var(--accent-soft);color:var(--accent-ink);font-weight:590}
.v-read-editing .v-read-page>.v-prose,.v-read-editing .v-read-toc,.v-read-editing .v-read-tocbtn{display:none!important}
.v-read-empty{color:var(--muted);padding:24px 0}
.v-reading-beside .v-read-toc,.v-read.v-read-notoc .v-read-toc{display:none}
.v-reading-beside .v-read-tocbtn{display:inline-flex}
.v-read.v-read-notoc .v-read-tocbtn{display:none}
.v-reading-beside .v-read.v-toc-open .v-read-toc{display:flex;position:absolute;inset:0 0 0 auto;z-index:2;box-shadow:var(--shadow3)}
@media (max-width:1180px){
  .v-read-toc{display:none}
  .v-read-tocbtn{display:inline-flex}
  .v-read.v-toc-open .v-read-toc{display:flex;position:absolute;inset:0 0 0 auto;z-index:2;box-shadow:var(--shadow3)}
}
@media ${COMPACT}{.v-read-page{padding:22px 18px 120px}.v-read-head{padding-bottom:12px;margin-bottom:16px}.v-read-lede+.v-read-tocbtn span{display:none}.v-read-title{font-size:var(--fs-2xl)}}
@media print{.v-read{position:static}.v-read-scroll{overflow:visible}.v-read-toc,.v-read-tocbtn{display:none!important}}
`;
