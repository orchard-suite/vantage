/** The Agents page (agents-list.ts): the line of unused agents and its ticked list, and each group's rows. It lays out by its own width, since the spaces panel and the settings nav take from the window's. */
export const AGENTS_LIST_CSS = `
.al{container-type:inline-size;gap:22px}
.al h2{margin:0;font:590 var(--fs-m)/1.3 var(--font);color:var(--ink)}
.al h2 em{margin-left:6px;font:400 var(--fs-s)/1 var(--font);color:var(--muted)}
.al b{font-weight:var(--w-medium)}
.al small{color:var(--muted);font-size:var(--fs-xs);line-height:1.4}
.al ul{list-style:none;margin:0;padding:0}
.al>.phead{padding-bottom:0;border-bottom:0}
.al-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
.al-top>p{margin:0;min-width:0;color:var(--muted);font-size:var(--fs-s)}
@media (max-width:640px){.al-top{flex-direction:column;align-items:stretch;gap:10px}.al-top>p{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}}
.al-unused{border:1px solid var(--warn-line);border-radius:var(--r-l);background:var(--panel)}
.al-line{display:flex;align-items:center;gap:10px;padding:9px 10px 9px 16px;font-size:var(--fs-m)}
.al-line i{flex:none;width:8px;height:8px;border-radius:var(--r-pill);background:var(--warn-ink)}
.al-line span{color:var(--muted)}
.al-line .btn{margin-left:auto}
.al-unused ul{border-top:1px solid var(--line)}
.al-unused li{display:flex;align-items:center;gap:12px;padding:0 10px 0 16px;border-bottom:1px solid var(--line)}
.al-unused label{flex:1;display:flex;align-items:center;gap:12px;min-width:0;padding:11px 0;cursor:pointer}
.al-unused input{flex:none;width:16px;height:16px;margin:0;accent-color:var(--accent)}
.al-unused label>span{flex:1;display:grid;grid-template-columns:minmax(0,290px) minmax(0,1fr);gap:2px 16px;align-items:baseline;min-width:0;font-size:var(--fs-m)}
.al-unused label b{overflow-wrap:anywhere}
.al-unused label small{font-size:var(--fs-s)}
.al-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:12px 16px}
.al-foot span{color:var(--muted);font-size:var(--fs-s)}
.al-group{display:flex;flex-direction:column;margin-top:8px}
.al-group>p{margin:2px 0 8px;color:var(--muted);font-size:var(--fs-s);line-height:1.5}
.al-none{padding-top:16px}
.al-none .es-what{font-weight:var(--w-strong);color:var(--ink)}
.al-none .btn{margin-top:8px}
.al-row{display:grid;grid-template-columns:minmax(200px,1.1fr) minmax(0,1.5fr) 158px 106px;gap:0 16px;align-items:center;min-height:48px;padding:5px 0;border-top:1px solid var(--line);font-size:var(--fs-m)}
.al-row.al-computer{grid-template-columns:minmax(200px,1.1fr) minmax(0,1.5fr) 100px 158px 106px;min-height:64px}
.al-name{align-self:stretch;display:flex;align-items:center;gap:12px;min-width:0;color:var(--ink);text-decoration:none}
.al-name>span:last-child{display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere}
a.al-name:hover b,a.al-helper:hover b,.al-sub a.al-name:hover{text-decoration:underline;text-underline-offset:2px}
.al-name .field{width:100%;max-width:190px;min-height:32px}
.al-facts{display:flex;flex-direction:column;align-items:flex-start;min-width:0;color:var(--ink2)}
.al-count{color:var(--muted)}
.al-reach{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.al-keys{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:3px}
.al-month{display:flex;flex-direction:column}
.al-month b{font:400 var(--fs-xl)/1.1 var(--display);color:var(--ink)}
.al-when{color:var(--ink2);font-size:var(--fs-s);white-space:nowrap;font-variant-numeric:tabular-nums}
.al-end{justify-self:end}
.al-ask{grid-column:2/-1;padding:8px 0 6px;color:var(--warn-ink);font-size:var(--fs-s)}
.al-row.al-sub{min-height:36px;padding:0;border-top:0}
.al-sub .al-name{padding-left:40px;color:var(--ink2)}
.al-helpers{display:grid;grid-template-columns:1fr 1fr;gap:0 40px}
.al-helper{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:12px;align-items:center;min-height:52px;padding:6px 0;border-top:1px solid var(--line);color:var(--ink);font-size:var(--fs-m);text-decoration:none}
.al-helper>span:nth-child(2){display:flex;flex-direction:column;min-width:0}
.al-helper .al-when{color:var(--muted)}
@container (max-width:860px){.al-helpers{grid-template-columns:1fr}}
@container (max-width:740px){
.al-line{flex-wrap:wrap}
.al-line span{order:3;flex-basis:100%;padding-left:18px}
.al-unused label>span{grid-template-columns:1fr}
.al-unused .btn,.al-row .btn,.al-row .field{min-height:44px}
.al-row,.al-row.al-computer{grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;padding:3px 0 10px}
.al-row.al-sub{padding:0 0 6px}
.al-name{min-height:44px}
.al-name:not(:has(small,.field)){margin-bottom:-6px}
.al-sub .al-name{margin-bottom:-10px}
.al-row>*{grid-column:1}
.al-facts,.al-when,.al-month,.al-ask{padding-left:40px}
.al-month{flex-direction:row;align-items:baseline;gap:6px}
.al-month:empty{display:none}
.al-row>.al-end{grid-column:2;grid-row:1/span 2}
.al-row>.al-ask{grid-column:1/-1}
.al-helper{grid-template-columns:auto minmax(0,1fr);gap:2px 12px}
.al-helper .al-when{grid-column:2;padding-left:0}
}
`;
