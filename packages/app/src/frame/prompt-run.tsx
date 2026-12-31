/**
 * What the buttons on a prompt do, on any page and in any chat: copy its
 * words, copy a link to it, or open the picker that sends it to Sprout
 * (doc-prompt.ts draws the block). One listener serves every block, however
 * its page is drawn. A page never sends a prompt: the reader presses, reads
 * it whole, and picks. A link to a prompt brings it into view and lights it,
 * and does nothing else.
 */
import { useEffect, useRef, useState } from 'react';
import { visibleText } from '../../../render/src/doc-prompt.ts';
import { withoutBlanks } from '../../../render/src/prompt-blanks.ts';
import { writeTextToClipboard } from '../chat/lib/use-copy.ts';
import type { FrameModel } from '../lib/frame.ts';
import { navigate } from '../lib/router.ts';
import { SPROUT_PAGE } from '../../../hub/src/sprout/contract.ts';
import type { PageAt } from './dock.tsx';
import { dock } from './dock-store.ts';
import { lightRange, pageRefOf, pageRoot } from '@orchard-suite/ui/sprout';
import { PromptPicker, type PressedPrompt } from './prompt-picker.tsx';

/** The query of an address that leads to one prompt of the page. */
const AT = 'prompt';
/** How long a page still drawing is watched for the prompt its address names. */
const WATCH_MS = 8000;

/** What a reader may do with a prompt here: send it, or only copy it, as where Sprout is off or an admin views as them. */
export const promptMode = (frame: Pick<FrameModel, 'sprout' | 'user'>): 'run' | 'copy' => (frame.sprout.configured && !frame.user.viewing ? 'run' : 'copy');

/** The prompt as its page writes it, read back from what the reader sees: words are words, and a blank's mark is that blank. */
function wordsOf(el: Element): string {
  let out = '';
  let text = '';
  const flush = (): void => {
    out += withoutBlanks(text);
    text = '';
  };
  const walk = (node: Node): void => {
    const raw = node instanceof Element ? node.getAttribute('data-blank') : null;
    if (raw !== null) {
      flush();
      out += raw;
    } else if (node.nodeType === Node.TEXT_NODE) text += node.nodeValue ?? '';
    else node.childNodes.forEach(walk);
  };
  walk(el);
  flush();
  return visibleText(out).trim();
}

const readPrompt = (block: Element): PressedPrompt => {
  const title = visibleText(block.querySelector('.v-prompt-t:not(.plain) span')?.textContent ?? '').trim();
  const words = block.querySelector('.v-prompt-w');
  return { ...(title ? { title } : {}), words: words ? wordsOf(words) : '' };
};

/** A prompt's name in an address: its title's words, or its own first ones, as they read. */
const slugOf = (p: PressedPrompt, reads: string): string =>
  (p.title ?? reads.split(/\s+/).slice(0, 8).join(' '))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || AT;

/** The page's prompts, each by the name its address gives it; a name used before takes its number. */
export function promptNames(root: ParentNode): Map<string, Element> {
  const out = new Map<string, Element>();
  for (const block of root.querySelectorAll('.v-prompt')) {
    const slug = slugOf(readPrompt(block), visibleText(block.querySelector('.v-prompt-w')?.textContent ?? '').trim());
    let name = slug;
    for (let n = 2; out.has(name); n++) name = `${slug}~${n}`;
    out.set(name, block);
  }
  return out;
}

/** The address that leads to this prompt of the page shown. */
export function promptAddress(block: Element, root: ParentNode, from: string): string | undefined {
  const name = [...promptNames(root)].find(([, b]) => b === block)?.[0];
  if (name === undefined) return undefined;
  const url = new URL(from);
  url.searchParams.set(AT, name);
  return url.href;
}

/** Brings the prompt an address names into view once its page has drawn it. */
function useReveal(page: PageAt | undefined, loading: boolean, say: (words: string) => void): void {
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const name = new URLSearchParams(location.search).get(AT);
    if (!name) shown.current = null;
    const root = pageRoot();
    if (!name || !page || loading || !root || shown.current === page.href) return;
    const show = (): boolean => {
      const block = promptNames(root).get(name);
      const words = block?.querySelector('.v-prompt-w');
      if (!words) return false;
      shown.current = page.href;
      const range = document.createRange();
      range.selectNodeContents(words);
      lightRange(range);
      return true;
    };
    if (show()) return;
    // A document draws its page a moment after the app does.
    const watch = new MutationObserver(() => {
      if (show()) stop();
    });
    const late = setTimeout(() => {
      shown.current = page.href;
      stop();
      say('That prompt is not on this page now.');
    }, WATCH_MS);
    const stop = (): void => {
      watch.disconnect();
      clearTimeout(late);
    };
    watch.observe(root, { childList: true, subtree: true });
    return stop;
  }, [page, loading, say]);
}

/** `docks` is whether the dock stands beside this page; on Sprout's own page a new chat opens as the page. */
export function PromptRuns({ frame, page, space, docks, loading, say }: { readonly frame: FrameModel; readonly page: PageAt | undefined; readonly space: string | undefined; readonly docks: boolean; readonly loading: boolean; readonly say: (words: string) => void }) {
  const [pressed, setPressed] = useState<PressedPrompt | null>(null);
  const run = promptMode(frame) === 'run';
  const now = useRef({ page, docks });
  now.current = { page, docks };
  useReveal(page, loading, say);

  useEffect(() => {
    const copy = (text: string, done: string): void => void writeTextToClipboard(text).then(() => say(done), (err: unknown) => say(err instanceof Error ? err.message : 'The browser did not let this copy.'));
    const press = (e: MouseEvent): void => {
      const button = e.target instanceof Element ? e.target.closest('[data-prompt]') : null;
      const block = button?.closest('.v-prompt');
      if (!button || !block) return;
      // The block's press is its own: what holds the page, such as words that open to edit, never hears it.
      e.preventDefault();
      e.stopPropagation();
      const prompt = readPrompt(block);
      const root = pageRoot();
      const act = button.getAttribute('data-prompt');
      if (act === 'copy') copy(prompt.words, 'Prompt copied');
      else if (act === 'link') {
        const href = root ? promptAddress(block, root, location.href) : undefined;
        if (href) copy(href, 'Link to this prompt copied');
      } else if (act === 'open' && run && prompt.words) {
        const at = now.current.page;
        setPressed({ ...prompt, ...(at && now.current.docks && root?.contains(block) ? { page: pageRefOf(at.href, at.title, at.decl, '') } : {}) });
      }
    };
    document.addEventListener('click', press, { capture: true });
    return () => document.removeEventListener('click', press, { capture: true });
  }, [run, say]);

  if (!pressed) return null;
  return (
    <PromptPicker
      prompt={pressed}
      frame={frame}
      space={space}
      onClose={() => setPressed(null)}
      onStarted={(id) => {
        setPressed(null);
        if (now.current.docks) dock.open(id);
        else navigate(`${SPROUT_PAGE}/${encodeURIComponent(id)}`);
      }}
    />
  );
}
