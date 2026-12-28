/**
 * What a new chat offers to start from (VAN-5095): a line on what Sprout
 * brings, and a few things to ask. Pressing one puts its words in the
 * message box, where the person may change them; nothing is sent. The host
 * says which to offer: the pane in Outlook does, by the email that is open.
 */
import { Icon } from '../../kit/icon.tsx';
import { useComposerDraft, type DraftStore } from '../composer/draft-store.ts';
import { cn } from '../ui/cn.ts';

export interface Starter {
  /** Its name in the count of presses, never its words. */
  readonly id: string;
  readonly title: string;
  /** What the person gets, in one short line. */
  readonly gives: string;
  /** The words it puts in the box. */
  readonly prompt: string;
}

export interface Starters {
  readonly headline: string;
  /** What Sprout reads for this person. */
  readonly reads: string;
  /** The subject of the email the starters are about, when one is open. */
  readonly about?: string | undefined;
  readonly rows: readonly Starter[];
  /** A person pressed one. */
  readonly onPick?: ((id: string) => void) | undefined;
}

/** The box's words with a starter's: they take the place of another starter's, and follow words the person typed. */
export function withStarter(words: string, picked: Starter, rows: readonly Starter[]): string {
  const held = words.trimEnd();
  const before = rows.find((r) => held.endsWith(r.prompt));
  const own = (before ? held.slice(0, -before.prompt.length) : held).trimEnd();
  return own ? `${own}\n\n${picked.prompt}` : picked.prompt;
}

export function StartersCard({ starters, draftKey, drafts, onPicked }: { readonly starters: Starters; readonly draftKey: string; readonly drafts: DraftStore; readonly onPicked: () => void }) {
  const words = useComposerDraft(draftKey, drafts).prompt.trimEnd();
  const pick = (r: Starter): void => {
    drafts.setPrompt(draftKey, withStarter(drafts.read(draftKey).prompt, r, starters.rows));
    starters.onPick?.(r.id);
    onPicked();
  };
  return (
    <section aria-label="Ideas to start from">
      <h1 className="m-0 whitespace-pre-line px-1 font-sans text-2xl leading-tight font-semibold tracking-tight text-ink">{starters.headline}</h1>
      <p className="mx-0 mt-1.5 mb-3.5 px-1 text-m text-muted">{starters.reads}</p>
      <div className="overflow-hidden rounded-l border border-line2">
        {starters.about ? (
          <p className="m-0 flex items-center gap-2 border-b border-line px-3 py-2 text-s text-muted">
            <Icon name="mail" size={14} className="shrink-0" />
            <span className="truncate">{starters.about}</span>
          </p>
        ) : null}
        <ul className="m-0 list-none p-0">
          {starters.rows.map((r) => {
            const on = words.endsWith(r.prompt);
            return (
              <li key={r.id} className="border-t border-line first:border-t-0">
                <button type="button" aria-pressed={on} onClick={() => pick(r)} className={cn('block w-full cursor-pointer border-0 bg-transparent px-3 py-2 text-left font-sans hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent', on && 'bg-hover')}>
                  <span className="block text-l font-semibold text-ink">{r.title}</span>
                  <span className="block text-m text-muted">{r.gives}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
