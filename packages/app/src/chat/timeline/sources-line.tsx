/**
 * What an answer rests on, in one quiet line (VANW-7618). Closed, it names
 * the apps by their icons and says how many searches ran and what did not
 * answer. Open, it lists each thing that was read with the number its facts
 * carry, each search told as a search, and each app that was not reached,
 * with what mends it. A thing opens beside the chat; its id is one press
 * away and never on show. On a phone the list is a sheet.
 */
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useState, type MouseEvent, type ReactNode } from 'react';
import { useCopy } from '../lib/use-copy.ts';
import { useMediaQuery } from '../lib/use-media-query.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { ChevronRightIcon } from '../ui/icons.tsx';
import { LAYER } from '../ui/layers.ts';
import { SourceIcon, AppIcon } from './source-icon.tsx';
import { NUMBER } from './source-number.tsx';
import { useSourceActs } from './source-context.ts';
import { appsOf, counted, manyWords, matchesSaid, readItems, whereOf, type ShownSource, type SourceItem } from './sources.ts';
import { formatChatTimestampTooltip } from './timestamp-format.ts';

const PHONE = '(max-width: 639px)';
const NAMES = { wide: 3, phone: 2 } as const;
/** So many matches of a search show before the rest are asked for. */
const MATCHES_SHOWN = 8;

const atTime = (at: string): string => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(at));

export function SourcesLine({ sources }: { readonly sources: readonly ShownSource[] }) {
  const phone = useMediaQuery(PHONE);
  const [open, setOpen] = useState(false);
  const reads = sources.filter((s) => s.how === 'read');
  const line = (
    <button type="button" aria-expanded={phone ? undefined : open} aria-haspopup={phone ? 'dialog' : undefined} data-scroll-anchor-ignore onClick={() => setOpen(!open)} className="-mx-2 flex w-[calc(100%+var(--spacing)*4)] cursor-pointer flex-wrap items-center gap-x-1.5 gap-y-1 rounded-m border-0 bg-transparent px-2 py-1.75 text-left font-sans text-m text-muted hover:bg-hover pointer-coarse:min-h-11">
      {reads.length ? (
        phone ? <Reads sources={sources} reads={reads} phone /> : (
          <>
            {/* A chat as narrow as a phone, beside its panel or in the dock, says the short form, so the line stays one line. */}
            <span className="contents @max-[440px]:hidden"><Reads sources={sources} reads={reads} phone={false} /></span>
            <span className="hidden @max-[440px]:contents"><Reads sources={sources} reads={reads} phone /></span>
          </>
        )
      ) : <Unread sources={sources} />}
      <ChevronRightIcon className={cn('ms-auto size-3.5', open && !phone && 'rotate-90')} />
    </button>
  );
  return (
    <div data-row="read" className="@container px-1">
      {line}
      {phone ? <Sheet open={open} onClose={() => setOpen(false)}><SourceList sources={sources} phone onOpened={() => setOpen(false)} /></Sheet> : open ? <SourceList sources={sources} phone={false} /> : null}
    </div>
  );
}

const Name = ({ of, name }: { readonly of: ShownSource; readonly name: string }) => (
  <span className="me-1 inline-flex min-w-0 items-center gap-1.25 text-ink">
    <AppIcon of={of} />
    <span className="truncate">{name}</span>
  </span>
);

/** The closed line of an answer that read something. */
function Reads({ sources, reads, phone }: { readonly sources: readonly ShownSource[]; readonly reads: readonly ShownSource[]; readonly phone: boolean }) {
  const apps = appsOf(reads);
  const most = phone ? NAMES.phone : NAMES.wide;
  const searches = sources.filter((s) => s.how === 'search').length;
  const missed = sources.filter((s) => s.how === 'missed').length;
  const more = apps.length - most;
  const rest = [
    ...(apps.length === 1 ? [`· ${counted(reads.length, 'source')}`] : more > 0 ? [`and ${more} more`] : []),
    ...(searches && !phone ? [`· ${counted(searches, 'search', 'searches')}`] : []),
    ...(missed ? [`· ${missed} not reached`] : []),
  ].join(' ');
  return (
    <>
      {apps.slice(0, most).map((a) => (
        <Name key={a.key} of={a.of} name={a.name} />
      ))}
      {rest ? <span>{rest}</span> : null}
    </>
  );
}

/** The closed line of an answer that opened nothing: it says so first. */
function Unread({ sources }: { readonly sources: readonly ShownSource[] }) {
  const searches = sources.filter((s) => s.how === 'search');
  const missed = sources.filter((s) => s.how === 'missed').length;
  const found = searches.reduce((n, s) => n + (s.count ?? 0), 0);
  return (
    <>
      <span className="font-medium text-ink">No sources opened</span>
      {searches.length ? <span>· searched</span> : null}
      {appsOf(searches).map((a) => (
        <Name key={a.key} of={a.of} name={a.name} />
      ))}
      {searches.length ? <span>· {found ? counted(found, 'match', 'matches') : 'no matches'}</span> : null}
      {missed ? <span>· {missed} not reached</span> : null}
    </>
  );
}

function Sheet({ open, onClose, children }: { readonly open: boolean; readonly onClose: () => void; readonly children: ReactNode }) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(now) => (now ? undefined : onClose())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className={cn(LAYER.dialog, 'fixed inset-0 bg-scrim transition-opacity duration-(--d-2) ease-out data-starting-style:opacity-0 data-ending-style:opacity-0')} />
        <DialogPrimitive.Popup aria-label="What this answer rests on" className={cn(LAYER.dialog, 'fixed inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto overscroll-contain rounded-t-2xl border-line border-t bg-raise px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] font-sans text-ink text-m shadow-3 outline-none transition-[translate] duration-(--d-2) ease-out data-starting-style:translate-y-full data-ending-style:translate-y-full')}>
          {children}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

interface ListProps {
  readonly sources: readonly ShownSource[];
  readonly phone: boolean;
  /** A source was opened beside the chat, over which a sheet would lie. */
  readonly onOpened?: () => void;
}

function SourceList({ sources, phone, onOpened }: ListProps) {
  const items = readItems(sources);
  const searches = sources.filter((s) => s.how === 'search');
  const missed = sources.filter((s) => s.how === 'missed');
  const row = { phone, ...(onOpened ? { onOpened } : {}) };
  return (
    <div className="text-ink text-m">
      <Group title="Read" shown={items.length > 0}>
        {items.map((item, i) => ('one' in item ? <ReadItem key={i} source={item.one} {...row} /> : <Repeats key={i} item={item} {...row} />))}
      </Group>
      <Group title="Searched" shown={searches.length > 0}>
        {searches.map((s) => (
          <Search key={s.index + s.turn} source={s} {...row} />
        ))}
      </Group>
      <Group title="Not reached" shown={missed.length > 0}>
        {missed.map((s) => (
          <Missed key={s.index + s.turn} source={s} {...row} />
        ))}
      </Group>
    </div>
  );
}

function Group({ title, shown, children }: { readonly title: string; readonly shown: boolean; readonly children: ReactNode }) {
  if (!shown) return null;
  return (
    <section aria-label={title}>
      <h3 className="m-0 pt-3 pb-1.5 font-medium text-muted text-s">{title}</h3>
      {children}
    </section>
  );
}

function Row({ number, icon, title, says, end, phone, children }: { readonly number?: number | undefined; readonly icon: ReactNode; readonly title: ReactNode; readonly says: ReactNode; readonly end?: ReactNode; readonly phone: boolean; readonly children?: ReactNode }) {
  return (
    <div className="group/source border-line border-t py-2.25">
      <div className={cn('grid items-start gap-x-2.5', phone ? 'grid-cols-[22px_20px_minmax(0,1fr)]' : 'grid-cols-[22px_20px_minmax(0,1fr)_auto]')}>
        <span className={number === undefined ? undefined : cn(NUMBER, 'mt-0.75 px-0 text-center')}>{number}</span>
        {icon}
        <div className="min-w-0">
          <div className="font-medium wrap-anywhere">{title}</div>
          <div className="text-muted wrap-anywhere">{says}</div>
          {phone && end ? <div className="pt-1.5">{end}</div> : null}
        </div>
        {phone ? null : <div className="flex min-h-6 items-center whitespace-nowrap text-muted">{end}</div>}
      </div>
      {children}
    </div>
  );
}

const LINK = 'cursor-pointer border-0 bg-transparent p-0 text-left font-medium font-sans text-accent-ink! text-m no-underline! wrap-anywhere hover:underline!';
const plainPress = (e: MouseEvent): boolean => !(e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0);

/** A source's title: a press opens it beside the chat; a press that asks for a new tab gets its page. */
function Title({ source, onOpened }: { readonly source: ShownSource; readonly onOpened?: (() => void) | undefined }) {
  const { open } = useSourceActs();
  const press = (): void => {
    onOpened?.();
    open(source);
  };
  if (!source.link) return <button type="button" className={LINK} onClick={press}>{source.title}</button>;
  return (
    <a
      href={source.link}
      target="_blank"
      rel="noopener noreferrer"
      className={LINK}
      onClick={(e) => {
        if (!plainPress(e)) return;
        e.preventDefault();
        press();
      }}
    >
      {source.title}
    </a>
  );
}

/** Where a source is; a file's home by its icon too. */
function Where({ source, phone }: { readonly source: ShownSource; readonly phone: boolean }) {
  const time = phone ? `, ${atTime(source.at)}` : '';
  if (!source.file) return <>{whereOf(source)}{time}</>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <AppIcon of={source} />
      <span>{whereOf(source)}{time}</span>
    </span>
  );
}

/** A thing's id, for whoever needs the exact record. */
export function CopyId({ id, className }: { readonly id: string; readonly className?: string }) {
  const { copy, copied } = useCopy(() => undefined);
  return (
    <Button variant="outline" size="xs" className={className} onClick={() => copy(id)}>
      {copied ? 'Copied' : 'Copy ID'}
    </Button>
  );
}

function ReadItem({ source, phone, onOpened }: { readonly source: ShownSource } & Omit<ListProps, 'sources'>) {
  const id = source.address;
  const time = (
    <time dateTime={source.at} title={`Read ${formatChatTimestampTooltip(source.at)}`}>
      {atTime(source.at)}
    </time>
  );
  // The id takes the time's place while the row is pointed at or in use; a finger finds it beside the open source.
  const end = phone ? null : id ? (
    <span className="grid justify-items-end *:col-start-1 *:row-start-1">
      <span className="group-focus-within/source:opacity-0 group-hover/source:opacity-0">{time}</span>
      <CopyId id={id} className="opacity-0 focus-visible:opacity-100 group-focus-within/source:opacity-100 group-hover/source:opacity-100 pointer-coarse:hidden" />
    </span>
  ) : (
    time
  );
  return <Row number={source.number} icon={<SourceIcon source={source} />} title={<Title source={source} onOpened={onOpened} />} says={<Where source={source} phone={phone} />} end={end} phone={phone} />;
}

/** Things that repeat, as one row with their count. */
function Repeats({ item, phone, onOpened }: { readonly item: Extract<SourceItem, { many: unknown }> } & Omit<ListProps, 'sources'>) {
  const [all, setAll] = useState(false);
  const first = item.many[0]!;
  return (
    <Row
      icon={first.file ? <AppIcon of={first} size={20} /> : <SourceIcon source={first} />}
      title={manyWords(item.many)}
      says={first.site ? `On ${first.site}` : `In ${first.name}`}
      end={<More open={all} show="Show all" hide="Show fewer" onToggle={() => setAll(!all)} />}
      phone={phone}
    >
      {all ? <Inner>{item.many.map((s) => <li key={s.index}><Title source={s} onOpened={onOpened} /></li>)}</Inner> : null}
    </Row>
  );
}

const Inner = ({ children }: { readonly children: ReactNode }) => <ul className="m-0 list-none space-y-1.5 ps-15.5 pt-2">{children}</ul>;

const More = ({ open, show, hide, onToggle }: { readonly open: boolean; readonly show: string; readonly hide: string; readonly onToggle: () => void }) => (
  <button type="button" aria-expanded={open} onClick={onToggle} className="cursor-pointer border-0 bg-transparent p-0 font-sans text-accent-ink text-m hover:underline pointer-coarse:min-h-8">
    {open ? hide : show}
  </button>
);

/** A search, told as one: its words, how much they matched, and whether any of it was opened. A match is no proof. */
function Search({ source, phone }: { readonly source: ShownSource } & Omit<ListProps, 'sources'>) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const matches = source.matches ?? [];
  const shown = all ? matches : matches.slice(0, MATCHES_SHOWN);
  const beyond = (source.count ?? 0) - matches.length;
  return (
    <Row number={source.number} icon={<SourceIcon source={source} />} title={`“${source.title}” in ${source.name === 'The web' ? 'the web' : source.name}`} says={matchesSaid(source)} end={matches.length ? <More open={open} show="Show matches" hide="Hide matches" onToggle={() => setOpen(!open)} /> : null} phone={phone}>
      {open ? (
        <Inner>
          {shown.map((m, i) => (
            <li key={i} className="wrap-anywhere">
              {m.link ? (
                <a href={m.link} target="_blank" rel="noopener noreferrer" className={LINK}>
                  {m.title}
                </a>
              ) : (
                <span className="font-medium">{m.title}</span>
              )}
              {m.what ? <span className="text-muted">, {m.what.toLowerCase()}</span> : null}
            </li>
          ))}
          {matches.length > shown.length ? (
            <li>
              <More open={false} show={`Show ${matches.length - shown.length} more`} hide="" onToggle={() => setAll(true)} />
            </li>
          ) : beyond > 0 ? (
            <li className="text-muted">and {beyond} more that the search did not list</li>
          ) : null}
        </Inner>
      ) : null}
    </Row>
  );
}

/** An app that did not answer, why, and the press that mends it. */
function Missed({ source, phone, onOpened }: { readonly source: ShownSource } & Omit<ListProps, 'sources'>) {
  const { say } = useSourceActs();
  const [asked, setAsked] = useState(false);
  const signIn = source.mend === 'sign-in';
  const retry = (): void => {
    setAsked(true);
    onOpened?.();
    say?.(signIn ? `My sign-in to ${source.title} ran out. Help me sign in again, then try ${source.title} again.` : `Try ${source.title} again.`);
  };
  return (
    <Row
      icon={<SourceIcon source={source} />}
      title={`${source.title} did not answer`}
      says={`So nothing here rests on it.${source.why ? ` ${source.why}` : ''}`}
      end={
        source.mend && say ? (
          <Button variant="outline" size="xs" disabled={asked} onClick={retry} {...(signIn && source.signIn && !asked ? { render: <a href={source.signIn} target="_blank" rel="noopener noreferrer" /> } : {})}>
            {signIn ? 'Sign in and retry' : 'Try again'}
          </Button>
        ) : null
      }
      phone={phone}
    />
  );
}
