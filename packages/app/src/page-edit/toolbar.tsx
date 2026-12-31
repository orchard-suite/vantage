/** The page editor's one line of controls: what the block is, how its words look, and Save. */
import { useState, type ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { Icon } from '../kit/icon.tsx';
import { MenuButton } from '../kit/controls.tsx';

const STYLES: readonly { readonly label: string; readonly is: (e: Editor) => boolean; readonly set: (e: Editor) => void }[] = [
  { label: 'Text', is: (e) => e.isActive('paragraph') && !e.isActive('blockquote'), set: (e) => void e.chain().focus().lift('blockquote').setParagraph().run() },
  { label: 'Heading', is: (e) => e.isActive('heading', { level: 2 }), set: (e) => void e.chain().focus().setHeading({ level: 2 }).run() },
  { label: 'Subheading', is: (e) => e.isActive('heading', { level: 3 }), set: (e) => void e.chain().focus().setHeading({ level: 3 }).run() },
  { label: 'Small heading', is: (e) => e.isActive('heading', { level: 4 }), set: (e) => void e.chain().focus().setHeading({ level: 4 }).run() },
  { label: 'Quote', is: (e) => e.isActive('blockquote'), set: (e) => void e.chain().focus().toggleBlockquote().run() },
  { label: 'Code block', is: (e) => e.isActive('codeBlock'), set: (e) => void e.chain().focus().toggleCodeBlock().run() },
];

function Tool({ label, on, can = true, press, children }: { readonly label: string; readonly on?: boolean; readonly can?: boolean; readonly press: () => void; readonly children: ReactNode }) {
  return (
    // A press keeps the selection it acts on.
    <button type="button" className="pe-tool" title={label} aria-label={label} {...(on === undefined ? {} : { 'aria-pressed': on })} disabled={!can} onMouseDown={(e) => e.preventDefault()} onClick={press}>
      {children}
    </button>
  );
}

/** The address of the link the words hold, typed where the tools were. */
function LinkLine({ editor, close }: { readonly editor: Editor; readonly close: () => void }) {
  const had = String(editor.getAttributes('link')['href'] ?? '');
  const [to, setTo] = useState(had);
  const set = (): void => {
    const href = /^[\w-]+(\.[\w-]+)+([/?#]|$)/.test(to.trim()) ? `https://${to.trim()}` : to.trim();
    if (!href) editor.chain().focus().extendMarkRange('link').unsetLink().run();
    else if (editor.state.selection.empty && !had) editor.chain().focus().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    close();
  };
  return (
    <form
      className="pe-link"
      onSubmit={(e) => {
        e.preventDefault();
        set();
      }}
    >
      {/* The press on Link asked for it. */}
      <input className="field" autoFocus aria-label="Where the link goes" placeholder="Paste an address" value={to} onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => (e.key === 'Escape' ? (e.stopPropagation(), close(), editor.commands.focus()) : undefined)} />
      <button type="submit" className="btn sm">
        {had && !to.trim() ? 'Remove link' : 'Set link'}
      </button>
    </form>
  );
}

export function Toolbar({ editor, note, busy, changed, picking, onNote, onSave, onClose }: { readonly editor: Editor; readonly note: string; readonly busy: boolean; readonly changed: boolean; readonly picking: boolean; readonly onNote: (text: string) => void; readonly onSave: () => void; readonly onClose: () => void }) {
  const [linking, setLinking] = useState(false);
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      style: STYLES.find((x) => x.is(e))?.label ?? (e.isActive('heading') ? 'Title' : 'Text'),
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      bullets: e.isActive('bulletList'),
      numbers: e.isActive('orderedList'),
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  return (
    <div className="pe-bar" role="toolbar" aria-label="Page editor">
      {linking ? (
        <LinkLine editor={editor} close={() => setLinking(false)} />
      ) : (
        <div className="pe-tools">
          <MenuButton label="Style" ariaLabel="What this block is" align="left" items={STYLES.map((x) => ({ label: x.label, checked: x.label === s.style }))} current={s.style} onPick={(v) => STYLES.find((x) => x.label === v)?.set(editor)} />
          <Tool label="Bold" on={s.bold} press={() => editor.chain().focus().toggleBold().run()}>
            <b>B</b>
          </Tool>
          <Tool label="Italic" on={s.italic} press={() => editor.chain().focus().toggleItalic().run()}>
            <i>I</i>
          </Tool>
          <Tool label="Strikethrough" on={s.strike} press={() => editor.chain().focus().toggleStrike().run()}>
            <s>S</s>
          </Tool>
          <Tool label="Code" on={s.code} press={() => editor.chain().focus().toggleCode().run()}>
            <Icon name="code" size={14} />
          </Tool>
          <Tool label="Link" on={s.link} press={() => setLinking(true)}>
            <Icon name="link" size={14} />
          </Tool>
          <Tool label="Bulleted list" on={s.bullets} press={() => editor.chain().focus().toggleBulletList().run()}>
            <Icon name="list" size={14} />
          </Tool>
          <Tool label="Numbered list" on={s.numbers} press={() => editor.chain().focus().toggleOrderedList().run()}>
            <span className="pe-num">1.</span>
          </Tool>
          <Tool label="Line across" press={() => editor.chain().focus().setHorizontalRule().run()}>
            <Icon name="minus" size={14} />
          </Tool>
          <Tool label="Undo" can={s.undo && changed} press={() => editor.chain().focus().undo().run()}>
            <Icon name="undo" size={14} />
          </Tool>
        </div>
      )}
      <input className="field pe-note" aria-label="What changed" placeholder="What changed" value={note} maxLength={500} onChange={(e) => onNote(e.target.value)} onKeyDown={(e) => (e.key === 'Enter' ? onSave() : undefined)} />
      <button type="button" className="btn sm" onClick={onClose}>
        {changed ? 'Cancel' : 'Close'}
      </button>
      <button type="button" className="btn sm primary" disabled={busy || picking || !changed} onClick={onSave}>
        {busy ? 'Saving' : 'Save'}
      </button>
    </div>
  );
}
