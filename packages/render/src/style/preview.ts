/**
 * A style's draft as its stewards see it in the builder (VAN-3034): how
 * each color reads on the canvas, a sample deck with every layout drawn in
 * it, and the real decks that follow the style drawn in it too, each with
 * the slides that would no longer fit. Nothing here saves; the builder
 * saves the same YAML an agent patches.
 */
import { componentPairs, contrast, loadModelFromText, STYLE_CONTRAST, type Model, type ResolvedDeckView } from '@vantage/model';
import type { DeckResources } from '../hrefs.ts';
import { MapAssetSource } from '../hrefs.ts';
import { deckDiagnostics, drawDeck } from '../deck/deck.ts';
import { deckSheet } from '../deck/draw.ts';
import type { HeldStyle, StyleSource } from './style.ts';

/** How one color reads on its canvas, against what it needs. */
export interface ContrastLine {
  readonly name: string;
  readonly ratio: number;
  readonly needs: number;
  readonly ok: boolean;
}

/** A deck that follows the style, drawn in the draft. */
export interface FollowingDeck {
  readonly address: string;
  readonly model: Model;
  readonly resources: DeckResources;
}

export interface StylePreview {
  /** What is wrong with the draft itself: colors that do not read, files it lacks. */
  readonly problems: readonly string[];
  readonly contrast: readonly ContrastLine[];
  /** A contact sheet of the sample deck: every layout, drawn in the draft. */
  readonly sample: string;
  readonly decks: readonly { readonly address: string; readonly slides: number; readonly problems: readonly string[]; readonly sheet: string }[];
}

/** The most slides of each following deck the preview draws; every slide is still measured. */
export const PREVIEW_SLIDES = 6;

/** A sample deck with every layout, so a steward sees the whole style on one sheet. */
const SAMPLE = `title: Sample
nodes:
  - { id: web, name: Web app }
  - { id: api, name: Orders API }
  - { id: db, name: Orders store }
views:
  - id: path
    title: The request path
    relations:
      - { from: web, to: api, label: places orders }
      - { from: api, to: db, label: writes }
  - id: sample
    kind: deck
    title: Sample deck
    style: draft
    text: |
      ## A title that says what the deck decides

      One line under it, and the date.

      ## A section

      ## A statement

      One idea, said large enough to read across the room.

      ## A list

      1. The first step, numbered
      2. The second step
      - A point that matters
        - A detail under it

      ## A point to remember

      - What changed, in a line
      - Why it matters, in a line

      > The one thing to take away.

      ## Two columns

      ### Before
      What we had, in a sentence.

      ### After
      What we have now, in a sentence.

      ## A view

      ![](view:path)

      ## A picture

      ![A screenshot](assets/screen.png)

      ## Numbers

      \`\`\`stats
      - { value: 4, label: services an order passes through }
      - { value: 99.9, unit: "%", label: paid on the first try }
      - { value: 12, label: releases a month }
      \`\`\`

      ## A chart

      \`\`\`chart
      type: bars
      rows:
        - { month: Jan, orders: 820 }
        - { month: Feb, orders: 940 }
        - { month: Mar, orders: 1310 }
        - { month: Apr, orders: 1200 }
      \`\`\`

      ## A table

      | Change | Why | When |
      |---|---|---|
      | Move the cache | Both APIs share it | April |
      | Retry payments | Fewer failures | May |

      ## A quote

      > Every order should feel instant.

      The first design note
`;

/** A source that answers the draft for its own address and every other style as published. */
export function draftSource(ref: string, draft: HeldStyle, published: StyleSource | undefined): StyleSource {
  return { ...(published?.fallback !== undefined ? { fallback: published.fallback } : {}), get: (r) => (r === ref || r === 'draft' ? draft : published?.get(r)) };
}

/** The draft drawn: its contrast, a sample of every layout, and each following deck with what would not fit. */
export function previewStyle(ref: string, draft: HeldStyle, published: StyleSource | undefined, decks: readonly FollowingDeck[]): StylePreview {
  const styles = draftSource(ref, draft, published);
  const style = draft.model.style;
  const lines: ContrastLine[] = [];
  for (const [key, c] of [['', style?.colors], ['dark ', style?.dark]] as const) {
    if (!c) continue;
    for (const [part, needs] of Object.entries(STYLE_CONTRAST) as [keyof typeof STYLE_CONTRAST, number][]) {
      const ratio = Math.round(contrast(c[part], c.canvas) * 100) / 100;
      lines.push({ name: `${key}${part} on ${key}canvas`, ratio, needs, ok: ratio >= needs });
    }
    for (const pair of style?.components ? componentPairs(style.components, c) : []) {
      const ratio = Math.round(contrast(pair.ink, pair.on) * 100) / 100;
      lines.push({ name: `${key}${pair.name}`, ratio, needs: pair.needs, ok: ratio >= pair.needs });
    }
  }
  const problems = draft.model.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message);
  const sampleModel = loadModelFromText(SAMPLE).model!;
  const sampleView = sampleModel.views.find((v) => v.id === 'sample') as ResolvedDeckView;
  const drawn = drawDeck(sampleModel, sampleView, { assets: new MapAssetSource({}), styles });
  const said = [...problems, ...(drawn?.styleProblems.map((p) => p.message) ?? [])];
  const sample = drawn ? deckSheet(drawn.slides.map((s, i) => ({ svg: s.svg, caption: `${i + 1}. ${s.layout}` })), drawn.theme, drawn.style?.fontCss ?? '').svg : '';
  return {
    problems: [...new Set(said)],
    contrast: lines,
    sample,
    decks: decks.map((d) => {
      const res: DeckResources = { ...d.resources, styles };
      const out: string[] = [];
      let slides = 0;
      let sheet = '';
      for (const v of d.model.views) {
        if (v.kind !== 'deck') continue;
        const deck = drawDeck(d.model, v, res);
        if (!deck) continue;
        slides += deck.slides.length;
        if (!sheet) sheet = deckSheet(deck.slides.slice(0, PREVIEW_SLIDES).map((s, i) => ({ svg: s.svg, caption: `${i + 1}. ${s.id}` })), deck.theme, deck.style?.fontCss ?? '').svg;
      }
      for (const p of deckDiagnostics(d.model, res)) if (/^(slide|style)-/.test(p.code)) out.push(p.message);
      return { address: d.address, slides, problems: out, sheet };
    }),
  };
}
