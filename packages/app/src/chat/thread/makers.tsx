/**
 * What a new chat names under its empty message box (ORC-0069 point 11):
 * the things the person may have made, each by the name of what it makes.
 * Pressing one puts words in the box, for the person to finish; nothing is
 * sent or started. They show only where the chat is Sprout's own, which can
 * hand work on.
 */
import { useState } from 'react';
import type { SproutHosts, SproutPlace } from '../../../../hub/src/sprout/contract.ts';
import { useComposerDraft, type DraftStore } from '../composer/draft-store.ts';
import { Button } from '../ui/button.tsx';
import { withStarter, type Starter } from './starters.tsx';

/** How many show before the rest are asked for. */
const SHOWN = 5;

const lower = (s: string): string => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** The things a new chat in this place can have made, as words to start from. */
export function makersOf(hosts: Pick<SproutHosts, 'templates'>, at: SproutPlace): Starter[] {
  const own = hosts.templates?.find((t) => t.sprout);
  if (!own || at.template !== own.name) return [];
  return hosts.templates!.filter((t) => !t.sprout).map((t) => ({ id: t.name, title: t.title, gives: '', prompt: `Can you do this for me: ${lower(t.title)}? It is about ` }));
}

export function MakersLine({ makers, draftKey, drafts, onPicked }: { readonly makers: readonly Starter[]; readonly draftKey: string; readonly drafts: DraftStore; readonly onPicked: () => void }) {
  const [all, setAll] = useState(false);
  const empty = useComposerDraft(draftKey, drafts).prompt.trim();
  // Words of the person's own take the line's place; a starter's words may still be swapped for another's.
  if (!makers.length || (empty && !makers.some((m) => empty === m.prompt.trim()))) return null;
  const shown = all ? makers : makers.slice(0, SHOWN);
  return (
    <div role="group" aria-label="Things you can have made" className="flex flex-wrap items-center justify-center gap-1.5 px-1 pt-3">
      <span className="text-muted text-s">Have something made:</span>
      {shown.map((m) => (
        <Button
          key={m.id}
          size="sm-pill"
          variant="outline"
          onClick={() => {
            drafts.setPrompt(draftKey, withStarter(drafts.read(draftKey).prompt, m, makers));
            onPicked();
          }}
        >
          {m.title}
        </Button>
      ))}
      {makers.length > shown.length ? (
        <Button size="sm-pill" variant="ghost-muted" onClick={() => setAll(true)}>
          {makers.length - shown.length} more
        </Button>
      ) : null}
    </div>
  );
}
