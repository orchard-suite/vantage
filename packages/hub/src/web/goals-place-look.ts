/** The Goals place's own layout (VAN-5054): the scope switch and the year, in a row above the goals; the picture, with what takes it out of the place above it. */
export const GOALS_PLACE_CSS = `
.gpl-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;margin:0 0 14px}
.gpl-bar .seg{max-width:100%;overflow-x:auto;flex-wrap:nowrap}
.gpl-bar .seg>a{white-space:nowrap}
.gpl .gl-bar{min-width:0}
.gpl-pic{min-width:0}
.gpl-out{display:flex;justify-content:flex-end;gap:6px;margin:0 0 8px}
.gpl-tree{min-width:0;min-height:120px;overflow-x:auto}
.gpl-tree>svg{display:block;max-width:none;margin:0 auto}
`;
