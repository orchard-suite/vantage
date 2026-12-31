/**
 * The chip for a thing Sprout made (VAN-5042 point 11): whether it is new or
 * changed, its title, and its link, never its text. A press shows the thing
 * beside the chat, drawn by the hub's own page for it, with the conversation
 * still beside it. The rest it says is in its hint. A document
 * Sprout changed takes Undo: its version before the change comes back as a
 * new version, and only while nobody changed it since; a file in the
 * person's own store takes the Undo its page and the files tab show
 * (VAN-5028 point 11), and one saved before the hub kept its changes takes
 * it from the versions its store keeps. A document is dragged by its chip to a space or a
 * folder to keep it there, and a file into the chat's box as a mention.
 * The chat's own card: T3 Code has no thing for it to open.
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
import { cn } from '../ui/cn.ts';
import { DiagramIcon, FileIcon, RecordIcon, UndoIcon } from '../ui/icons.tsx';
import type { TimelineRowOf } from './rows.ts';
import { ToldRow } from './update-rows.tsx';
import { useAgentName } from '../state/agent-name.ts';

/** How a chip opens its thing: the page moves to it and the chat stays beside it. The full-screen chat moves into the dock first. */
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

/** What a step made, as its chip; a message sent to another chat, as its line. */
export function MadeRow({ row }: { readonly row: TimelineRowOf<'made'> }) {
  return row.thing.says === undefined ? <MadeChips things={[row]} /> : <ToldRow at={row.at} chat={row.thing.address.replace(/^chats\//, '')} title={row.thing.title ?? 'Another chat'} says={row.thing.says} href={row.href} />;
}

/** So many chips show before the rest are asked for. */
const CHIPS_SHOWN = 2;

/** The things a turn made, side by side; in a chat as narrow as a phone, one under another. */
export function MadeChips({ things }: { readonly things: readonly TimelineRowOf<'made'>[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? things : things.slice(0, CHIPS_SHOWN);
  const more = things.length - shown.length;
  return (
    <div className="@container px-1">
      {/* Two share the line: a short title shows whole, and a long one takes what is left. */}
      <div className={cn('flex flex-wrap gap-2', !all && shown.length > 1 && '@min-[441px]:grid @min-[441px]:grid-cols-[fit-content(46%)_minmax(0,max-content)_auto] @min-[441px]:justify-start')}>
        {shown.map((row) => (
          <MadeChip key={row.thing.address} row={row} />
        ))}
        {more ? (
          <Button size="sm" variant="ghost" className="shrink-0" onClick={() => setAll(true)} aria-label={`Show ${more} more that ${more === 1 ? 'was' : 'were'} made or changed`}>
            +{more}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function MadeChip({ row }: { readonly row: TimelineRowOf<'made'> }) {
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

  const done = undo?.state === 'undone' || noted.change?.undo?.state === 'done';
  const refused = undo?.state === 'refused' ? `Not undone: ${undo.why}` : noted.change?.undo?.state === 'refused' ? stood : undefined;
  const word = done ? 'Undone' : refused ? 'Not undone' : changed ? 'Changed' : 'New';
  const about = [title, `${agent} ${changed ? 'changed' : 'made'} ${thing.address}`, refused ?? stood ?? (done ? 'Undone: its version before is back' : undo?.state === 'moved' ? 'Changed again since' : '')].filter(Boolean).map((line) => line.replace(/\.$/, '')).join('. ');

  return (
    <section
      className="flex h-8 min-w-0 max-w-full items-stretch rounded-m border border-line bg-raise hover:border-line2 pointer-coarse:h-11 @max-[440px]:basis-full"
      data-row="made"
      aria-label={`${changed ? 'Changed' : 'Made'}: ${title}`}
      title={about}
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
      <a
        href={row.href}
        draggable={false}
        aria-label={`Open ${title} beside the chat`}
        className="flex min-w-0 flex-1 items-center gap-1.75 rounded-m px-2.5 text-ink! text-s no-underline! hover:bg-hover"
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          open(row.href);
        }}
      >
        <span className="flex shrink-0 text-muted [&_svg]:size-3.5" aria-hidden="true">
          {at ? <DiagramIcon /> : file ? card?.file ? <FileMark name={card.file.name} size={16} /> : <FileIcon /> : <RecordIcon />}
        </span>
        <span className={cn('shrink-0', refused ? 'text-bad-ink' : 'text-muted')} role={done || refused ? 'status' : undefined}>
          {word}
        </span>
        <span className="truncate font-medium">{title}</span>
      </a>
      {ready ? (
        <button type="button" disabled={undo?.state === 'busy'} onClick={noted.change ? noted.undo : undoIt} title="Undo this change" aria-label={`Undo ${agent}'s change to ${title}`} className="grid w-8 shrink-0 cursor-pointer place-items-center rounded-e-m border-0 border-line border-s bg-transparent p-0 text-muted hover:bg-hover hover:text-ink disabled:cursor-default disabled:opacity-50 pointer-coarse:w-11 [&_svg]:size-3.5">
          <UndoIcon />
        </button>
      ) : null}
    </section>
  );
}
