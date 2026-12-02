/** The Floor card's look (floor-card.ts): one card for a run on the Floor, the Desk's Floor column, and an agent's page. */
export const FLOOR_CARD_CSS = `
.fcards{display:grid;gap:10px;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))}
.fcard{border:1px solid var(--line);border-radius:var(--r-l);padding:12px;background:var(--panel);display:flex;flex-direction:column;gap:8px;min-width:0}
.fcard .who{display:flex;gap:8px;align-items:center;min-width:0}
.fcard .who b{font-weight:var(--w-medium);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.fcard .who .st{margin-left:auto;font-size:var(--fs-xs);font-weight:var(--w-medium);white-space:nowrap;color:var(--ok-ink)}
.fcard .who .st.wait{color:var(--warn-ink)}
.fcard .who .st.quiet{color:var(--muted)}
.fcard .on{font-size:var(--fs-s);line-height:1.4;color:var(--ink);overflow-wrap:anywhere}
.fcard .on .key{margin-right:6px}
.fcard .now{font-size:var(--fs-s);color:var(--ink2);overflow-wrap:anywhere}
.fcard .now b{font-weight:var(--w-medium)}
.fcard .meta{display:flex;gap:4px 10px;align-items:center;font-size:var(--fs-xs);color:var(--muted);flex-wrap:wrap}
.fcard .fc-took{display:inline-flex;align-items:center;gap:4px}
.fcard .meter{display:flex;align-items:center;gap:8px;font-size:var(--fs-xs);color:var(--muted)}
.fcard .fact{display:flex;gap:6px}
.fcard .fact .btn{flex:1;justify-content:center}
.fcard .fact .fc-open{flex:none;width:32px;padding:0}
.fcard .btn.stop:hover{background:var(--bad-bg);color:var(--bad-ink);border-color:var(--bad-line)}
.fcard .steer{display:flex;gap:6px}
.fcard .steer[hidden]{display:none}
.fcard .steer .field{flex:1;min-width:0}
.fcard .fc-say{margin:0;font-size:var(--fs-xs);color:var(--ok-ink)}
.fcard .fc-say.bad{color:var(--bad-ink)}
.fcard.asked{border-color:var(--warn-line)}
.fcard.stopped{background:var(--sunken);border-style:dashed}
.fcard.done{background:var(--sunken)}
@media (max-width:640px){.fcard .fact .fc-open{width:44px}.fcard .on>a.key{display:inline-flex;align-items:center;min-height:44px;min-width:44px}}
`;
