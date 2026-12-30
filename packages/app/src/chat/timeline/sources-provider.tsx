/**
 * Gives a chat's rows what their sources need (VANW-7618). In the full
 * chat a source opens in the panel beside it; in a chat with no panel of
 * its own (the dock, a side chat) it opens over the page's edge.
 */
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { rightPanelStore, useRightPanel } from '../panel/panel-store.ts';
import { SourcePeek } from '../panel/source-pane.tsx';
import type { Conversation } from '../state/conversation.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { CloseIcon } from '../ui/icons.tsx';
import { LAYER } from '../ui/layers.ts';
import { PeekedCtx, SourceActsCtx, type Peek, type SourceActs } from './source-context.ts';

interface Props {
  readonly conversationId: string | null;
  readonly conversation: Conversation | undefined;
  /** The chat has no panel beside it. */
  readonly embedded: boolean;
  readonly onSay: (words: string) => void;
  readonly children: ReactNode;
}

export function SourcesProvider({ conversationId, conversation, embedded, onSay, children }: Props) {
  // Read when a number is pointed at, so an answer that grows draws none of them again.
  const now = useRef({ conversation, onSay });
  now.current = { conversation, onSay };
  const [over, setOver] = useState<(Peek & { readonly conversation: string }) | null>(null);
  const panel = useRightPanel(embedded ? null : conversationId);
  const beside = panel.open ? panel.surfaces.find((s) => s.id === panel.activeSurfaceId) : undefined;
  const mine = over?.conversation === conversationId ? over : null;
  const peeked = embedded ? mine : beside?.kind === 'source' ? beside : null;

  const acts = useMemo<SourceActs>(
    () => ({
      conversationId,
      output: (call) => {
        const entry = now.current.conversation?.entries.find((e) => e.kind === 'tool' && e.id === call);
        return entry?.kind === 'tool' ? entry.ended?.output : undefined;
      },
      open: (source, at) => {
        if (conversationId === null) return;
        const peek: Peek = { turn: source.turn, index: source.index, ...(at ? { says: at.says, ...(at.call ? { call: at.call } : {}) } : {}) };
        if (embedded) setOver({ ...peek, conversation: conversationId });
        else rightPanelStore.openSource(conversationId, peek);
      },
      say: (words) => now.current.onSay(words),
    }),
    [conversationId, embedded],
  );

  return (
    <SourceActsCtx value={acts}>
      <PeekedCtx value={peeked}>
        {children}
        {embedded ? (
          <DialogPrimitive.Root open={mine !== null} onOpenChange={(open) => (open ? undefined : setOver(null))}>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Backdrop className={cn(LAYER.dialog, 'fixed inset-0 bg-scrim transition-opacity duration-(--d-2) ease-out data-starting-style:opacity-0 data-ending-style:opacity-0')} />
              <DialogPrimitive.Popup aria-label="Source" className={cn(LAYER.dialog, 'fixed inset-y-0 right-0 flex w-[min(88vw,28rem)] flex-col border-line border-l bg-bg font-sans text-ink text-m shadow-3 outline-none transition-[translate] duration-(--d-2) ease-out data-starting-style:translate-x-full data-ending-style:translate-x-full')}>
                <div className="flex shrink-0 justify-end p-2 pb-0">
                  <Button variant="ghost" size="icon-xs" aria-label="Close source" onClick={() => setOver(null)}>
                    <CloseIcon />
                  </Button>
                </div>
                {mine ? <SourcePeek conversation={conversation} at={mine} /> : null}
              </DialogPrimitive.Popup>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>
        ) : null}
      </PeekedCtx>
    </SourceActsCtx>
  );
}
