// upstream: t3code apps/web/src/components/composerCodeBlockHighlight.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * Colors the code blocks in the message box with the transcript's one
 * highlighter. Its theme's colors are CSS variables the tokens set, so
 * light and dark need no repaint here, unlike T3's per-theme cache.
 */
import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { highlighterLanguageOf } from '../../markdown/code-block.logic.ts';
import { CODE_THEME, getSyntaxHighlighterPromise, type SyntaxHighlighter } from '../../markdown/syntax-highlighting.ts';
import { languageOfInfoString } from '../code-languages.ts';

interface HighlightedBlock {
  readonly decorations: ReadonlyArray<{ from: number; to: number; color: string }>;
}

const highlightKey = new PluginKey<DecorationSet>('composerCodeBlockHighlight');

// Tokenizing larger fences can stall the main thread.
const MAX_HIGHLIGHTED_CODE_BLOCK_LENGTH = 20_000;
// Keep mapped colors while typing in long fences, then refresh after a pause.
const DEFERRED_HIGHLIGHT_CODE_BLOCK_LENGTH = 2_000;
const DEFERRED_HIGHLIGHT_DELAY_MS = 300;

const shouldHighlight = (code: string): boolean => code.length <= MAX_HIGHLIGHTED_CODE_BLOCK_LENGTH;
const signatureOf = (node: ProseMirrorNode): string => `${String(node.attrs['language'] ?? '')}\u0000${node.textContent}`;

/** Code blocks are always top-level; avoid walking the whole draft per keystroke. */
function collectCodeBlocks(state: EditorState): Array<{ node: ProseMirrorNode; pos: number }> {
  const blocks: Array<{ node: ProseMirrorNode; pos: number }> = [];
  state.doc.forEach((node, pos) => {
    if (node.type.name === 'codeBlock') blocks.push({ node, pos });
  });
  return blocks;
}

function tokenizeBlock(highlighter: SyntaxHighlighter, code: string, language: string): HighlightedBlock['decorations'] {
  let tokens;
  try {
    tokens = highlighter.codeToTokens(code, { lang: language, theme: CODE_THEME }).tokens;
  } catch {
    return [];
  }
  const decorations: Array<{ from: number; to: number; color: string }> = [];
  let offset = 0;
  for (const [lineIndex, line] of tokens.entries()) {
    // The separator between lines, which Shiki drops; CRLF is two characters.
    if (lineIndex > 0) offset += code.startsWith('\r\n', offset) ? 2 : 1;
    for (const token of line) {
      if (token.color && token.content.trim()) decorations.push({ from: offset, to: offset + token.content.length, color: token.color });
      offset += token.content.length;
    }
  }
  return decorations;
}

// Keep the color available when clipping mapped decorations to a fence.
const colorDecoration = (from: number, to: number, color: string): Decoration => Decoration.inline(from, to, { style: `color:${color}` }, { color });

function buildDecorations(state: EditorState, cache: Map<string, HighlightedBlock>, previous: DecorationSet): DecorationSet {
  const decorations: Decoration[] = [];
  for (const { node, pos } of collectCodeBlocks(state)) {
    if (!shouldHighlight(node.textContent)) continue;
    const start = pos + 1;
    const highlighted = cache.get(signatureOf(node));
    if (!highlighted) {
      // A mapped token can span split fences and the paragraph between them.
      const end = start + node.content.size;
      for (const decoration of previous.find(start, end)) {
        if (decoration.from >= start && decoration.to <= end) {
          decorations.push(decoration);
          continue;
        }
        const from = Math.max(decoration.from, start);
        const to = Math.min(decoration.to, end);
        if (from < to) decorations.push(colorDecoration(from, to, String((decoration.spec as { color?: string }).color)));
      }
      continue;
    }
    // Token offsets index the block's text, which matches document positions only while a code block holds one unmarked text node.
    if (node.content.size !== node.textContent.length) continue;
    for (const d of highlighted.decorations) decorations.push(colorDecoration(start + d.from, start + d.to, d.color));
  }
  return DecorationSet.create(state.doc, decorations);
}

export const ComposerCodeBlockHighlightExtension = Extension.create({
  name: 'composerCodeBlockHighlight',
  addProseMirrorPlugins() {
    // Pruned to the live blocks on every scan, so the cache is bounded by the document.
    const cache = new Map<string, HighlightedBlock>();
    let live = new Set<string>();
    return [
      new Plugin<DecorationSet>({
        key: highlightKey,
        state: {
          // A swapped-in draft may hold fences already cached, which no tokenization repaints.
          init: (_config, state) => buildDecorations(state, cache, DecorationSet.empty),
          apply(transaction, value, _old, next) {
            const mapped = value.map(transaction.mapping, transaction.doc);
            if (!transaction.docChanged && !transaction.getMeta(highlightKey)) return mapped;
            return buildDecorations(next, cache, mapped);
          },
        },
        props: {
          decorations: (state) => highlightKey.getState(state),
        },
        view(view) {
          let disposed = false;
          let scannedDoc: ProseMirrorNode | null = null;
          let deferred: ReturnType<typeof setTimeout> | undefined;
          // Repaint dispatches and selection changes must not restart the debounce.
          const refresh = (deferLong: boolean) => {
            if (view.state.doc === scannedDoc) return;
            clearTimeout(deferred);
            scannedDoc = view.state.doc;
            const blocks = collectCodeBlocks(view.state);
            const signatures = new Set(blocks.map(({ node }) => signatureOf(node)));
            live = signatures;
            for (const signature of cache.keys()) if (!live.has(signature)) cache.delete(signature);
            const missing = blocks.filter(({ node }) => shouldHighlight(node.textContent) && !cache.has(signatureOf(node)));
            const pending = deferLong ? missing.filter(({ node }) => node.textContent.length <= DEFERRED_HIGHLIGHT_CODE_BLOCK_LENGTH) : missing;
            if (pending.length < missing.length) {
              deferred = setTimeout(() => {
                scannedDoc = null;
                refresh(false);
              }, DEFERRED_HIGHLIGHT_DELAY_MS);
            }
            if (pending.length === 0) return;
            void Promise.allSettled(
              pending.map(async ({ node }) => {
                // Stored info includes metadata after the language; Shiki needs only the name.
                const language = highlighterLanguageOf(languageOfInfoString(String(node.attrs['language'] ?? '')) || 'text');
                const signature = signatureOf(node);
                // A failure is cached as plain text, which clears retained colors.
                const highlighter = await getSyntaxHighlighterPromise(language).catch(() => null);
                // An older request must not bypass the debounce if its text returns.
                if (disposed || live !== signatures || cache.has(signature)) return;
                cache.set(signature, { decorations: highlighter ? tokenizeBlock(highlighter, node.textContent, language) : [] });
              }),
            ).then(() => {
              if (!disposed && live === signatures) view.dispatch(view.state.tr.setMeta(highlightKey, true));
            });
          };
          refresh(false);
          return {
            update: () => refresh(true),
            destroy() {
              disposed = true;
              clearTimeout(deferred);
            },
          };
        },
      }),
    ];
  },
});
