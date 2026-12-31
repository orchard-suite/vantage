/**
 * The notes beside a diagram, a page, or a deck (VAN-5017), in the viewer's
 * panel: the notes every page draws, with the boxes each one points at.
 * Resting on a note lights its boxes, and a new note points at the boxes
 * the reader picked, or at the one they selected.
 */
import type { NotesActs, NotesState } from '../../../viewer/src/notes.ts';
import { Notes, useSince } from '../kit/notes.tsx';

/** What the viewer shows now, and what it can do for a note. */
export interface Beside {
  readonly state: NotesState;
  readonly acts: NotesActs;
}

function About({ at: { state: s, acts } }: { readonly at: Beside }) {
  return (
    <div className="nt-about">
      <span>{s.about.length ? 'About' : `About the whole ${s.noun}`}</span>
      {s.about.map((b) => (
        <span key={b.id} className="v-chip">
          {b.name}
          {s.picked ? (
            <>
              {' '}
              <button type="button" className="v-chip-x" aria-label={`Stop pointing at ${b.name}`} onClick={() => acts.unpick(b.id)}>
                ×
              </button>
            </>
          ) : null}
        </span>
      ))}
      <button type="button" className="oi-link" aria-pressed={s.picking} onClick={acts.pick}>
        {s.picking ? 'Done picking' : 'Pick boxes'}
      </button>
      {s.picking ? <span>Click boxes on the diagram to add or remove them. A click in empty space adds the nearest box.</span> : null}
    </div>
  );
}

export function DocNotes({ at, since }: { readonly at: Beside; readonly since: string | undefined }) {
  const { state: s, acts } = at;
  const seen = useSince(s.api, since);
  return (
    <Notes
      m={{ port: 'comments', api: s.api, rows: s.rows, write: { as: 'note', reach: `People who follow this ${s.noun} hear about it. Write @ to name someone.` } }}
      since={seen}
      about={{ on: s.picking || s.about.length > 0, el: <About at={at} /> }}
      onDone={acts.posted}
      scene={{
        after: acts.again,
        extra: { view: s.view, targets: s.about.map((b) => b.id) },
        about: (r) => (r.targets?.length ? `About ${r.targets.map(s.nameOf).join(', ')}` : undefined),
        peek: (r) => acts.peek(r?.targets),
        link: (r) => `${location.origin}${location.pathname}${location.search}#${encodeURIComponent(r.view ?? s.view)}?note=${encodeURIComponent(r.id)}`,
      }}
    />
  );
}
