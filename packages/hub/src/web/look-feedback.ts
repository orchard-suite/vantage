/**
 * The feedback form's look (VAN-3135 point 7): a stack of problem rows,
 * each a choice, a comment, and its files, then the line that says what a
 * send does and the send. On a phone every control is a full-width tap.
 */
export const FEEDBACK_CSS = `
.fb{display:flex;flex-direction:column;gap:10px;padding:10px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.fb-row{display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid var(--line);border-radius:var(--r-s)}
.fb-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.fb-kinds{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px;border:0;margin:0;padding:0}
.fb-kinds legend{padding:0;margin-bottom:4px}
.fb-files{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.fb-file{display:inline-flex;align-items:center;gap:4px;max-width:100%}
.fb-file span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:160px}
.fb-pick{position:relative;overflow:hidden}.fb-pick input{position:absolute;inset:0;opacity:0;cursor:pointer}
.fb-says{margin:0;color:var(--muted)}
.fb-acts{display:flex;gap:8px;flex-wrap:wrap}
@container main (max-width:899px){
.fb-kinds{grid-template-columns:minmax(0,1fr)}
.fb-kinds .choice,.fb-pick,.fb-acts .btn{min-height:44px}
.fb-acts .btn{flex:1 1 auto}
}
`;
