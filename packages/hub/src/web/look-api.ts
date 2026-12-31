/**
 * The API page (api-page.ts): the head, one line of addresses to
 * copy and words to open, then the groups beside a sticky list of them. Each endpoint
 * is a row that opens to its fields. Parts shared with other pages come
 * from the kit; this is layout only.
 */
export const API_CSS = `
.api-copy .api-l{color:var(--muted)}
.api-copy code{font:510 var(--fs-s) var(--mono)}
.api-raw{display:none}
@media (max-width:640px){.api-raw{display:inline-flex}.api-copy{flex-direction:row-reverse}.api-copy code{display:none}.api-copy .api-l{color:inherit}}
.api-top .pop code,.api-fields code{font:510 var(--fs-s) var(--mono);padding:1px 5px;border-radius:var(--r-xs);background:var(--sunken);border:1px solid var(--line)}
.api-top .pop a{color:var(--accent-ink);text-underline-offset:2px}
.api-body{display:grid;grid-template-columns:220px minmax(0,1fr);gap:32px;align-items:start}
.api-toc{position:sticky;top:calc(var(--topbar) + 88px);display:flex;flex-direction:column;gap:12px;max-height:calc(100vh - 112px - var(--topbar));overflow:auto}
.api-toc .well{height:36px}
.api-groups{display:flex;flex-direction:column;gap:36px;min-width:0}
.api-group{scroll-margin-top:84px;display:flex;flex-direction:column;gap:12px}
.api-group header h2{margin:0;font-size:var(--fs-xl);line-height:22px;font-weight:590;letter-spacing:var(--tight)}
.api-group header p{margin:3px 0 0;font-size:var(--fs-m);line-height:19px;color:var(--muted)}
.api-ops{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.api-op{scroll-margin-top:84px;border-top:1px solid var(--line)}
.api-op:first-child{border-top:none}
.api-op>summary{list-style:none;display:grid;grid-template-columns:64px minmax(0,auto) auto minmax(0,1fr) 14px;align-items:center;gap:6px 12px;padding:11px 14px;cursor:pointer;transition:background-color var(--d-1) var(--ease)}
.api-op>summary::-webkit-details-marker{display:none}
.api-op>summary:hover{background:var(--hover)}
.api-op>summary>svg{color:var(--faint);transition:transform var(--d-2) var(--ease)}
.api-op[open]>summary>svg{transform:rotate(180deg)}
.api-op[open]>summary{background:var(--bg)}
.api-m{display:inline-flex;align-items:center;justify-content:center;height:22px;border-radius:var(--r-s);font:700 10.5px var(--mono);letter-spacing:.04em;background:var(--f-fill);color:var(--f-text);border:1px solid var(--f-stroke)}
.api-path{font:590 var(--fs-m) var(--mono);color:var(--ink);overflow-wrap:anywhere}
.api-var{color:var(--accent-ink)}
.api-role{background:var(--f-fill);color:var(--f-text);border-color:transparent}
.api-sum{font-size:var(--fs-m);line-height:19px;color:var(--ink2);min-width:0}
.api-detail{display:flex;flex-direction:column;gap:12px;padding:4px 14px 14px 90px;background:var(--bg)}
.api-detail .f-hint{margin:0}
.api-fields{display:flex;flex-direction:column;gap:6px}
.api-fields dl{display:grid;grid-template-columns:minmax(0,180px) minmax(0,1fr);gap:6px 14px;margin:0;font-size:var(--fs-m);line-height:19px}
.api-fields dt{min-width:0}
.api-fields dd{margin:0;color:var(--ink2);overflow-wrap:anywhere}
@media (max-width:1020px){.api-op>summary{grid-template-columns:64px minmax(0,1fr) auto 14px}.api-sum{grid-column:2/4}.api-op>summary>svg{grid-row:1;grid-column:4}}
@media (max-width:760px){.api-body{grid-template-columns:1fr}.api-toc{position:static;max-height:none}.api-toc .nav{display:none}.api-detail{padding-left:14px}.api-fields dl{grid-template-columns:minmax(0,120px) minmax(0,1fr)}.api-op>summary{grid-template-columns:56px minmax(0,1fr) 14px}.api-role{grid-column:2;justify-self:start}.api-sum{grid-column:1/4}.api-op>summary>svg{grid-column:3}}
`;
