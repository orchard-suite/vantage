/**
 * The notes beside a diagram, a page, or a deck (VAN-5017), in the viewer's
 * panel: the notes every page draws, with the boxes each one points at.
 * Resting on a note lights its boxes, and a new note points at the boxes
 * the reader picked, or at the one they selected.
 */
import { useMemo } from 'react';
import type { NoteRow, NotesModel } from '../../../hub/src/web/notes-model.ts';
import type { NotesActs, NotesState } from '../../../viewer/src/notes.ts';
import { lit } from '../frame/comments/lit.ts';
import { bare } from '../frame/comments/model.ts';
import { goneHere } from '../frame/comments/shared-marks.tsx';
import { useAwaitSprout, useSayNotes } from '../frame/comments/shared.ts';
import { Notes, sceneOf, useSince, type SceneAround } from '../kit/notes.tsx';
import { here } from '../lib/router.ts';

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
  const page = bare(here());
  // A note whose view is gone, or that is on the document as a whole, stands on every view.
  const lost = (r: NoteRow): boolean => !!r.view && s.views.length > 0 && !s.views.includes(r.view);
  const onNode = (r: NoteRow): number => Number(!!s.node && !!r.targets?.includes(s.node));
  const rows = useMemo(() => [...s.rows.filter((r) => r.view === s.view).sort((a, b) => onNode(b) - onNode(a)), ...s.rows.filter((r) => !r.view || lost(r))], [s.rows, s.view, s.views, s.node]);
  const m: NotesModel = { port: 'comments', api: s.api, rows, write: { as: 'note', reach: `People who follow this ${s.noun} hear about it. Write @ to name someone.` }, ...(s.canEdit ? { canEdit: true } : {}) };
  const around: SceneAround = {
    after: acts.again,
    extra: { view: s.view, targets: s.about.map((b) => b.id) },
    about: (r) => (r.targets?.length ? `About ${r.part?.words ?? r.targets.map(s.nameOf).join(', ')}` : undefined),
    part: (r) => ({ gone: lost(r) || goneHere(r, s.view), show: r.part && !lost(r) ? () => lit.set({ key: r.id, page }) : undefined }),
    // A line is drawn by no box, so it lights as its mark does. A slide or a passage would pull the page to it, so that waits for a press.
    peek: (r) => {
      if (r?.part?.on.kind === 'line') lit.set({ key: r.id, page });
      else if (!r && s.rows.some((x) => x.id === lit.get()?.key && x.part?.on.kind === 'line')) lit.set(null);
      acts.peek(r?.targets);
    },
    link: (r) => `${location.origin}${location.pathname}${location.search}#${encodeURIComponent(r.view && !lost(r) ? r.view : s.view)}?note=${encodeURIComponent(r.id)}`,
  };
  useAwaitSprout(s.rows, acts.again);
  useSayNotes(s.rows, sceneOf(m, around), `${page} ${s.view}`);
  return <Notes m={m} since={seen} about={{ on: s.picking || s.about.length > 0, el: <About at={at} /> }} onDone={acts.posted} scene={around} />;
}
