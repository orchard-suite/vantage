/**
 * The run a chat started, live in the chat (ORC-0069 point 6): the item's
 * own card, with its state, its step, and what waits on the person, then
 * its Done when lines as each is proven, and a box whose words go on the
 * item as a note. It draws the item's page model, read again whenever
 * something of the person's moves, so the panel and the page are one card
 * in two places: an answer in either is the same act, and nothing of the
 * run is kept in the chat. T3 Code has no such row.
 */
import { useEffect, useId, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ItemModel } from '../../../../hub/src/web/item-model.ts';
import { ActsContext, useActs, type Acts } from '../../lib/acts.tsx';
import { fetchPage, pageKey } from '../../lib/api.ts';
import { hearPerson } from '../../lib/person-stream.ts';
import { SeenContext } from '../../lib/seen.ts';
import { ItemCard } from '../../views/item-card.tsx';
import { DoneLines, Meter } from '../../views/item-done-when.tsx';
import { NoteBox, TO_BUILDER } from '../../kit/note-box.tsx';

/** How long after a word of a change the item is read again, so a burst of them is one read. */
const SETTLE_MS = 250;

/** The item as its page has it now; nothing until it is read, or when the reader may not open it. */
function useItem(href: string): { readonly item: ItemModel | undefined; readonly seen: number | undefined; readonly again: () => Promise<void> } {
  const client = useQueryClient();
  const { data } = useQuery({ queryKey: pageKey(href), queryFn: ({ signal }) => fetchPage(href, signal), staleTime: 30_000, retry: false });
  const again = useMemo(() => () => client.invalidateQueries({ queryKey: pageKey(href) }), [client, href]);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const stop = hearPerson('items', () => {
      clearTimeout(t);
      t = setTimeout(() => void again(), SETTLE_MS);
    });
    return () => {
      clearTimeout(t);
      stop();
    };
  }, [again]);
  return { item: data?.kind === 'page' && data.model.view.kind === 'item' ? data.model.view.item : undefined, seen: data?.kind === 'page' ? data.seen : undefined, again };
}

/** `stuck`: why the press could not start it, said while nothing has. `otherwise`: what stands in its place until the item is read. */
export function RunPanel({ href, stuck, otherwise }: { readonly href: string; readonly stuck: string | undefined; readonly otherwise: ReactNode }) {
  const acts = useActs();
  const { item: m, seen, again } = useItem(href);
  const id = useId();
  // What an act here changes is read again here, as well as on the page around the chat.
  const own = useMemo((): Acts => ({ ...acts, refresh: async () => void (await Promise.all([again(), acts.refresh()])) }), [acts, again]);
  if (!m) return otherwise;
  const lines = m.criteria?.rows ?? [];
  const met = lines.filter((x) => x.met).length;
  // A builder that rests hears nothing, so the box then says what it is: a note on the item.
  const run = m.sprout?.open;
  const builds = run?.works === 'start' && (run.state === 'working' || run.state === 'waiting');
  const write = m.notes.write;
  const ended = m.cls === 'done' || m.cls === 'parked';
  return (
    <ActsContext value={own}>
      <SeenContext value={seen}>
      <section className="run-panel" data-row="offer" data-run={m.key} aria-labelledby={`${id}-h`}>
        <h3 className="rp-h" id={`${id}-h`}>
          <a href={href}>
            <code>{m.key}</code>
            {m.title}
          </a>
        </h3>
        {stuck && m.cls === 'not-started' && !m.sprout?.open ? <p className="nw-quiet rp-part">{stuck}</p> : null}
        <ItemCard m={m} />
        {lines.length ? (
          <details key={ended ? 'ended' : 'open'} className="rp-part" open={!ended || met < lines.length}>
            <summary>
              <b>Done when</b>
              <Meter done={met} total={lines.length} what="met" />
              <span className="oi-n">{`${met} of ${lines.length} met`}</span>
            </summary>
            <DoneLines api={m.api} rows={lines} author={false} />
          </details>
        ) : null}
        {write && !ended ? (
          <div className="rp-part">
            <div className="nt">
              <NoteBox at={{ port: 'item', api: m.api, as: write.as, ...(write.ask ? { ask: true as const } : {}), ...(write.to ? { to: write.to } : {}) }} reach={write.reach} {...(builds ? { placeholder: TO_BUILDER, label: 'Send' } : {})} onDone={() => acts.say(`Your note is on ${m.key}`)} />
            </div>
          </div>
        ) : null}
      </section>
      </SeenContext>
    </ActsContext>
  );
}
