/**
 * The notes beside a document (VAN-5017), as the viewer knows them: the
 * document's notes, the view shown, the boxes a new one would point at, and what
 * the diagram can do for them (pick boxes, light a note's boxes). The app
 * around the viewer draws them on an element of its own, the same way it
 * draws every page's notes; the viewer only says what changed.
 */
import type { NoteRow } from '../../hub/src/web/notes-model.ts';
import type { ViewerContext } from './bundle.ts';
import type { Picker } from './pick.ts';

/** A box by its id, and the name it has on the stage. */
export interface Pointed {
  readonly id: string;
  readonly name: string;
}

export interface NotesState {
  readonly view: string;
  /** Every view the document has now. */
  readonly views: readonly string[];
  /** The box selected. */
  readonly node?: string;
  /** What the reader looks at, in words. */
  readonly noun: 'diagram' | 'page' | 'deck';
  /** The routes its notes are written to. */
  readonly api: string;
  /** Every note of the document, whichever view it is on. */
  readonly rows: readonly NoteRow[];
  /** The reader may accept a change a note proposes. */
  readonly canEdit: boolean;
  /** The boxes a new note points at: the picked ones, else the selected one. */
  readonly about: readonly Pointed[];
  readonly picked: boolean;
  readonly picking: boolean;
  readonly nameOf: (box: string) => string;
}

export interface NotesActs {
  /** Starts or stops picking boxes on the diagram. */
  readonly pick: () => void;
  readonly unpick: (box: string) => void;
  /** Lights a note's boxes while the reader rests on it; none goes back to the pick. */
  readonly peek: (boxes: readonly string[] | undefined) => void;
  /** A new note landed: the next one points at nothing picked. */
  readonly posted: () => void;
  /** Reads the notes again, after a write. */
  readonly again: () => Promise<void>;
}

/** The app's side: the element it draws on, and its ear. */
export interface NotesHost {
  readonly el: HTMLElement;
  readonly changed: (state: NotesState, acts: NotesActs) => void;
}

export class NotesFeed {
  private rows: readonly NoteRow[] = [];
  private ctx: ViewerContext | undefined;
  private readonly acts: NotesActs;

  constructor(
    private readonly host: NotesHost,
    private readonly api: string,
    private readonly canEdit: boolean,
    private readonly views: () => readonly string[],
    private readonly picker: Picker,
    again: () => Promise<void>,
  ) {
    this.acts = { pick: () => picker.toggle(), unpick: (id) => picker.remove(id), peek: (ids) => picker.peek(ids), posted: () => picker.clear(), again };
  }

  set(rows: readonly NoteRow[]): void {
    this.rows = rows;
    this.say();
  }

  show(ctx: ViewerContext): void {
    this.ctx = ctx;
    this.say();
  }

  /** Tells the app what stands now. */
  say(): void {
    const { view, node, drawn } = this.ctx ?? {};
    if (!view) return;
    const nameOf = (id: string): string => drawn?.boxes.find((b) => b.id === id)?.name ?? id;
    const about = this.picker.ids.length ? this.picker.ids : node ? [node.id] : [];
    this.host.changed(
      {
        view: view.id,
        views: this.views(),
        ...(node ? { node: node.id } : {}),
        noun: view.kind === 'doc' ? 'page' : view.kind === 'deck' ? 'deck' : 'diagram',
        api: this.api,
        rows: this.rows,
        canEdit: this.canEdit,
        about: about.map((id) => ({ id, name: nameOf(id) })),
        picked: this.picker.ids.length > 0,
        picking: this.picker.active,
        nameOf,
      },
      this.acts,
    );
  }
}
