/**
 * A source beside the chat (VANW-7618): the thing as the agent saw it,
 * drawn from what its tool answered, with the words a fact rests on marked
 * and in view. The foot says when it was read, and where the app can tell,
 * whether it changed since, with the way to the thing itself.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import { seenOf, spotOf, type SeenThing, type Spot } from '../../../../hub/src/sprout/seen.ts';
import { send } from '../../lib/api.ts';
import type { Conversation } from '../state/conversation.ts';
import { useConversation } from '../state/store.ts';
import { MarkedLine } from '../timeline/marked-line.tsx';
import type { Peek } from '../timeline/source-context.ts';
import { CopyId } from '../timeline/sources-line.tsx';
import { shownSources, whereOf, type ShownSource } from '../timeline/sources.ts';
import type { SourceSurface } from './panel-store.ts';

/** So many things of one answer are drawn: the ones around the words a fact rests on. */
const THINGS_SHOWN = 40;

export function SourcePane({ conversationId, at }: { readonly conversationId: string; readonly at: SourceSurface }) {
  const held = useConversation(conversationId);
  if (held?.loading) return null;
  return <SourcePeek conversation={held?.conversation} at={at} />;
}

export function SourcePeek({ conversation, at }: { readonly conversation: Conversation | undefined; readonly at: Peek }) {
  const things = conversation?.turns.find((t) => t.id === at.turn)?.things;
  const source = things && shownSources(at.turn, things).find((s) => s.index === at.index);
  if (!source) return <p className="m-0 p-5 text-muted text-m">This source is no longer in the chat.</p>;
  const call = conversation?.entries.find((e) => e.kind === 'tool' && e.id === (at.call ?? source.call));
  return <Seen key={`${at.turn} ${at.index} ${at.says ?? ''}`} source={source} at={at} output={call?.kind === 'tool' ? (call.ended?.output ?? '') : ''} />;
}

function Seen({ source, at, output }: { readonly source: ShownSource; readonly at: Peek; readonly output: string }) {
  const root = useRef<HTMLDivElement>(null);
  const { shown, spot, more } = useMemo(() => {
    const things = seenOf(output);
    const part = at.call ? undefined : source.part;
    const spot = at.says ? (spotOf(things, at.says, part) ?? spotOf(things, at.says)) : undefined;
    const only = spot && spot.thing !== part ? undefined : part;
    const from = only ?? Math.max(0, Math.min((spot?.thing ?? 0) - THINGS_SHOWN / 2, things.length - THINGS_SHOWN));
    const shown = things.slice(from, only === undefined ? from + THINGS_SHOWN : only + 1).map((thing, i) => ({ thing, n: from + i }));
    return { shown, spot, more: only === undefined ? things.length - shown.length : 0 };
  }, [output, at.says, at.call, source.part]);
  useEffect(() => {
    root.current?.querySelector('[data-source-spot]')?.scrollIntoView({ block: 'center' });
  }, []);
  return (
    <div ref={root} className="min-h-0 flex-1 overflow-y-auto bg-bg px-5 py-4.5 text-ink text-m" data-source-peek>
      <div className="text-muted">{whereOf(source)}</div>
      <h2 className="m-0 mb-2 font-medium text-l wrap-anywhere">{source.title}</h2>
      {at.says && !spot ? (
        <p className="m-0 mb-2">
          The fact rests on “<mark className="rounded-2xs bg-warn-bg px-0.75 py-px text-inherit">{at.says}</mark>”
        </p>
      ) : null}
      {shown.map(({ thing, n }, i) => (
        <ThingLines key={n} thing={thing} n={n} spot={spot} headed={shown.length > 1} first={i === 0} />
      ))}
      {more > 0 ? <p className="m-0 mt-2 text-muted">and {more} more in what it read</p> : null}
      <Foot source={source} />
    </div>
  );
}

function ThingLines({ thing, n, spot, headed, first }: { readonly thing: SeenThing; readonly n: number; readonly spot: Spot | undefined; readonly headed: boolean; readonly first: boolean }) {
  const here = spot?.thing === n ? spot : undefined;
  return (
    <div className={headed && !first ? 'mt-2 border-line border-t pt-2' : undefined}>
      {headed && thing.title ? <div className="font-medium">{thing.title}</div> : null}
      {thing.lines.map((line, i) =>
        line.raw && here?.line !== i ? null : (
          <div key={i} className="leading-loose wrap-anywhere">
            {here?.line === i ? <MarkedLine line={line} from={here.from} to={here.to} /> : <MarkedLine line={line} />}
          </div>
        ),
      )}
    </div>
  );
}

/** Whether a thing of the hub's own is still at the version that was read; undefined where nothing can tell. */
function useChanged(source: ShownSource): boolean | undefined {
  const address = source.app === 'vantage' && source.version ? source.address?.split('#')[0] : undefined;
  const { data } = useQuery({
    queryKey: ['source-now', address],
    queryFn: () => send<{ readonly things: readonly { readonly address: string; readonly version?: string }[] }>('GET', `/api/v1/text/list?address=${encodeURIComponent(address!)}`),
    enabled: address !== undefined,
    retry: false,
    staleTime: 30_000,
  });
  const now = data?.things.find((t) => t.address === address)?.version;
  return now === undefined ? undefined : now !== source.version;
}

function Foot({ source }: { readonly source: ShownSource }) {
  const changed = useChanged(source);
  const at = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(source.at));
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-2 border-line border-t pt-2 text-muted">
      <span>
        Read at {at}.{changed === undefined ? '' : changed ? ' Changed since.' : ' Not changed since.'}
      </span>
      {source.link ? (
        <a href={source.link} target="_blank" rel="noopener noreferrer" className="text-accent-ink! no-underline! hover:underline!">
          Open {source.site ? 'the page' : `in ${source.name}`}
        </a>
      ) : null}
      {source.address ? <CopyId id={source.address} className="ms-auto" /> : null}
    </div>
  );
}
