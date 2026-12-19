/** The Goals place's own layout (VAN-5054): the scope switch and the year, in a row above the goals; the picture, with what takes it out of the place above it; the heat map of scopes by month. */
export const GOALS_PLACE_CSS = `
.gpl-views-ph{display:none}
@container main (max-width:640px){.gpl-views-ph{display:flex}.gpl .wk-views{display:none}}
.gpl-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.gpl-bar .seg{max-width:100%;overflow-x:auto;flex-wrap:nowrap}
.gpl-bar .seg>a{white-space:nowrap}
.gpl .gl-bar{min-width:0;width:100%;gap:10px}
.gpl .gl-track{flex:1 1 120px;min-width:72px;width:auto}
.gpl .gl-bar>b{min-width:44px;text-align:right;font-variant-numeric:tabular-nums}
.gpl .gl-st{min-width:64px}
.gpl-sum{display:flex;flex-wrap:wrap;gap:6px 18px;margin:0 0 12px;color:var(--ink2)}
.gpl-sum b{font-weight:var(--w-strong)}
.gpl-sum b.risk{color:var(--health-risk)}
.gpl-sum b.track,.gpl-sum b.met{color:var(--health-ok)}
.gpl-pace{color:var(--muted)}
.gpl-pic{min-width:0}
.gpl-out{display:flex;justify-content:flex-end;gap:6px;margin:0 0 8px}
.gpl-tree{min-width:0;min-height:120px;overflow-x:auto}
.gpl-tree>svg{display:block;max-width:none;margin:0 auto}
.gpl-heat{min-width:0;overflow-x:auto}
.gpl-heat table{border-collapse:separate;border-spacing:3px;font-size:13px}
.gpl-heat th{font-weight:500;color:var(--muted);text-align:center;white-space:nowrap;padding:2px 6px}
.gpl-heat tbody th{text-align:left;color:var(--ink);padding-right:14px}
.gpl-heat tbody th a{color:inherit}
.gpl-heat td{min-width:44px;height:32px;padding:0;text-align:center;border-radius:var(--r-s);background:var(--sunken);color:var(--faint)}
.gpl-heat td>a,.gpl-heat td>span{display:flex;align-items:center;justify-content:center;height:100%;color:inherit;text-decoration:none}
.gpl-heat [data-mark=ahead]{background:var(--ok-bg);color:var(--ok-ink);box-shadow:inset 0 0 0 1px var(--ok-line)}
.gpl-heat [data-mark=pace]{background:var(--accent-soft);color:var(--ink)}
.gpl-heat [data-mark=behind]{background:var(--bad-bg);color:var(--bad-ink);box-shadow:inset 0 0 0 1px var(--bad-line)}
.gpl-key{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;margin:10px 0 0;font-size:12px;color:var(--muted)}
.gpl-key [data-mark]{padding:2px 8px;border-radius:var(--r-s)}
.gpl-review{margin:18px 0 0;padding:14px 0 0;border-top:1px solid var(--line);font-size:var(--fs-s);color:var(--muted)}
.gpl-review>p{margin:0}
.gpl-review b{color:var(--ink)}
`;
