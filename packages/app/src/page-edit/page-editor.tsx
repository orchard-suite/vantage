/**
 * A page edited as rich text where it is read (VAN-3046). It reads and
 * writes the page's one text, its Markdown: a block nobody touched goes
 * back as it was, and a save that meets someone else's is merged, or comes
 * back with both sides of each place to pick from.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import type { Node } from '@tiptap/pm/model';
import { EditorContent, useEditor } from '@tiptap/react';
import type { MergePart, PageSave, PageText } from '../../../hub/src/documents/page-edit.ts';
import type { PageEditing } from '../../../viewer/src/page-edit.ts';
import { Alert } from '../kit/alert.tsx';
import { useActs } from '../lib/acts.tsx';
import { get, send } from '../lib/api.ts';
import { said } from '../views/file-parts.tsx';
import { pageDoc, pageExtensions } from './extensions.ts';
import { Places } from './places.tsx';
import type { Shape } from './read.ts';
import { Toolbar } from './toolbar.tsx';
import { stuckBlock, writePage } from './write.ts';

const at = (p: PageEditing): string => `/api/v1/documents/${encodeURIComponent(p.document)}/page/${encodeURIComponent(p.view)}`;

/** The page as the editor opens it. A page that opens with its own title says it once, over the editor, so that heading is kept out of the text and goes back where it was. */
function openPage(markdown: string, title: string) {
  const { page, doc } = pageDoc(markdown);
  const blocks = (doc.content ?? []) as readonly Shape[];
  const first = blocks[0];
  const words = (first?.content ?? []).map((c) => c.text ?? '').join('');
  const lead = first?.type === 'heading' && first.attrs?.['level'] === 1 && words.trim().toLowerCase() === title.trim().toLowerCase() ? [first] : [];
  const rest = blocks.slice(lead.length);
  return { page, lead, doc: { ...doc, content: rest.length ? rest : [{ type: 'paragraph' }] } };
}

/** Whether a page holds what it was opened with. The empty line the editor keeps under a last list or table, to type on, is no change. */
function sameWords(was: Node, now: Node): boolean {
  const spare = now.childCount === was.childCount + 1 && now.lastChild?.type.name === 'paragraph' && now.lastChild.content.size === 0;
  return (spare ? now.content.cut(0, was.content.size) : now.content).eq(was.content);
}

/** Reads the page, then opens the editor on it. */
export default function PageEditor({ page, onDirty, onSaved }: { readonly page: PageEditing; readonly onDirty: (dirty: boolean) => void; /** Told of the version each save made. */ readonly onSaved: (version: string) => void }) {
  const [text, setText] = useState<PageText>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let gone = false;
    get<PageText>(at(page)).then((t) => (gone ? undefined : setText(t)), (e: unknown) => (gone ? undefined : setError(said(e))));
    return () => {
      gone = true;
    };
  }, [page]);
  if (error !== undefined)
    return (
      <Alert tone="bad" act={<button type="button" className="btn sm" onClick={page.done}>Close</button>} closable={false} live>
        {error}
      </Alert>
    );
  return text ? <Editing page={page} opened={text} onDirty={onDirty} onSaved={onSaved} /> : <p className="pe-wait">Opening the page</p>;
}

function Editing({ page, opened, onDirty, onSaved }: { readonly page: PageEditing; readonly opened: PageText; readonly onDirty: (dirty: boolean) => void; readonly onSaved: (version: string) => void }) {
  const { say } = useActs();
  const read = useRef(openPage(opened.markdown, page.title));
  const base = useRef(opened);
  const [changed, setChanged] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [parts, setParts] = useState<readonly MergePart[]>();
  const extensions = useMemo(() => pageExtensions(page), [page]);
  const save = useRef<() => void>(() => undefined);
  /** The text as it was opened: an edit taken back leaves nothing to save. None once it was merged with another save. */
  const start = useRef<Node | null>(undefined);
  const editor = useEditor({
    extensions,
    content: read.current.doc as JSONContent,
    autofocus: 'start',
    onUpdate: ({ editor: e }) => {
      if (start.current === undefined) start.current = e.schema.nodeFromJSON(read.current.doc);
      setChanged(!start.current || !sameWords(start.current, e.state.doc));
    },
    editorProps: {
      attributes: { class: 'v-prose pe-page', 'aria-label': page.title, 'aria-multiline': 'true', role: 'textbox' },
      handleKeyDown: (_view, e) => {
        if (e.key !== 's' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return false;
        e.preventDefault();
        save.current();
        return true;
      },
    },
  });
  useEffect(() => onDirty(changed), [changed, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const close = useCallback((): void => {
    if (changed && !window.confirm('Close the editor and drop your changes?')) return;
    page.done();
  }, [changed, page]);

  save.current = (): void => {
    if (busy || !changed) return;
    const { lead } = read.current;
    const blocks = [...lead, ...((editor.getJSON().content ?? []) as readonly Shape[])];
    const written = writePage(blocks, read.current.page);
    if (!written.exact) {
      const i = stuckBlock(blocks);
      const el = i === undefined || i < lead.length ? null : editor.view.nodeDOM(editor.state.doc.resolve(0).posAtIndex(i - lead.length));
      if (el instanceof HTMLElement) el.scrollIntoView({ block: 'center' });
      return setError('Markdown cannot hold the overlapping bold and italic here. Clear the style from a few of those words, then save.');
    }
    setBusy(true);
    setError(undefined);
    send<PageSave>('PUT', at(page), { markdown: written.markdown, base: base.current.version, ...(note.trim() ? { message: note.trim() } : {}) })
      .then((r) => {
        if (r.status === 'conflict') {
          base.current = { version: r.version, markdown: '' };
          return setParts(r.parts);
        }
        setChanged(false);
        onSaved(r.version);
        say(r.status === 'unchanged' ? 'Nothing changed, so nothing was saved.' : r.owed.length ? `Saved. Its template also asks for ${r.owed[0]!}${r.owed.length > 1 ? ` and ${r.owed.length - 1} more` : ''}.` : 'Saved.');
        page.done();
      }, (e: unknown) => setError(said(e)))
      .finally(() => setBusy(false));
  };

  /** Both sides are in the text now: it is edited, and saved, over the version it was merged with. */
  const picked = (markdown: string): void => {
    read.current = openPage(markdown, page.title);
    start.current = null;
    editor.commands.setContent(read.current.doc as JSONContent);
    setParts(undefined);
    setChanged(true);
  };

  return (
    <div className="pe" data-changed={changed || undefined}>
      <Toolbar editor={editor} note={note} busy={busy} changed={changed} picking={parts !== undefined} onNote={setNote} onSave={() => save.current()} onClose={close} />
      {error === undefined ? null : (
        <Alert tone="bad" live>
          {error}
        </Alert>
      )}
      {parts ? <Places parts={parts} onPicked={picked} /> : <EditorContent editor={editor} />}
    </div>
  );
}
