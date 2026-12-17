/**
 * A space's widgets (VAN-5017, VAN-5059 point 12): the parts of its
 * Overview, each drawn from its slice of the space's facts. How it is
 * going opens on a health word and a short story, which the owner may set
 * and the hub drafts until they do. Its work by where it is, with how much
 * sits in review, or small, what moves split by state; its goals, each
 * against its own period's pace; what is next in order, or that nothing is
 * ordered, and the work stuck in review as one cluster with one act; its
 * orders; what came in this week and who filed it; what was decided this
 * week and what waits on the reader's ruling; how long work takes from
 * filed to shipped; the agents on it since last night; and its newest
 * docs. Each small card reads the page it links to. A widget on another
 * space's dashboard, or on a person's own, names the space it shows.
 * Titles wrap and never cut.
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import type { SpaceRef } from '../../../hub/src/web/space-facts.ts';
import type { RoomRun } from '../../../hub/src/web/room.ts';
import { isUnread, type WidgetData } from '../../../hub/src/web/today-model.ts';
import { WIDGETS, type SpaceKind, type WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { HEALTH_WORD, HEALTH_WORDS, STORY_MAX, type OverviewHealth } from '../../../hub/src/web/overview.ts';
import { CLASSES, CLASS_WORD, FORM_ICON, FORM_WORD } from '../../../hub/src/web/room-words.ts';
import { plural } from '../../../hub/src/web/library-model.ts';
import { runHref } from '../../../hub/src/floor/words.ts';
import { calendarDay, whenText } from '../../../hub/src/day.ts';
import { itemHref } from '../../../hub/src/web/item-href.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { dock } from '../frame/dock-store.ts';
import { EmptyState } from '../kit/empty-state.tsx';
import { Icon } from '../kit/icon.tsx';
import { Segmented } from '../kit/controls.tsx';
import { AgentFace, KeyChip, Seal } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { nameOf } from '../lib/people.ts';
import { movesText, OrderList } from '../views/orders.tsx';
import { Few, Head, type More } from './frame.tsx';
import { GoalBars } from './instruments.tsx';
import { Missing } from './pinned.tsx';
import { buildersHref } from '../../../hub/src/floor/words.ts';
import { MOVE_CHIP } from '../../../hub/src/web/order-words.ts';
import { LEAD_DAYS } from '../../../hub/src/web/room-words.ts';
import { orderAt } from '../views/orders.tsx';

/** The space whose page the dashboard is on: its own widgets need not name it. */
export const SpaceHere = createContext<string | undefined>(undefined);

/** How many of a list each size shows before the rest is a press away. */
const KEEP: Readonly<Record<SpaceKind, number>> = { 'space-health': 0, 'space-work': 0, 'space-goals': 4, 'space-incoming': 6, 'space-decided': 4, 'space-lead': 0, 'space-next': 5, 'space-agents': 4, 'space-orders': 3, 'space-docs': 4 };
/** How many rows a small card shows. */
const SMALL = 3;
const keep = (kind: SpaceKind, size: WidgetSize, all: number): number => (size === 'l' ? all : size === 's' ? SMALL : KEEP[kind]);

/** A row of a small card: its title as a link, and one word on where it stands. */
interface MiniRow {
  readonly key: string;
  readonly href: string;
  readonly title: string;
  readonly word: string;
  readonly tone?: 'ask' | 'late' | undefined;
}

function Mini({ rows }: { readonly rows: readonly MiniRow[] }) {
  return (
    <ul className="ov-mini">
      {rows.map((r) => (
        <li key={r.key}>
          <a href={r.href}>{r.title}</a>
          <span className="ov-w" data-tone={r.tone}>
            {r.word}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** One part's frame: its header, naming its space when it is not the page's own. */
function Part({ kind, size, space, title, count, hint, more, children }: { readonly kind: SpaceKind; readonly size: WidgetSize; readonly space: SpaceRef; readonly title?: string; readonly count?: number; readonly hint?: string | undefined; readonly more?: More; readonly children: ReactNode }) {
  const here = useContext(SpaceHere);
  const named = here !== space.slug;
  const name = title ?? WIDGETS[kind].name;
  return (
    <section className={`wg wg-ins wg-sp wg-${kind} wg-${size}`} aria-label={named ? `${name}, ${space.name}` : name}>
      <Head kind={kind} size={size} icon={WIDGETS[kind].icon} title={named ? `${name}: ${space.name}` : name} count={count} hint={hint} {...(more ? { more } : {})} />
      {children}
    </section>
  );
}

const None = ({ children }: { readonly children: string }) => <p className="ov-none">{children}</p>;

const TONE = { 'on track': 'ok', watch: 'warn', 'at risk': 'bad' } as const;

/** The owner sets the word and the story; leaving the story empty brings back the draft. */
function HealthForm({ h, slug, done }: { readonly h: OverviewHealth; readonly slug: string; readonly done: () => void }) {
  const { refresh, say } = useActs();
  const [word, setWord] = useState<string>(h.set ? (h.word ?? '') : '');
  const [story, setStory] = useState(h.set?.story ? h.story.map((p) => p.text).join('') : '');
  const save = (e: React.FormEvent): void => {
    e.preventDefault();
    const w = HEALTH_WORDS.find((x) => x === word) ?? null;
    send('PATCH', `/api/v1/workspaces/${encodeURIComponent(slug)}`, { settings: { status: { word: w, story: story.trim() || null } } })
      .then(() => refresh())
      .then(done)
      .catch((err: Error) => say(err.message || 'That did not save.'));
  };
  return (
    <form className="ov-form" onSubmit={save}>
      <Segmented label="Health word" options={[...HEALTH_WORDS.map((w) => ({ label: HEALTH_WORD[w], value: w, pressed: word === w })), { label: 'Let the hub say', value: '', pressed: word === '' }]} onPick={setWord} />
      <label className="ov-fl" htmlFor={`ov-story-${slug}`}>
        The story, in a few sentences. Leave it empty to use the draft.
      </label>
      <textarea id={`ov-story-${slug}`} rows={3} maxLength={STORY_MAX} value={story} onChange={(e) => setStory(e.target.value)} />
      <div className="ov-fa">
        <button type="submit" className="btn sm primary">
          Save
        </button>
        <button type="button" className="btn sm" onClick={done}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** How it is going: the word, the story with its numbers as links, and, at its large size, who said so. */
export function HealthWidget({ data, size }: { readonly data: WidgetData['space-health']; readonly size: WidgetSize }) {
  const [editing, setEditing] = useState(false);
  if (isUnread(data)) return <Missing kind="space-health" size={size} icon="chart" why={data.missing} />;
  const h = data.health;
  return (
    <Part kind="space-health" size={size} space={data.space}>
      <div className="ov-health">
        {h.word ? (
          <span className="ov-word" data-tone={TONE[h.word]}>
            {HEALTH_WORD[h.word]}
          </span>
        ) : (
          <span />
        )}
        <p className="ov-story">{h.story.map((p, i) => (p.href ? <a key={i} href={p.href}>{p.text}</a> : <span key={i}>{p.text}</span>))}</p>
        {size === 'l' ? (
          <p className="ov-by">
            {h.set ? `Set by ${nameOf(h.set.by)}, ${whenText(h.set.on)}${h.set.story ? '' : '; the story is drafted from the facts'}.` : 'Drafted from the facts.'}
            {h.edit && !editing ? (
              <>
                {' '}
                <button type="button" className="ov-link" onClick={() => setEditing(true)}>
                  {h.set ? 'Change it' : 'Set the word and story yourself'}
                </button>
              </>
            ) : null}
          </p>
        ) : null}
        {editing ? <HealthForm h={h} slug={data.space.slug} done={() => setEditing(false)} /> : null}
      </div>
    </Part>
  );
}

/** The work by where it is: small, how much is in progress; large, four counts, each with a bar of its share. */
export function WorkWidget({ data, size }: { readonly data: WidgetData['space-work']; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="space-work" size={size} icon="board" why={data.missing} />;
  const r = data.room;
  const review = r.review?.n ?? 0;
  const doing = r.counts['in-progress'] ?? 0;
  const more = { href: `${data.space.href}?tab=work`, text: 'The board' };
  if (size === 's') return <Moving data={data} doing={doing} />;
  const said = (c: (typeof CLASSES)[number]): string => (c === 'in-progress' && review ? `${CLASS_WORD[c]}, ${review === doing ? 'all of them' : `${review} of them`} in review` : CLASS_WORD[c]);
  return (
    <Part kind="space-work" size={size} space={data.space} more={more}>
      {r.total ? (
        <div className="ov-shape" role="list" aria-label="The work, by where it is">
          {CLASSES.map((c) => {
            const n = r.counts[c] ?? 0;
            return (
              <div key={c} role="listitem" data-class={c}>
                <b>{n}</b>
                <span>{said(c)}</span>
                <i style={{ width: `${Math.round((n / r.total) * 100)}%` }} />
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState spot="space-work" size={size} />
      )}
    </Part>
  );
}

/** The most states the Moving card splits by; the rest count as one. */
const SPLIT = 3;

/** Small: how much moves, and a bar split by the states it sits in, review in the accent. */
function Moving({ data, doing }: { readonly data: Exclude<WidgetData['space-work'], { readonly missing: string }>; readonly doing: number }) {
  const m = data.room.moving;
  const top = m.slice(0, SPLIT);
  const rest = m.slice(SPLIT).reduce((t, x) => t + x.n, 0);
  const parts = [...top.map((x) => ({ word: x.state.toLowerCase(), n: x.n, review: x.review })), ...(rest ? [{ word: 'other', n: rest, review: undefined }] : [])];
  const of = parts.reduce((t, x) => t + x.n, 0) || 1;
  return (
    <Part kind="space-work" size="s" space={data.space} title="Moving" more={{ href: `${data.space.href}?tab=work&query=${encodeURIComponent('class: in-progress')}`, text: 'Work' }}>
      {doing ? (
        <>
          <p className="ov-big">{doing}</p>
          <span className="ov-split" aria-hidden="true">
            {parts.map((x, i) => (
              <i key={x.word} data-i={i} data-review={x.review ? '' : undefined} style={{ width: `${Math.round((x.n / of) * 100)}%` }} />
            ))}
          </span>
          <ul className="ov-leg">
            {parts.map((x, i) => (
              <li key={x.word}>
                <i data-i={i} data-review={x.review ? '' : undefined} />
                {`${x.n} ${x.word}`}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <None>Nothing is moving now.</None>
      )}
    </Part>
  );
}

export function GoalsPart({ data, size }: { readonly data: WidgetData['space-goals']; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="space-goals" size={size} icon="target" why={data.missing} />;
  const g = data.pace;
  if (!g) return <Part kind="space-goals" size={size} space={data.space}><EmptyState spot="space-goals" size={size} /></Part>;
  if (size === 's')
    return (
      <Part kind="space-goals" size={size} space={data.space} more={{ href: `${data.space.href}/goals`, text: 'Goals' }}>
        {g.rows.length ? <Mini rows={g.rows.slice(0, SMALL).map((x) => ({ key: x.key, href: x.href, title: x.title, word: `${Math.round(x.progress * 100)}%`, tone: x.behind ? 'late' : undefined }))} /> : <EmptyState spot="space-goals" size={size} />}
      </Part>
    );
  return (
    <Part kind="space-goals" size={size} space={data.space} hint={`${plural(g.daysLeft, 'day')} left in ${g.year}`} more={{ href: `${data.space.href}/goals?year=${g.year}`, text: 'Goals' }}>
      {g.rows.length ? <Few items={g.rows} keep={keep('space-goals', size, g.rows.length)} word="goals">{(rows) => <GoalBars g={{ ...g, rows }} />}</Few> : <EmptyState spot="space-goals" size={size} />}
    </Part>
  );
}

export function DecidedWidget({ data, size }: { readonly data: WidgetData['space-decided']; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="space-decided" size={size} icon="record" why={data.missing} />;
  const r = data.room;
  if (size === 's') {
    const rows: MiniRow[] = [...r.ruling.map((d) => ({ key: d.ref, href: d.href, title: d.title, word: 'Your ruling', tone: 'ask' as const })), ...r.decided.map((d) => ({ key: d.ref, href: d.href, title: d.title, word: calendarDay(d.on) }))];
    return (
      <Part kind="space-decided" size={size} space={data.space} more={{ href: `${data.space.href}/records`, text: 'Records' }}>
        {rows.length ? <Mini rows={rows.slice(0, SMALL)} /> : <None>Nothing accepted this week, and nothing waits on you.</None>}
      </Part>
    );
  }
  return (
    <Part kind="space-decided" size={size} space={data.space} count={r.decidedTotal} hint={`this week, ${r.accepted} in all${r.proposed ? `, ${r.proposed} proposed` : ''}`} more={{ href: `${data.space.href}/records`, text: 'Records' }}>
      {r.decided.length ? (
        <Few items={r.decided} keep={keep('space-decided', size, r.decided.length)} word="records">
          {(shown) => (
            <ul className="ov-dec">
              {shown.map((d) => (
                <li key={d.ref}>
                  <Seal status={d.status} />
                  <span>
                    <KeyChip k={d.ref} href={d.href} card={{ title: d.title, mark: { seal: d.status } }} />
                    <a href={d.href}>{d.title}</a>
                  </span>
                  <Time at={d.on}>{calendarDay(d.on)}</Time>
                </li>
              ))}
            </ul>
          )}
        </Few>
      ) : (
        <None>Nothing accepted this week.</None>
      )}
    </Part>
  );
}

/** Next in order, numbered, then what to do when nothing is ordered, then the review cluster. */
export function NextWidget({ data, size }: { readonly data: WidgetData['space-next']; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="space-next" size={size} icon="list" why={data.missing} />;
  const r = data.room;
  const c = r.review;
  const work = `${data.space.href}?tab=work`;
  if (!data.hasWork) return <Part kind="space-next" size={size} space={data.space}><None>This space keeps no work.</None></Part>;
  return (
    <Part kind="space-next" size={size} space={data.space} hint={r.nextTotal ? `${r.next.length} of ${r.nextTotal}${r.ordered ? ', in order' : ''}` : undefined} more={{ href: work, text: 'The board' }}>
      {r.next.length ? (
        <Few items={r.next} keep={keep('space-next', size, r.next.length)} word="items" beyond={{ total: r.nextTotal, href: work, where: 'the board' }}>
          {(shown) => (
            <ol className="ov-next">
              {shown.map((x, i) => (
                <li key={x.key}>
                  <span className="ov-o">{i + 1}</span>
                  <KeyChip k={x.key} href={itemHref(x.workspace, x.key)} card={{ title: x.title, mark: { ring: x.class } }} />
                  <a href={itemHref(x.workspace, x.key)}>{x.title}</a>
                  {typeof x.labels['size'] === 'string' ? <span className="ov-sz">{x.labels['size']}</span> : <span />}
                </li>
              ))}
            </ol>
          )}
        </Few>
      ) : (
        <None>Nothing is waiting to be picked up.</None>
      )}
      {r.nextTotal > 1 && !r.ordered ? (
        <div className="ov-order">
          <span>{`None of the ${r.nextTotal} has an order yet, so agents pick the oldest first.`}</span>
          <a className="btn sm" href={work}>
            Put them in order
          </a>
          <button type="button" className="ov-link" title="Puts the question in Sprout's open conversation, for you to send." onClick={() => dock.handOver(`Propose an order for the ${r.nextTotal} items not started in ${data.space.name}, the most important first, and say why.`)}>
            Ask Sprout to propose one
          </button>
        </div>
      ) : null}
      {c ? (
        <div className="ov-stuck">
          <p>
            <b>{c.n}</b> items sit in review
          </p>
          <p className="ov-sk">{`${c.keys.join(', ')}${c.n > c.keys.length ? `, and ${c.n - c.keys.length} more` : ''}. Each was reported done and waits for a check.`}</p>
          <button type="button" className="btn sm" title="Puts the question in Sprout's open conversation, for you to send." onClick={() => dock.handOver(c.ask)}>
            Review them as a set
          </button>
        </div>
      ) : null}
    </Part>
  );
}

const RUN_LINE: Readonly<Record<RoomRun['state'], string>> = { working: 'Working now.', stopped: 'Stopped before it finished.', finished: 'Finished.' };

function Run({ r }: { readonly r: RoomRun }) {
  return (
    <li data-state={r.state}>
      <AgentFace label={r.agent} live={r.live} size="sm" />
      <span className="ov-rw">
        {r.item ? (
          <>
            <KeyChip k={r.item.key} href={itemHref(r.item.workspace, r.item.key)} />
            <a href={itemHref(r.item.workspace, r.item.key)}>{r.item.title}</a>
          </>
        ) : (
          r.agent
        )}
      </span>
      <Time at={r.at}>{whenText(r.at)}</Time>
      <span className="ov-ra">
        {`${r.agent}, for ${nameOf(r.for)}. `}
        {r.summary ?? RUN_LINE[r.state]} <a href={runHref(r.id)}>{r.state === 'stopped' ? 'See where it stopped' : "See the agent's work"}</a>
      </span>
    </li>
  );
}

export function AgentsPart({ data, size }: { readonly data: WidgetData['space-agents']; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="space-agents" size={size} icon="bot" why={data.missing} />;
  const runs = data.room.agents;
  return (
    <Part kind="space-agents" size={size} space={data.space} hint="since last night, newest first" more={{ href: buildersHref(data.space.slug), text: 'Orchestrate' }}>
      {runs.length ? (
        <Few items={runs} keep={keep('space-agents', size, runs.length)} word="runs">
          {(shown) => (
            <ul className="ov-runs">
              {shown.map((x) => (
                <Run key={x.id} r={x} />
              ))}
            </ul>
          )}
        </Few>
      ) : (
        data.hasWork ? <None>No agent has worked here since last night.</None> : <EmptyState spot="space-agents" size={size} />
      )}
    </Part>
  );
}

export function OrdersWidget({ data, size }: { readonly data: WidgetData['space-orders']; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="space-orders" size={size} icon="send" why={data.missing} />;
  const v = data.orders;
  const more = { href: `${data.space.href}/orchestrate`, text: 'Orchestrate' };
  if (size === 's') {
    const moving = v.rows.filter((o) => o.move && o.move !== 'held').slice(0, SMALL);
    return (
      <Part kind="space-orders" size={size} space={data.space} more={more}>
        {moving.length ? <Mini rows={moving.map((o) => ({ key: o.key, href: o.href, title: o.title, word: o.move === 'person' ? MOVE_CHIP.person : orderAt(o), tone: o.move === 'person' ? 'ask' : undefined }))} /> : <None>No order moves on its work now.</None>}
      </Part>
    );
  }
  return (
    <Part kind="space-orders" size={size} space={data.space} hint={`on its work: ${movesText(v)}`} more={more}>
      {v.rows.length ? (
        <Few items={v.rows} keep={keep('space-orders', size, v.rows.length)} word="orders">
          {(rows) => <OrderList v={{ ...v, rows }} />}
        </Few>
      ) : (
        <None>No orders wait on its work.</None>
      )}
    </Part>
  );
}

/** What was filed this week, newest first, each with who filed it. */
export function IncomingWidget({ data, size }: { readonly data: WidgetData['space-incoming']; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="space-incoming" size={size} icon="inbox" why={data.missing} />;
  const r = data.room;
  const rows = r.incoming.slice(0, keep('space-incoming', size, r.incoming.length));
  return (
    <Part kind="space-incoming" size={size} space={data.space} {...(r.incomingTotal ? { hint: `${r.incomingTotal} this week` } : {})} more={{ href: `${data.space.href}?tab=work`, text: 'Work' }}>
      {rows.length ? <Mini rows={rows.map((x) => ({ key: x.key, href: itemHref(x.workspace, x.key), title: x.title, word: x.asker ? nameOf(x.asker) : 'The hub' }))} /> : <None>Nothing was filed this week.</None>}
    </Part>
  );
}

/** The middle time from filed to shipped, against the same span before it. */
export function LeadWidget({ data, size }: { readonly data: WidgetData['space-lead']; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="space-lead" size={size} icon="clock" why={data.missing} />;
  const l = data.room.lead;
  const days = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;
  const then = l?.before === undefined ? '' : l.before === l.days ? ` The same as the ${LEAD_DAYS} days before.` : ` ${l.days < l.before ? 'Down' : 'Up'} from ${l.before}.`;
  return (
    <Part kind="space-lead" size={size} space={data.space} more={{ href: `${data.space.href}?tab=analytics`, text: 'Analytics' }}>
      {l ? (
        <>
          <p className="ov-big">{days(l.days)}</p>
          <p className="ov-line">{`Filed to shipped, last ${LEAD_DAYS} days.${then}`}</p>
        </>
      ) : (
        <EmptyState spot="space-lead" size={size} />
      )}
    </Part>
  );
}

export function DocsWidget({ data, size }: { readonly data: WidgetData['space-docs']; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="space-docs" size={size} icon="page" why={data.missing} />;
  const docs = data.docs.slice(0, keep('space-docs', size, data.docs.length));
  return (
    <Part kind="space-docs" size={size} space={data.space} {...(data.docsTotal ? { hint: `${data.docsTotal}, the newest first`, more: { href: `/library?space=${encodeURIComponent(data.space.slug)}`, text: 'All docs' } } : {})}>
      {docs.length ? (
        <ul className={`ov-docs${size === 'l' ? '' : ' one'}`}>
          {docs.map((d) => (
            <li key={d.slug}>
              <Icon name={FORM_ICON[d.form]} size={14} />
              <a href={`${data.space.href}/${encodeURIComponent(d.slug)}`}>{d.name}</a>
              <span>{FORM_WORD[d.form]}</span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState spot="space-docs" size={size} />
      )}
    </Part>
  );
}
