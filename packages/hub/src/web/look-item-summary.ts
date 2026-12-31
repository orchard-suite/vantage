/**
 * Sprout's words on a page: one shut line above an item's card, or above an
 * approval's plan with why it was asked over it, and what each opens on. It
 * sits on a softer ground than the card, so the card stays the thing the
 * page is about.
 */
export const ITEM_SUMMARY_CSS = `
.oi-main>.sz,.ap-page>.sz{margin-top:14px;border:1px solid var(--line2);border-radius:var(--r-xl);background:color-mix(in srgb,var(--sunken) 42%,var(--panel));overflow:clip}
.oi-main>.sz+*{margin-top:14px}
.sz-b{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:0 16px;border:0;background:none;color:var(--ink);font:inherit;font-weight:600;text-align:left;cursor:pointer}
.sz-b .sface{flex:none;color:var(--leaf)}
.sz-b small{font-weight:400;font-size:var(--fs-s);color:var(--muted)}
.sz-b>.fo-caret,.wy-b>.fo-caret{margin:-3px 4px 0 auto;transform:rotate(45deg)}
.sz [aria-expanded=true]>.fo-caret{margin-top:4px;transform:rotate(-135deg)}
.sz-in{padding:2px 20px 14px 46px}
.sz-lead,.sz-pick{margin:0 0 12px;max-width:74ch;font-size:15px;line-height:1.6;color:var(--ink);text-wrap:pretty}
.sz-pick{font-weight:600}
.sz dl{display:grid;grid-template-columns:118px minmax(0,1fr);gap:9px 16px;margin:0;font-size:14px;line-height:1.5}
.sz dt{color:var(--muted)}
.sz dd{margin:0;color:var(--ink);text-wrap:pretty;overflow-wrap:anywhere}
.sz dl{padding-top:12px;border-top:1px solid var(--line)}
.sz-in a{color:inherit;text-decoration:underline 1px;text-underline-offset:3px;text-decoration-color:var(--line2)}
.sz-in a:hover{text-decoration-color:currentColor}
.sz-foot{display:flex;align-items:center;flex-wrap:wrap;gap:4px 6px;margin-top:12px;color:var(--muted);font-size:var(--fs-s)}
.sz-foot:first-child{margin-top:0}
.sz-foot span{margin-right:auto}
.sz-bars{display:grid;gap:11px;padding:4px 0 8px}
.sz-bars i{display:block;width:94%;height:11px;border-radius:var(--r-pill);background:var(--line)}
.sz-bars i:first-child{width:78%;height:16px}
.sz-bars i:nth-child(3){width:88%}
.sz-bars i:last-child{width:61%}
.ap-page>.sz,.ap-page>.sz+*{margin-top:0}
.wy+*{border-top:1px solid var(--line)}
.wy-l{position:relative;display:flex;align-items:center;gap:10px;min-height:40px;padding:4px 16px}
.wy-i{flex:none;margin:0 1px;color:var(--muted)}
.wy-w,.wy-l>a{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wy-w>i{margin-right:8px;font-style:normal;color:var(--muted)}
.wy-l>a{flex-shrink:2;position:relative;z-index:1}
.wy-l>a,.wy dd a{color:var(--ink2);text-decoration:underline 1px;text-underline-offset:3px}
.wy-l>small{flex:none;font-size:var(--fs-s);color:var(--muted)}
.wy-none{flex:none;font-weight:var(--w-medium);color:var(--warn-ink)}
.wy-b{flex:none;display:flex;margin-left:auto;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer}
.wy-b::after{content:'';position:absolute;inset:0}
.wy.open .wy-w,.wy.open .wy-l>a{white-space:normal}
.sz .wy dl{grid-template-columns:88px minmax(0,1fr);gap:4px 16px;padding:0 16px 12px 46px;border:0;font-size:var(--fs-m)}
@container main (max-width:599px){
.wy-l{display:grid;grid-template-columns:20px minmax(0,1fr) auto;gap:0 10px;padding:7px 16px}
.wy-l>a,.wy-l>small,.wy-none{grid-column:2;justify-self:start;max-width:100%}
.wy-b{grid-area:1/3/span 2}
.wy-i{grid-row:1/span 2}
.sz .wy dl{grid-template-columns:minmax(0,1fr);gap:0;padding:0 16px 8px 46px}
}
@media(max-width:640px){
.sz-in{padding:2px 16px 12px}
.sz dl{grid-template-columns:minmax(0,1fr);gap:0}
.sz dd{margin-bottom:9px}
.sz-foot span{flex:1 0 100%}
.sz-foot .btn{min-height:44px}
.sz-foot span+.btn{margin-left:-12px}
.sz-b small{display:none}
}
`;
