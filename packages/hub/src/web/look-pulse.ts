/**
 * The hub's pulse in the top bar and the card it opens (the app's
 * frame/hub-pulse.tsx; VAN-5067 point 4). The pill wears the step that
 * fits: its graph and three counts, its first count, or the graph alone.
 */
export const PULSE_CSS = `
.hpu{display:inline-flex;align-items:center;gap:10px;flex:none;height:30px;padding:0 10px;border:1px solid var(--line);border-radius:var(--r-s);background:transparent;color:var(--muted);font:400 var(--fs-s) var(--font);white-space:nowrap;cursor:pointer}
.hpu:hover,.hpu.on{background:var(--hover);color:var(--ink2)}
.hpu b{color:var(--ink);font-weight:var(--w-strong);font-variant-numeric:tabular-nums}
.hpu-g{display:block;overflow:visible}
.hpu-g rect{fill:var(--bar)}.hpu-g rect.now{fill:var(--run-work)}
.hpu-c{display:inline-flex;align-items:center;gap:5px}
.hpu-c svg{flex:none;color:var(--muted)}
.hpu[data-step=count] .hpu-c~.hpu-c,.hpu[data-step=graph] .hpu-c{display:none}
.hpu-card{position:absolute;top:calc(100% + 6px);right:16px;z-index:60;width:400px;max-width:calc(100% - 16px);max-height:calc(100dvh - 72px);overflow-y:auto;border-radius:var(--r-l);background:var(--panel);box-shadow:var(--shadow3);color:var(--ink2);font:400 var(--fs-m)/1.45 var(--font);text-align:left}
.hpu-card>*{padding:14px 18px}.hpu-card>*+*{border-top:1px solid var(--line)}
.hpu-card h3{margin:0;font:400 22px/1.1 var(--display);color:var(--ink)}
.hpu-n{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px}
.hpu-n b{display:block;font:400 28px/1 var(--display);color:var(--ink)}
.hpu-n span{display:flex;align-items:center;gap:5px;margin-top:5px;font-size:var(--fs-s);color:var(--muted);white-space:nowrap}.hpu-n svg{flex:none}
.hpu-cap{display:flex;justify-content:space-between;margin-bottom:8px;font-size:var(--fs-s);color:var(--muted)}.hpu-cap b{color:var(--ink);font-weight:var(--w-medium)}
.hpu-day{display:block;width:100%;height:auto}
.hpu-day rect{fill:var(--bar)}.hpu-day rect.is{fill:var(--run-work)}
.hpu-ax{display:flex;justify-content:space-between;margin-top:4px;font-size:var(--fs-xs);color:var(--faint)}
.hpu-card ul{display:grid;gap:7px;margin:0;padding:0;list-style:none}
.hpu-card li{display:grid;grid-template-columns:44px 1fr;gap:8px;font-size:var(--fs-s)}
.hpu-card time{color:var(--faint);font-variant-numeric:tabular-nums}
.hpu-card a{color:var(--accent-ink);text-decoration:none}.hpu-card a:hover{text-decoration:underline}
.hpu-ft{display:flex;justify-content:space-between;gap:12px;font-size:var(--fs-s);color:var(--muted)}.hpu-card>.hpu-ft{padding-block:10px}
svg.size-3 .bee-stripe{display:none}
@media (max-width:640px){
.hpu{height:44px;padding:0 6px;border:0}
.hpu-g .old{display:none}
/* The twelve newest bars stand where the hour's first ones were. */
.hpu-g{width:35px}.hpu-g rect{transform:translateX(-54px)}
.hpu-card{right:8px}
}
`;
