/**
 * The card for a thing Sprout made (VAN-5042 point 11): its title and its
 * link, never its text. Open shows the thing beside the chat, drawn by the
 * hub's own page for it, with the conversation still beside it. A document
 * Sprout changed takes Undo: its version before the change comes back as a
 * new version, and only while nobody changed it since. A document is
 * dragged by its card to a space or a folder to keep it there. The chat's
 * own card: T3 Code has no thing for it to open.
 */
import { createContext, use, useEffect, useState } from 'react';
import { send } from '../../lib/api.ts';
import { navigate } from '../../lib/router.ts';
import { carryThing, documentAt } from '../../lib/thing-drag.ts';
import { Button } from '../ui/button.tsx';
import { DiagramIcon, OpenIcon, RecordIcon, UndoIcon } from '../ui/icons.tsx';
import type { TimelineRowOf } from './rows.ts';

/** How a card opens its thing: the page moves to it and the chat stays beside it. The full-screen chat moves into the dock first. */
export const OpenThingCtx = createContext<(href: string) => void>((href) => navigate(href));

interface DocHead {
  readonly id: string;
  readonly name: string;
  readonly headVersion: { readonly id: string; readonly parent: string | null } | null;
}

type Undo = { readonly state: 'ready'; readonly to: string } | { readonly state: 'moved' | 'busy' | 'undone' } | { readonly state: 'refused'; readonly why: string };

const docApi = (workspace: string, doc: string): string => `/api/v1/workspaces/${encodeURIComponent(workspace)}/documents/${encodeURIComponent(doc)}`;

export function MadeRow({ row }: { readonly row: TimelineRowOf<'made'> }) {
  const open = use(OpenThingCtx);
  const { thing } = row;
  const at = documentAt(thing.address);
  const [head, setHead] = useState<DocHead | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);

  useEffect(() => {
    if (!at) return;
    let live = true;
    send<DocHead>('GET', docApi(at.workspace, at.doc)).then(
      (d) => {
        if (!live) return;
        setHead(d);
        // Undo stands while the version this change saved is still the head, and there was one before it.
        if (thing.version && d.headVersion?.parent) setUndo(d.headVersion.id === thing.version ? { state: 'ready', to: d.headVersion.parent } : { state: 'moved' });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [at?.workspace, at?.doc, thing.version]);

  const title = thing.title ?? head?.name ?? thing.address;
  const changed = thing.verb === 'saved' && thing.version !== undefined && Boolean(head?.headVersion?.parent);

  const undoIt = (): void => {
    if (undo?.state !== 'ready' || !head || !thing.version) return;
    setUndo({ state: 'busy' });
    send('POST', `/api/v1/documents/${head.id}/restore`, { version: undo.to, expectedVersion: thing.version }).then(
      () => setUndo({ state: 'undone' }),
      (e: unknown) => setUndo({ state: 'refused', why: e instanceof Error && e.message ? e.message : 'That did not work.' }),
    );
  };

  return (
    <section
      className="flex items-center gap-2.5 rounded-m border border-line bg-raise px-3 py-2"
      data-row="made"
      aria-label={`${changed ? 'Changed' : 'Made'}: ${title}`}
      draggable={at !== null}
      onDragStart={(e) => at && carryThing(e.dataTransfer, { address: thing.address, title }, row.href)}
    >
      <span className="text-muted" aria-hidden="true">
        {at ? <DiagramIcon /> : <RecordIcon />}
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
          {changed ? 'Sprout changed' : 'Sprout made'} <span className="font-mono">{thing.address}</span>
          {undo?.state === 'undone' ? '. Undone: its version before is back.' : undo?.state === 'moved' ? '. Changed again since.' : ''}
          {undo?.state === 'refused' ? `. ${undo.why}` : ''}
        </p>
      </div>
      {undo?.state === 'ready' || undo?.state === 'busy' ? (
        <Button size="sm" variant="ghost" disabled={undo.state === 'busy'} onClick={undoIt} aria-label={`Undo Sprout's change to ${title}`}>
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
