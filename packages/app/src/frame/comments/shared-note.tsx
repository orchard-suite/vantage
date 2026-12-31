/** A note of the page (VAN-5017), opened where its mark was pressed: the row the page's own section draws, with everything it can do. */
import type { NoteRow } from '../../../../hub/src/web/notes-model.ts';
import { NoteItem } from '../../kit/note-row.tsx';
import { useNotesHere } from './shared.ts';

export function SharedNote({ r }: { readonly r: NoteRow }) {
  const { scene } = useNotesHere();
  if (!scene) return null;
  const gone = scene.part?.(r)?.gone ?? false;
  const { part: _, ...rest } = r;
  // The section still holds the row, so this one stands under a place of its own, and its link is to the row there. It opens beside its part, so it quotes that only once the words are gone.
  return (
    <div className="nt nt-pop" data-comment-talk="" data-thread={r.id}>
      <ul>
        <NoteItem r={{ ...(gone ? r : rest), anchor: `over-${r.anchor}` }} scene={{ ...scene, link: () => scene.link(r), part: () => ({ gone }), peek: () => undefined }} fresh={false} start />
      </ul>
    </div>
  );
}

/** How many words were said in a note: its first and each answer, not the act that settled it. */
export const saidIn = (r: NoteRow): number => r.said.filter((s) => s.did !== 'settled').length;

/** What a mark says of its note: whose it is, how much was said, and that a change waits in it. */
export function markSays(r: NoteRow): string {
  const n = saidIn(r);
  return `${n === 1 ? 'Note' : `Note with ${n - 1} ${n === 2 ? 'reply' : 'replies'}`} from ${r.said[0]!.writer.name === 'You' ? 'you' : r.said[0]!.writer.name}${proposes(r) ? ', with a proposed edit' : ''}`;
}

/** A change in it waits for somebody's yes. */
export const proposes = (r: NoteRow): boolean => r.said.some((s) => s.proposes?.state === 'open');
