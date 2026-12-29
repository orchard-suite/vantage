/**
 * The card for a thing Sprout made (VAN-5042 point 11): its title and its
 * link, never its text. Open shows the thing beside the chat, drawn by the
 * hub's own page for it, with the conversation still beside it. A document
 * Sprout changed takes Undo: its version before the change comes back as a
 * new version, and only while nobody changed it since; a file in the
 * person's own store takes the Undo its page and the files tab show
 * (VAN-5028 point 11), and one saved before the hub kept its changes takes
 * it from the versions its store keeps. A document is dragged by its card to a space or a
 * folder to keep it there, and a file into the chat's box as a mention.
 * The chat's own card: T3 Code has no thing for it to open. Beside it, a
 * line links each thing the steps read, each opening the same way (VANW-151).
 */
import { createContext, use, useEffect, useState } from 'react';
import { send } from '../../lib/api.ts';
import { useFileCard } from '../../lib/file-cards.ts';
import { FileMark } from '../../kit/file-marks.tsx';
import { undoLine, useUndo } from '../../views/file-parts.tsx';
import { navigate } from '../../lib/router.ts';
import { carryThing, documentAt, fileAt } from '../../lib/thing-drag.ts';
import { COMPOSER_MENTION_DRAG_TYPE } from '../composer/mention-drag.ts';
import { mentionSource } from '../composer/menu-items.ts';
import { Button } from '../ui/button.tsx';
import { DiagramIcon, FileIcon, OpenIcon, RecordIcon, UndoIcon } from '../ui/icons.tsx';
import type { TimelineRowOf } from './rows.ts';
import { ToldRow } from './update-rows.tsx';
import { useAgentName } from '../state/agent-name.ts';

/** How a card opens its thing: the page moves to it and the chat stays beside it. The full-screen chat moves into the dock first. */
export const OpenThingCtx = createContext<(href: string) => void>((href) => navigate(href));

/** What Undo reads of a thing: its name, the version it holds, the version before it, and how that one comes back. */
interface Undoable {
  readonly name: string;
  readonly current: string | null;
  readonly before: string | null;
  readonly restore: (to: string, expected: string) => Promise<unknown>;
}

interface DocHead {
  readonly id: string;
  readonly name: string;
  readonly headVersion: { readonly id: string; readonly parent: string | null } | null;
}

interface StoreCard {
  readonly file: { readonly name: string; readonly version: string };
  /** Newest first: the first is the version it holds. */
  readonly versions: readonly { readonly id: string }[];
}

/** Reads a document or a store's file for Undo; null for a thing that keeps no versions here. */
async function undoable(address: string): Promise<Undoable | null> {
  const at = documentAt(address);
  if (at) {
    const d = await send<DocHead>('GET', `/api/v1/workspaces/${encodeURIComponent(at.workspace)}/documents/${encodeURIComponent(at.doc)}`);
    return { name: d.name, current: d.headVersion?.id ?? null, before: d.headVersion?.parent ?? null, restore: (version, expectedVersion) => send('POST', `/api/v1/documents/${d.id}/restore`, { version, expectedVersion }) };
  }
  const file = fileAt(address);
  if (!file) return null;
  const api = `/api/v1/files/${encodeURIComponent(file)}`;
  const c = await send<StoreCard>('GET', api);
  return { name: c.file.name, current: c.file.version, before: c.versions[1]?.id ?? null, restore: (version, expected) => send('POST', `${api}/restore`, { version, expected }) };
}

type Undo = { readonly state: 'ready'; readonly to: string } | { readonly state: 'moved' | 'busy' | 'undone' } | { readonly state: 'refused'; readonly why: string };

/** What a step made, as its card; a message sent to another chat, as its line. */
export function MadeRow({ row }: { readonly row: TimelineRowOf<'made'> }) {
  return row.thing.says === undefined ? <MadeCard row={row} /> : <ToldRow at={row.at} title={row.thing.title ?? 'Another chat'} says={row.thing.says} href={row.href} />;
}

function MadeCard({ row }: { readonly row: TimelineRowOf<'made'> }) {
  const agent = useAgentName();
  const open = use(OpenThingCtx);
  const { thing } = row;
  const at = documentAt(thing.address);
  const file = fileAt(thing.address);
  const [head, setHead] = useState<Undoable | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  // A file's card is the hub's own rows; only a save from before it kept changes is read from the store.
  const card = useFileCard(file);
  const noted = useUndo(card?.changes.find((c) => thing.version === undefined || c.stamp === thing.version));
  const asks = file === null || (card !== undefined && !noted.change);

  useEffect(() => {
    if (!asks) return;
    let live = true;
    undoable(thing.address).then(
      (u) => {
        if (!live || !u) return;
        setHead(u);
        // Undo stands while the version this change saved is still the newest, and there was one before it.
        if (thing.version && u.before) setUndo(u.current === thing.version ? { state: 'ready', to: u.before } : { state: 'moved' });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [thing.address, thing.version, asks]);

  const title = thing.title ?? card?.file?.name ?? head?.name ?? thing.address;
  const changed = noted.change ? noted.change.verb === 'changed' : thing.verb === 'saved' && thing.version !== undefined && Boolean(head?.before);
  const stood = noted.change && undoLine(noted.change);
  const ready = noted.change ? noted.change.undo?.state === 'ready' : undo?.state === 'ready' || undo?.state === 'busy';

  const undoIt = (): void => {
    if (undo?.state !== 'ready' || !head || !thing.version) return;
    setUndo({ state: 'busy' });
    head.restore(undo.to, thing.version).then(
      () => setUndo({ state: 'undone' }),
      (e: unknown) => setUndo({ state: 'refused', why: e instanceof Error && e.message ? e.message : 'That did not work.' }),
    );
  };

  return (
    <section
      className="flex items-center gap-2.5 rounded-m border border-line bg-raise px-3 py-2"
      data-row="made"
      aria-label={`${changed ? 'Changed' : 'Made'}: ${title}`}
      draggable={at !== null || file !== null}
      onDragStart={(e) => {
        if (at) carryThing(e.dataTransfer, { address: thing.address, title }, row.href);
        else if (file) {
          e.dataTransfer.setData(COMPOSER_MENTION_DRAG_TYPE, mentionSource(thing.address));
          e.dataTransfer.setData('text/plain', title);
          e.dataTransfer.effectAllowed = 'copy';
        }
      }}
    >
      <span className="text-muted" aria-hidden="true">
        {at ? <DiagramIcon /> : file ? card?.file ? <FileMark name={card.file.name} size={24} /> : <FileIcon /> : <RecordIcon />}
      </span>
      <div className="min-w-0 flex-1">
        <a
          href={row.href}
          className="block truncate font-medium text-ink text-m hover:underline"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            open(row.href);
          }}
        >
          {title}
        </a>
        <p className="m-0 truncate text-muted text-xs">
          {agent} {changed ? 'changed' : 'made'} <span className="font-mono">{thing.address}</span>
          {stood ? `. ${stood.replace(/\.$/, '')}` : undo?.state === 'undone' ? '. Undone: its version before is back.' : undo?.state === 'moved' ? '. Changed again since.' : ''}
          {undo?.state === 'refused' ? `. ${undo.why}` : ''}
        </p>
      </div>
      {ready ? (
        <Button size="sm" variant="ghost" disabled={undo?.state === 'busy'} onClick={noted.change ? noted.undo : undoIt} aria-label={`Undo ${agent}'s change to ${title}`}>
          <UndoIcon />
          Undo
        </Button>
      ) : null}
      <Button size="sm" variant="outline" onClick={() => open(row.href)} aria-label={`Open ${title} beside the chat`}>
        <OpenIcon />
        Open
      </Button>
    </section>
  );
}

/** How many things the line names before it folds the rest. */
const READ_SHOWN = 5;

type Thing = TimelineRowOf<'read'>['things'][number];

const nameOf = (t: Thing): string => (t.title && t.address && !t.title.includes(t.address) ? `${t.address} ${t.title}` : (t.title ?? t.address ?? t.link ?? ''));

/** What a turn read, as links that open beside the chat the way a card does, and what it only found, folded to a count (VANW-151). */
export function ReadRow({ row }: { readonly row: TimelineRowOf<'read'> }) {
  const open = use(OpenThingCtx);
  const [all, setAll] = useState(false);
  const read = row.things.filter((t) => t.how === 'read');
  const found = row.things.filter((t) => t.how === 'found');
  const first = read.length ? read : found;
  const shown = all ? row.things : first.slice(0, READ_SHOWN);
  const more = row.things.length - shown.length;
  return (
    <p className="m-0 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-muted text-xs" data-row="read">
      <span className="font-medium">{read.length ? 'Read' : 'Found'}</span>
      {shown.map((t) =>
        t.href ? (
          <a
            key={t.href}
            href={t.href}
            className="max-w-full truncate text-ink hover:underline"
            title={nameOf(t)}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              open(t.href!);
            }}
          >
            {nameOf(t)}
          </a>
        ) : (
          <span key={nameOf(t)} className="max-w-full truncate text-ink">
            {nameOf(t)}
          </span>
        ),
      )}
      {more > 0 ? (
        <button type="button" className="text-muted hover:underline" onClick={() => setAll(true)}>
          {read.length && found.length && !all ? `and ${read.length - shown.length > 0 ? `${read.length - shown.length} more, ` : ''}${found.length} found` : `and ${more} more`}
        </button>
      ) : null}
    </p>
  );
}
