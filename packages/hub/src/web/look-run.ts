/** An initiative's run sheet (item-run.ts, VAN-3181): the head of its page, how it stands, the parts to run in order, what shipped, and what crosses. */
export const RUN_CSS = `
.run-sheet{display:flex;flex-direction:column;gap:14px;padding:16px 18px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel)}
.run-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px}
.run-top h2{margin:0;font:var(--w-strong) var(--fs-l) var(--font);letter-spacing:var(--tight)}
.run-word{display:inline-flex;align-items:center;gap:8px;color:var(--muted)}
.run-word i{width:10px;height:10px;border-radius:var(--r-pill);background:var(--faint)}
.run-word.ok{color:var(--ok-ink)}.run-word.ok i{background:var(--ok-ink)}
.run-word.warn{color:var(--warn-ink)}.run-word.warn i{background:var(--warn-ink)}
.run-word.bad{color:var(--bad-ink)}.run-word.bad i{background:var(--bad-ink)}
.run-act{display:flex;align-items:center;gap:10px}
.run-carried{color:var(--ok-ink);font-size:var(--fs-s);font-weight:var(--w-medium)}
.run-carried a{color:inherit}
.run-why{color:var(--muted);font-size:var(--fs-s);max-width:420px}
.run-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin:0}
.run-facts div{padding:10px 12px;border-radius:var(--r-m);background:var(--well)}
.run-facts dt{color:var(--muted);font-size:var(--fs-xs);text-transform:uppercase;letter-spacing:.06em}
.run-facts dd{margin:4px 0 0;color:var(--ink);font-size:var(--fs-m);line-height:1.4}
.run-facts dd small{color:var(--muted);font-size:var(--fs-s)}
.run-cols{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:18px 28px}
.run-cols h3{margin:0 0 6px;color:var(--muted);font:var(--w-medium) var(--fs-xs)/1.4 var(--font);text-transform:uppercase;letter-spacing:.06em}
.run-cols h3:not(:first-child){margin-top:16px}
.run-next,.run-list{margin:0;padding:0;list-style:none}
.run-next li{display:grid;grid-template-columns:22px minmax(0,1fr) auto;align-items:center;gap:4px 10px;min-height:34px;padding:4px 0;border-top:1px solid var(--line);font-size:var(--fs-s)}
.run-next li.live .run-t a,.run-next li.live .run-t>span:first-child{color:var(--accent-ink);font-weight:var(--w-medium)}
.run-next li.pick{background:var(--accent-soft)}
.run-n{color:var(--faint);font:400 var(--fs-xs) var(--mono);text-align:right}
.run-t{min-width:0;line-height:1.35}
.run-t a{color:var(--ink);text-decoration:none}.run-t a:hover{text-decoration:underline}
.run-t .key,.run-list .key{color:var(--muted);font:400 var(--fs-xs) var(--mono);white-space:nowrap}
.run-pick{opacity:0}
.run-next li:hover .run-pick,.run-next li:focus-within .run-pick{opacity:1}
.run-start{grid-column:2/-1;display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;padding:4px 0 6px;color:var(--ink2)}
.run-list li{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:2px 12px;padding:6px 0;border-top:1px solid var(--line);font-size:var(--fs-s);line-height:1.35}
.run-list li a{color:var(--ink);text-decoration:none}.run-list li a:hover{text-decoration:underline}
.run-list li small,.run-list time{color:var(--muted);font-size:var(--fs-xs);white-space:nowrap}
.run-list li.bad small{color:var(--bad-ink)}
.run-quiet{color:var(--muted)}.run-next li.run-quiet{display:flex}
@media (max-width:760px){.run-cols{grid-template-columns:minmax(0,1fr)}.run-pick{opacity:1}.run-t a,.run-list li a,.run-facts dd a{display:inline-flex;align-items:center;min-height:44px}}
`;
