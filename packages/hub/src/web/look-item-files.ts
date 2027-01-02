/**
 * An item's files, drawn small (VANW-358): the strip under the shut list,
 * the open list's rows, and a file a body or a note embeds. A page draws
 * itself at a desktop's width, scaled to its frame, and takes no press: the
 * link around it opens it whole.
 */
import { PLAIN } from '../../../render/src/theme.ts';

export const ITEM_FILES_CSS = `
.if-strip{list-style:none;display:flex;gap:12px;margin:0;padding:2px 2px 16px;overflow-x:auto;overscroll-behavior-x:contain}
.if-strip>li{flex:none;width:176px}
.if-strip a{display:flex;flex-direction:column;gap:6px;color:var(--ink2);text-decoration:none}
.if-strip .if-says{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:var(--fs-s);line-height:1.4;overflow-wrap:anywhere}
.if-pic{position:relative;display:block;width:100%;aspect-ratio:16 / 10;overflow:hidden;border:1px solid var(--line);border-radius:var(--r-s);background:var(--sunken)}
.if-pic>img{display:block;width:100%;height:100%;object-fit:cover;object-position:top}
.if-pic>iframe,.v-shown-page>iframe{position:absolute;inset:0 auto auto 0;border:0;transform-origin:0 0;pointer-events:none;background:${PLAIN.paper};color-scheme:light}
.if-pic>iframe{width:700%;height:700%;transform:scale(.142858)}
.if-strip a:hover .if-pic,.if-list a:hover .if-pic,.v-shown:hover>img,.v-shown:hover>.v-shown-page{border-color:var(--line2)}
.if-strip a:hover .if-says{color:var(--ink)}
.if-list{list-style:none;display:flex;flex-direction:column;gap:12px;margin:0;padding:0}
.if-list>li{display:flex;align-items:flex-start;gap:12px;min-width:0}
.if-list>li>a:first-child{flex:none;width:112px}
.if-words{display:flex;flex:1 1 auto;flex-direction:column;gap:2px;min-width:0;font-size:var(--fs-m);line-height:1.45;overflow-wrap:anywhere}
.if-words>a{align-self:flex-start;margin-block:-3px;padding-block:3px;color:var(--accent-ink);text-decoration:none}
.if-words>a:hover{text-decoration:underline}
.if-words>.if-says{color:var(--ink2)}
.if-facts{color:var(--muted);font-size:var(--fs-s)}
.v-shown{display:block;width:fit-content;max-width:100%;margin:8px 0;color:var(--muted);text-decoration:none}
.v-shown>img,a>img.v-file{display:block;max-width:100%;max-height:420px;border:1px solid var(--line);border-radius:var(--r-s)}
.v-shown:has(>.v-shown-page){width:min(560px,100%)}
.v-shown-page{position:relative;display:block;width:100%;aspect-ratio:16 / 10;overflow:hidden;border:1px solid var(--line);border-radius:var(--r-s)}
.v-shown-page>iframe{width:220%;height:220%;transform:scale(.454546)}
.v-shown-says{display:block;margin-top:6px;font-size:var(--fs-s);line-height:1.4}
`;
