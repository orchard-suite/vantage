/**
 * A space's Overview (VAN-5017, VAN-5044 point 5; room-page.ts reads it).
 * It opens on how it is going: a health word and a short story, which the
 * owner may set and the hub drafts until they do. Then its work by where
 * it is, with how much sits in review; its goals, each against its own period's pace;
 * what is next in order, or that nothing is ordered; the work stuck in
 * review as one cluster with one act; and, to close, what was decided
 * this week, the agents on it since last night, and the newest docs.
 * The orders that wait on its work sit under Next, each with whose move
 * it is and the newest line of its log.
 * Titles wrap and never cut: on a narrower screen the columns stack.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { RoomRun } from '../../../hub/src/web/room.ts';
import { HEALTH_WORD, HEALTH_WORDS, STORY_MAX, type OverviewHealth } from '../../../hub/src/web/overview.ts';
import { CLASSES, CLASS_WORD, FORM_ICON, FORM_WORD } from '../../../hub/src/web/room-words.ts';
import { plural } from '../../../hub/src/web/library-model.ts';
import { runHref } from '../../../hub/src/floor/words.ts';
import { calendarDay, whenText } from '../../../hub/src/day.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { dock } from '../frame/dock-store.ts';
import { Icon } from '../kit/icon.tsx';
import { Segmented } from '../kit/controls.tsx';
import { AgentFace, KeyChip, Seal } from '../kit/marks.tsx';
import { nameOf } from '../lib/people.ts';
import { Scopes, SpaceAbove, SpaceBadges, SpaceHeader } from './space-head.tsx';
import { GoalBars } from '../widgets/instruments.tsx';
import { Time } from '../kit/time.tsx';
import { itemHref } from '../../../hub/src/web/item-href.ts';
import { movesText, OrderList } from './orders.tsx';

type Room = ViewOf<'room'>;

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
      <label className="ov-fl" htmlFor="ov-story">
        The story, in a few sentences. Leave it empty to use the draft.
      </label>
      <textarea id="ov-story" rows={3} maxLength={STORY_MAX} value={story} onChange={(e) => setStory(e.target.value)} />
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

/** How it is going: the word, the story with its numbers as links, and who said so. */
function Health({ h, slug }: { readonly h: OverviewHealth; readonly slug: string }) {
  const [editing, setEditing] = useState(false);
  return (
    <section className="ov-health" aria-label="How it is going">
      {h.word ? (
        <span className="ov-word" data-tone={TONE[h.word]}>
          {HEALTH_WORD[h.word]}
        </span>
      ) : (
        <span />
      )}
      <p className="ov-story">{h.story.map((p, i) => (p.href ? <a key={i} href={p.href}>{p.text}</a> : <span key={i}>{p.text}</span>))}</p>
      <p className="ov-by">
        {h.set ? `Set by ${nameOf(h.set.by)}, ${whenText(h.set.on)}${h.set.story ? '' : '; the story is drafted from the facts below'}.` : 'Drafted from the facts below.'}
        {h.edit && !editing ? (
          <>
            {' '}
            <button type="button" className="ov-link" onClick={() => setEditing(true)}>
              {h.set ? 'Change it' : 'Set the word and story yourself'}
            </button>
          </>
        ) : null}
      </p>
      {editing ? <HealthForm h={h} slug={slug} done={() => setEditing(false)} /> : null}
    </section>
  );
}

/** The work by where it is: four counts, each with a bar of its share; in progress says how much sits in review. */
function Shape({ r }: { readonly r: Room['room'] }) {
  if (!r.total) return null;
  const review = r.review?.n ?? 0;
  const doing = r.counts['in-progress'] ?? 0;
  const said = (c: (typeof CLASSES)[number]): string => (c === 'in-progress' && review ? `${CLASS_WORD[c]}, ${review === doing ? 'all of them' : `${review} of them`} in review` : CLASS_WORD[c]);
  return (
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
  );
}

/** A section under a serif heading, with a few words beside it and a link to all of it. */
function Sect({ id, title, sub, all, children }: { readonly id: string; readonly title: string; readonly sub?: string | undefined; readonly all?: { readonly href: string; readonly text: string }; readonly children: React.ReactNode }) {
  return (
    <section className="ov-sect" aria-labelledby={id}>
      <div className="ov-sh">
        <h2 id={id}>{title}</h2>
        {sub ? <span className="ov-ss">{sub}</span> : null}
        {all ? (
          <a className="ov-all" href={all.href}>
            {all.text}
            <Icon name="right" size={12} />
          </a>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** Next in order, numbered, then what to do when nothing is ordered, then the review cluster. */
function Next({ r, work, name }: { readonly r: Room['room']; readonly work: string; readonly name: string }) {
  const c = r.review;
  return (
    <Sect id="ov-next" title="Next" sub={r.nextTotal ? `${r.next.length} of ${r.nextTotal}${r.ordered ? ', in order' : ''}` : undefined} all={{ href: work, text: 'The board' }}>
      {r.next.length ? (
        <ol className="ov-next">
          {r.next.map((x, i) => (
            <li key={x.key}>
              <span className="ov-o">{i + 1}</span>
              <KeyChip k={x.key} href={itemHref(x.workspace, x.key)} card={{ title: x.title, mark: { ring: x.class } }} />
              <a href={itemHref(x.workspace, x.key)}>{x.title}</a>
              {typeof x.labels['size'] === 'string' ? <span className="ov-sz">{x.labels['size']}</span> : <span />}
            </li>
          ))}
        </ol>
      ) : (
        <p className="ov-none">Nothing is waiting to be picked up.</p>
      )}
      {r.nextTotal > 1 && !r.ordered ? (
        <div className="ov-order">
          <span>{`None of the ${r.nextTotal} has an order yet, so agents pick the oldest first.`}</span>
          <a className="btn sm" href={work}>
            Put them in order
          </a>
          <button type="button" className="ov-link" title="Puts the question in Sprout's open conversation, for you to send." onClick={() => dock.handOver(`Propose an order for the ${r.nextTotal} items not started in ${name}, the most important first, and say why.`)}>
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
    </Sect>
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

export function RoomView({ view: m }: { readonly view: Room }) {
  const r = m.room;
  const h = m.head;
  const base = `/w/${encodeURIComponent(h.slug)}`;
  const work = `${base}?tab=work`;
  return (
    <div className="room ov">
      <SpaceAbove h={h} />
      <SpaceHeader h={h} sub={[h.where ?? '', <SpaceBadges key="b" h={h} />]} />
      {m.hasWork ? (
        <div className="room-views">
          <Segmented
            label="View"
            options={[
              { label: 'Overview', icon: 'layers', href: base, pressed: true },
              { label: 'Boards', icon: 'board', href: work },
            ]}
          />
        </div>
      ) : null}
      <Health h={m.health} slug={h.slug} />
      <Shape r={r} />
      <div className="ov-cols">
        <div>
          {m.pace && m.goals ? (
            <Sect id="ov-goals" title={`${m.pace.year} goals`} sub={`${plural(m.pace.daysLeft, 'day')} left; each tick is where that goal's own period stands`} all={{ href: `${base}/goals?year=${m.pace.year}`, text: 'All goals' }}>
              {m.pace.rows.length ? <GoalBars g={m.pace} /> : <p className="ov-none">{`No goals for ${m.pace.year} yet.`}</p>}
            </Sect>
          ) : null}
          {m.hasWork ? <Next r={r} work={work} name={h.name} /> : null}
          {m.orders ? (
            <Sect id="ov-orders" title="Orders" sub={`on this space's work: ${movesText(m.orders)}`}>
              <OrderList v={m.orders} />
            </Sect>
          ) : null}
        </div>
        <div>
          <Sect id="ov-dec" title="Decided" sub={`${r.decidedTotal} this week, ${r.accepted} in all${r.proposed ? `, ${r.proposed} proposed` : ''}`} all={{ href: `${base}/records`, text: 'Records' }}>
            {r.decided.length ? (
              <ul className="ov-dec">
                {r.decided.map((d) => (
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
            ) : (
              <p className="ov-none">Nothing accepted this week.</p>
            )}
          </Sect>
          {m.hasWork ? (
            <Sect id="ov-agents" title="Agents on it" sub="since last night, newest first" all={{ href: `/floor?space=${encodeURIComponent(h.slug)}`, text: 'Agents' }}>
              {r.agents.length ? (
                <ul className="ov-runs">
                  {r.agents.map((x) => (
                    <Run key={x.id} r={x} />
                  ))}
                </ul>
              ) : (
                <p className="ov-none">No agent has worked here since last night.</p>
              )}
            </Sect>
          ) : null}
        </div>
      </div>
      <Sect id="ov-docs" title="Docs" sub={m.docsTotal ? `${m.docsTotal}, the newest first` : undefined} {...(m.docsTotal ? { all: { href: `/library?space=${encodeURIComponent(h.slug)}`, text: 'All docs' } } : {})}>
        {m.docs.length ? (
          <ul className="ov-docs">
            {m.docs.map((d) => (
              <li key={d.slug}>
                <Icon name={FORM_ICON[d.form]} size={14} />
                <a href={`${base}/${encodeURIComponent(d.slug)}`}>{d.name}</a>
                <span>{FORM_WORD[d.form]}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ov-none">No documents yet. Your agent can make one, or click New.</p>
        )}
      </Sect>
      {h.scopes.length ? (
        <section className="room-about" aria-label="About this space">
          <Scopes scopes={h.scopes} />
        </section>
      ) : null}
    </div>
  );
}
