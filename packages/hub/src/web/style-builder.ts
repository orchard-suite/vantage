/**
 * The style builder (VAN-3034): a steward edits a style's colors, face,
 * logo, frame, and rules beside a live preview of every layout and of the
 * real decks that follow the style, each with the slides that would no
 * longer fit. It saves the same `style:` block an agent patches, and
 * publishes an edition with a note. A reader who is not a steward sees it
 * read only. The app draws the form from the styles API; the hub draws
 * every picture.
 */

/** The style document the builder opens. */
export interface StyleBuilderModel {
  /** `<space>/<doc>`, as the styles API names it. */
  readonly address: string;
  readonly title: string;
}

export const STYLE_BUILDER_CSS = `
.wrap:has(>.sb){max-width:1600px}
.sb{display:flex;flex-direction:column;gap:20px;min-width:0}
.sb-head{display:flex;align-items:flex-end;justify-content:space-between;gap:12px 24px;flex-wrap:wrap}
.sb-head h1{margin:2px 0 0;font-size:var(--fs-3xl);line-height:1.15;font-weight:590;letter-spacing:var(--tight)}
.sb-head .crumbs{font-size:var(--fs-s);color:var(--muted);display:flex;gap:6px}
.sb-meta{margin:6px 0 0;color:var(--muted);font-size:var(--fs-m);display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.sb-acts{display:flex;gap:10px;align-items:center}
.sb-say{font-size:var(--fs-s);color:var(--muted)}
.sb-say.bad{color:var(--bad-ink);font-weight:590}
.sb-grid{display:grid;grid-template-columns:minmax(320px,420px) minmax(0,1fr);gap:24px;align-items:start}
.sb-form{display:flex;flex-direction:column;gap:14px;min-width:0}
.sb-form fieldset{margin:0;border:1px solid var(--line);border-radius:var(--r-l);padding:12px 14px;display:flex;flex-direction:column;gap:10px;background:var(--panel);min-width:0}
.sb-form legend{font-weight:590;font-size:var(--fs-l);padding:0 4px}
.sb-form .f-hint{margin:0;font-size:var(--fs-s);color:var(--muted)}
.sb-color{display:grid;grid-template-columns:1fr auto;gap:4px 8px;align-items:center}
.sb-color label{grid-column:1/-1;font-size:var(--fs-s);color:var(--ink2)}
.sb-pair{display:flex;gap:6px;align-items:center}
.sb-pair input[type=color]{width:34px;height:30px;padding:0;border:1px solid var(--line);border-radius:var(--r-s);background:none}
.sb-pair .field{width:110px;font-family:var(--mono)}
.sb-ratio{font:510 var(--fs-s) var(--mono);color:var(--muted)}
.sb-ratio.ok{color:var(--ok-ink)}
.sb-ratio.bad{color:var(--bad-ink);font-weight:590}
.sb-row{display:flex;flex-direction:column;gap:4px}
.sb-row label{font-size:var(--fs-s);color:var(--ink2)}
.sb-file{display:grid;grid-template-columns:80px 1fr auto;gap:4px 8px;align-items:center}
.sb-file code{font-size:var(--fs-s);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sb-file .f-hint{grid-column:1/-1}
.sb-check{display:flex;gap:8px;align-items:center;font-size:var(--fs-m)}
.sb-preview{display:flex;flex-direction:column;gap:10px;min-width:0;position:sticky;top:12px}
.sb-sheet{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);overflow:hidden}
.sb-sheet img{display:block;width:100%;height:auto}
.sb-deck{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}
.sb-deck h3{margin:0;font-size:var(--fs-m);font-weight:590;display:flex;gap:8px;align-items:center}
.sb-problems{margin:0;padding:10px 14px;border:1px solid var(--bad-line);border-radius:var(--r-m);background:var(--bad-bg);color:var(--bad-ink);font-size:var(--fs-s)}
.sb-problems li{margin:2px 0}
.sb-eds{margin:0;padding-left:18px;font-size:var(--fs-s);color:var(--ink2)}
@media (max-width:900px){.sb-grid{grid-template-columns:1fr}.sb-preview{position:static}}
`;
