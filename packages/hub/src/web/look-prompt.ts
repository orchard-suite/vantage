/**
 * A prompt in a page, as the hub's own pages show it (the block's look is
 * PROMPT_CSS, doc-prompt.ts): its buttons, which nothing outside the app
 * shows, and the picker they open, which wears the palette's frame
 * (look-shell.ts). A slide on the screen for a room shows words alone.
 */
import { PROMPT_CSS } from '@vantage/render';

export const PROMPT_LOOK_CSS = `${PROMPT_CSS}
.shell[data-prompts] .v-prompt [data-prompt=copy],.shell[data-prompts] #main .v-prompt [data-prompt=link]{display:grid}
.shell[data-prompts=run] .v-prompt .v-prompt-go{display:inline-flex}
.shell[data-prompts] .v-present .v-prompt button,.shell[data-prompts] [data-prompt-writing] .v-prompt button,.shell[data-prompts] .sdock .v-prompt [data-prompt=link]{display:none}
.g-words .v-prompt-w{font-size:15.5px}
.sprun .top{display:flex;align-items:center;gap:8px;padding:12px 10px 0 16px;font:590 var(--fs-l)/1.3 var(--font);color:var(--ink)}
.sprun .leaf{display:grid}
.sprun .top button{margin-left:auto;display:grid;place-items:center;width:30px;height:30px;padding:0;border:0;border-radius:var(--r-s);background:none;color:var(--muted);cursor:pointer}
.sprun .top button:hover{background:var(--hover);color:var(--ink)}
.sprun .top,.sprun .say,.sprun .why,.sprun .pin,.sprun>[aria-live]{flex:none}
.sprun .say{margin:8px 16px 0;border-radius:var(--r-m);background:var(--sunken);border:1px solid var(--line);padding:10px 12px;max-height:190px;overflow:auto}
.sprun .say b{display:block;font:590 var(--fs-m)/1.35 var(--font);color:var(--ink);margin-bottom:3px}
.sprun .say p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font:400 var(--fs-m)/1.55 var(--font);color:var(--ink2)}
.sprun .why{margin:10px 16px 12px;font-size:var(--fs-s);line-height:1.5;color:var(--muted)}
.sprun .f-error{display:block;margin:0 16px 12px;font-size:var(--fs-m);line-height:1.45}
.sprun .v-blank.has{background:none;padding:0;border-radius:0;box-shadow:inset 0 -2px 0 color-mix(in srgb,var(--leaf) 55%,transparent)}
.sprun.asks{overflow-y:auto}
.sprun .fill{flex:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:12px 16px;padding:14px 16px 2px}
.sprun .fill>div{display:grid;gap:5px;align-content:start;min-width:0}
.sprun .fill label{font:510 var(--fs-s)/1.3 var(--font);color:var(--ink2)}
.sprun .fill .field{width:100%;height:36px}
.sprun .fill .field[aria-invalid]{border-color:var(--bad-mark)}
.sprun .fill .chips{display:flex;flex-wrap:wrap;gap:6px}
.sprun .fill .chip{min-height:36px;height:auto;padding:0 12px;border-radius:var(--r-m);white-space:normal;text-align:left}
.sprun .fill .chip[aria-pressed=true]{border-color:var(--leaf);background:color-mix(in srgb,var(--leaf) 13%,transparent);color:var(--ink)}
.sprun .fill .f-error{display:block;margin:0;font-size:var(--fs-s);line-height:1.4}
.sprun .offers{position:fixed;z-index:1;display:flex;flex-direction:column;max-height:min(320px,50dvh);overflow-y:auto;padding:4px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--raise);box-shadow:var(--shadow3);font:400 var(--fs-m)/1.4 var(--font)}
.sprun .offers>*{flex:none}
.sprun .offers>div{padding:6px 8px;border-radius:var(--r-s);overflow-wrap:anywhere;cursor:pointer}
.sprun .offers>[aria-selected=true]{background:var(--hover)}
.sprun .offers small{display:block;font-size:var(--fs-s);color:var(--muted)}
.sprun .offers .own{order:2;border-top:1px solid var(--line);border-radius:0 0 var(--r-s) var(--r-s);margin-top:2px;color:var(--ink2)}
.sprun .offers>p{margin:0;padding:6px 8px;font-size:var(--fs-s);color:var(--muted)}
.sprun .fill .note{margin:0;font-size:var(--fs-s);line-height:1.4;color:var(--warn-ink)}
.sprun.asks .res{flex:1 1 auto;min-height:180px}
.sprun.asks .foot{flex:none}
.sprun .pin{border-top:1px solid var(--line);padding:9px 16px}
.sprun .pin input{font-size:var(--fs-l)}
.sprun .res:focus-visible{box-shadow:none}
.sprun .res.alone{border-top:1px solid var(--line)}
.sprun .nosp{border-top:1px solid var(--line);margin:6px 0 0;padding-top:6px}
.sprun .spacetile.none{width:20px;height:20px;padding:0}
.sprun .spacetile svg{display:block;margin:auto;width:12px;height:12px}
@media (max-width:700px){.sprun{padding-bottom:12px}.sprun .foot{display:none}.sprun .top{padding-top:6px}.sprun .top button{width:44px;height:44px}.sprun.asks .res{flex:none;overflow:visible}.sprun .fill .field,.sprun .fill .chip{min-height:44px;font-size:16px}.sprun .offers>div{padding:11px 8px}}
`;
