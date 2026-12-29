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
.sprun .top,.sprun .say,.sprun .why,.sprun .pin,.sprun .bad{flex:none}
.sprun .say{margin:8px 16px 0;border-radius:var(--r-m);background:var(--sunken);border:1px solid var(--line);padding:10px 12px;max-height:190px;overflow:auto}
.sprun .say b{display:block;font:590 var(--fs-m)/1.35 var(--font);color:var(--ink);margin-bottom:3px}
.sprun .say p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font:400 var(--fs-m)/1.55 var(--font);color:var(--ink2)}
.sprun .why{margin:10px 16px 12px;font-size:var(--fs-s);line-height:1.5;color:var(--muted)}
.sprun .bad{margin:0 16px 12px;color:var(--bad-ink);font-size:var(--fs-m);line-height:1.45}
.sprun .pin{border-top:1px solid var(--line);padding:9px 16px}
.sprun .pin input{font-size:var(--fs-l)}
.sprun .res:focus-visible{box-shadow:none}
.sprun .res.alone{border-top:1px solid var(--line)}
.sprun .nosp{border-top:1px solid var(--line);margin:6px 0 0;padding-top:6px}
.sprun .spacetile.none{width:20px;height:20px;padding:0}
.sprun .spacetile svg{display:block;margin:auto;width:12px;height:12px}
.sdock-mark .spacetile{transform:scale(.8);margin:0 -2px 0 -3px}
@media (max-width:700px){.sprun{padding-bottom:12px}.sprun .foot{display:none}.sprun .top{padding-top:6px}.sprun .top button{width:44px;height:44px}}
`;
