/**
 * The side column of an item's page (VAN-5084): the few facts a reader
 * asks of any work (who owns it, who works on it, when it is planned for,
 * its size, and when it should be done), the rest of its facts in one
 * fold, then every link it has by relation, each target with its state.
 * Work that ended says when, and what proves it.
 */
import { useState, type FormEvent } from 'react';
import { WaitsOn } from './item-waits-on.tsx';
import type { ItemModel, Prop } from '../../../hub/src/web/item-model.ts';
import type { Asking } from '../../../hub/src/web/public-item.ts';
import type { LinkGroup } from '../../../hub/src/tracking/related.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { useFrame } from '../lib/frame.ts';
import { FindThing, ThingLink } from './catalog-link.tsx';
import { Icon } from '../kit/icon.tsx';
import { SproutFace } from '../frame/sprout-face.tsx';
import { AgentLine, Nobody, PersonFace, PersonLine, PersonName, Ring } from '../kit/marks.tsx';
import { HoldersFact, OwnerFact } from './item-assign.tsx';
import { AskedBy } from './item-askers.tsx';
import { UnsnoozeButton } from './snooze-menu.tsx';
import { Delegation } from './item-runs.tsx';
import { Fact, GoFact } from './item-lead.tsx';
import { Fold } from './item-fold.tsx';
import { AddPart } from './item-parts.tsx';
import { Question } from './item-sections.tsx';
import { FeatureFact } from './item-feature.tsx';
import { LookFact, TypedFact } from './item-typed.tsx';
import { standsText } from '../../../hub/src/tracking/came-words.ts';
import { toWho } from '../../../hub/src/auth/address.ts';

/** How many targets of one relation the rail lists before it offers the rest. */
const SHOWN = 5;

/** The side rows the rail's own facts already say. */
const SAID = new Set(['Owner', 'Assignee', 'Working on it', 'Asked by', 'Also asked', 'Filed by', 'Reporter', 'State', 'Size', 'Horizon', 'When']);

/** Who filed it, when, and how, and how they stand in the space (VAN-5039). */
function Filed({ m }: { readonly m: ItemModel }) {
  const f = m.filing;
  const name = (who: string): string | undefined => (m.me && toWho(who) === m.me ? 'You' : undefined);
  if (!m.asker) return <>{m.filed}</>;
  return (
    <span>
        {f?.filedBy ? (
          <>
            <PersonName who={f.filedBy}>{name(f.filedBy)}</PersonName> for{' '}
          </>
        ) : null}
        <PersonName who={m.asker}>{name(m.asker)}</PersonName>, {m.filed}
        {f?.how ? `, ${f.how}` : ''}
        {f?.stands && !f.mine && !m.source ? `. ${standsText(f.stands, m.lane)}` : ''}
        {f?.unmet ? '. They never signed in, so they hear by mail' : ''}
    </span>
  );
}

/** The day it starts and the day it is due (VAN-3140): one fact, and for a reader who may set them, one form that sends both. */
function Days({ m }: { readonly m: ItemModel }) {
  const w = useWrite();
  const [open, setOpen] = useState(false);
  const d = m.days;
  const words = [d.start ? `Starts ${d.start}` : '', d.due ? `Due ${d.due}` : ''].filter(Boolean).join(', ');
  if (!d.edit) return words ? <Fact label="Dates">{words}</Fact> : null;
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const day = (name: string): string | null => String(f.get(name) ?? '') || null;
    void w.run('PUT', '/api/v1/items', { item: m.key, labels: { start: day('start'), due: day('due') } }).then((ok) => ok && setOpen(false));
  };
  return (
    <Fact label="Dates">
      <button type="button" className={words ? 'it-fact-btn' : 'it-fact-btn none'} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="clock" size={13} />
        {words || 'Set dates'}
      </button>
      {open ? (
        <form className="work-move it-note it-days" onSubmit={submit}>
          <label>
            Starts <input className="field" type="date" name="start" defaultValue={d.start ?? ''} />
          </label>
          <label>
            Due <input className="field" type="date" name="due" defaultValue={d.due ?? ''} />
          </label>
          <button className="btn sm primary" disabled={w.busy}>
            Save dates
          </button>
          <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <WriteError text={w.error} />
        </form>
      ) : null}
    </Fact>
  );
}

/** What a worked-out horizon says, and why: its plan sets it. */
const HORIZON_TEXT: Readonly<Record<string, string>> = { now: 'Now, in a running plan', next: 'Next, in a draft plan', later: 'Later, in no plan' };

/** What a choice says when nothing is picked. */
const NONE_TEXT: Readonly<Record<string, string>> = { size: 'Not sized' };

/** A choice label the reader may set (priority, size): the value it has, changed in place with one put, the same the board's drop and an agent send. */
function ChoiceFact({ item, c }: { readonly item: string; readonly c: ItemModel['choices'][number] }) {
  const w = useWrite();
  const label = `${c.title.charAt(0).toUpperCase()}${c.title.slice(1)}`;
  if (c.several) return <SeveralFact item={item} c={c} label={label} />;
  return (
    <Fact label={label}>
      <select className="field it-choice" aria-label={label} value={c.value ?? ''} disabled={w.busy} onChange={(e) => void w.run('PUT', '/api/v1/items', { item, labels: { [c.name]: e.target.value || null } })}>
        <option value="">{NONE_TEXT[c.name] ?? `No ${label.toLowerCase()}`}</option>
        {c.options.map((o) => (
          <option key={o} value={o} title={c.hints?.[o]}>
            {`${o.charAt(0).toUpperCase()}${o.slice(1)}`}
          </option>
        ))}
      </select>
      <WriteError text={w.error} />
    </Fact>
  );
}

/** What joins the values of a choice that holds several, as the hub keeps them. */
const SEVERAL_JOIN = ', ';

/** A choice that holds several, as a tracker's components do: each value it holds pressed, and a press adds or takes off one. The ones it does not hold wait behind Add, since a tracker's list may be long. */
function SeveralFact({ item, c, label }: { readonly item: string; readonly c: ItemModel['choices'][number]; readonly label: string }) {
  const w = useWrite();
  const held = (c.value ?? '').split(SEVERAL_JOIN).filter(Boolean);
  const put = (next: readonly string[]): void => void w.run('PUT', '/api/v1/items', { item, labels: { [c.name]: next.join(SEVERAL_JOIN) || null } });
  const rest = c.options.filter((o) => !held.includes(o));
  return (
    <Fact label={label}>
      {held.length ? (
        <div className="whoseg" role="group" aria-label={label}>
          {held.map((v) => (
            <button key={v} type="button" aria-pressed title={`Take ${v} off`} disabled={w.busy} onClick={() => put(held.filter((h) => h !== v))}>
              {v}
            </button>
          ))}
        </div>
      ) : null}
      {rest.length ? (
        <select className="field it-choice" aria-label={`Add to ${label.toLowerCase()}`} value="" disabled={w.busy} onChange={(e) => put([...held, e.target.value])}>
          <option value="">{held.length ? 'Add another' : `No ${label.toLowerCase()}`}</option>
          {rest.map((o) => (
            <option key={o} value={o} title={c.hints?.[o]}>
              {o}
            </option>
          ))}
        </select>
      ) : null}
      <WriteError text={w.error} />
    </Fact>
  );
}

/** Where the space's work is listed by one tag: its Work tab with the query `tag: <word>`. */
const tagHref = (m: ItemModel, tag: string): string | undefined => (m.href?.includes('/work/') ? `${m.href.slice(0, m.href.indexOf('/work/'))}?tab=work&query=${encodeURIComponent(`tag: ${tag}`)}` : undefined);

/**
 * Its tags (VAN-3219). A reader who may set them sees each tag its space keeps as a toggle, pressed when the item
 * carries it, with its hint on hover; a press sends the whole set. Anyone else sees the tags it carries, each a link
 * to the space's work with that tag. Nothing shows where it carries none and none may be set.
 */
function TagsFact({ m }: { readonly m: ItemModel }) {
  const w = useWrite();
  const t = m.tags;
  const offered = [...t.options.map((o) => o.name), ...t.held.filter((h) => !t.options.some((o) => o.name === h))];
  if (!(t.edit && offered.length) && !t.held.length) return null;
  if (!t.edit) {
    return (
      <Fact label="Tags">
        {t.held.map((h, n) => (
          <span key={h}>
            {n ? ', ' : ''}
            {tagHref(m, h) ? <a href={tagHref(m, h)}>{h}</a> : h}
          </span>
        ))}
      </Fact>
    );
  }
  const flip = (tag: string): void => void w.run('PUT', '/api/v1/items', { item: m.key, tags: t.held.includes(tag) ? t.held.filter((h) => h !== tag) : [...t.held, tag] });
  return (
    <Fact label="Tags">
      <div className="whoseg" role="group" aria-label="Tags">
        {offered.map((o) => (
          <button key={o} type="button" aria-pressed={t.held.includes(o)} title={t.options.find((x) => x.name === o)?.hint} disabled={w.busy} onClick={() => flip(o)}>
            {o}
          </button>
        ))}
      </div>
      <WriteError text={w.error} />
    </Fact>
  );
}

/** What one side row says. */
export function PropValue({ p }: { readonly p: Prop }) {
  const v = p.value;
  switch (v.kind) {
    case 'people':
      return (
        <>
          {v.who.map((w) => (
            <PersonLine key={w} who={toWho(w)} size="row" />
          ))}
          {v.also?.map((a) => (
            <span key={a} className="role">
              {a}
            </span>
          ))}
        </>
      );
    case 'nobody':
      return <Nobody />;
    case 'agent':
      return <AgentLine a={v.shown} note={v.words} />;
    case 'sprout':
      return (
        <span className="who-line">
          <SproutFace state="resting" size={20} />
          <span>{v.words}</span>
        </span>
      );
    case 'faces':
      return (
        <span className="cs-faces">
          {v.who.map((w) => (
            <PersonFace key={w} who={toWho(w)} size="sm" />
          ))}
        </span>
      );
    case 'state':
      return (
        <>
          <Ring cls={v.cls} />
          <b>{v.text}</b>
          <span className="since">since {v.since}</span>
        </>
      );
    case 'text':
      return (
        <>
          {v.text}
          {v.bad ? (
            <>
              {' '}
              <span className="pill bad">{v.bad}</span>
            </>
          ) : null}
        </>
      );
    case 'keyed':
      return <span dangerouslySetInnerHTML={{ __html: v.html }} />;
    case 'code':
      return (
        <>
          {v.before ? `${v.before} ` : ''}
          <code>{v.text}</code>
        </>
      );
    case 'link':
      return (
        <a className="link" href={v.href}>
          {v.text}
        </a>
      );
  }
}

/** One relation in a fold, for a page whose own list of work comes first. */
function LinkFold({ id, g, n }: { readonly id: string; readonly g: LinkGroup; readonly n?: number }) {
  return (
    <Fold id={id} anchor={id.toLowerCase().replace(/\s+/g, '-')} title={g.label} n={n}>
      <LinkList g={g} bare />
    </Fold>
  );
}

/** One relation's targets, each with its state; past five, a press lists the rest. */
function LinkList({ g, bare, named }: { readonly g: LinkGroup; /** Its fold names it. */ readonly bare?: boolean; /** Each target by its title, its key under it. */ readonly named?: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? g.targets : g.targets.slice(0, SHOWN);
  return (
    <section className={named ? 'oi-links named' : 'oi-links'} aria-label={g.label}>
      {bare ? null : <h2>{g.label}</h2>}
      <ul>
        {shown.map((t, i) => (
          <li key={`${t.text}-${i}`}>
            {t.state ? <Ring cls={t.state.cls} /> : null}
            {named && t.title && t.url ? (
              <>
                <a className="oi-lt" href={t.url}>
                  {t.title}
                </a>
                <span className="oi-key">{t.text}</span>
              </>
            ) : t.url && g.label === 'About' ? (
              <ThingLink href={t.url} text={t.text} />
            ) : t.url ? (
              <a className="oi-key" href={t.url}>
                {t.text}
              </a>
            ) : (
              <span className="oi-key">{t.text}</span>
            )}
            {t.title && !(named && t.url) ? <span className="oi-lt">{t.title}</span> : null}
            {t.state ? <span className="oi-m">{t.state.text}</span> : null}
          </li>
        ))}
      </ul>
      {g.targets.length > shown.length ? (
        <button type="button" className="oi-link" onClick={() => setAll(true)}>
          {`Show ${g.targets.length - shown.length} more`}
        </button>
      ) : null}
    </section>
  );
}

/** Its commits in one line, and each of them on a press. */
function Commits({ g, on }: { readonly g: LinkGroup; /** When the newest landed. */ readonly on?: string | undefined }) {
  const [open, setOpen] = useState(false);
  const n = g.targets.length;
  return (
    <section className="oi-links" aria-label={g.label}>
      <h2>{g.label}</h2>
      <button type="button" className="oi-link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {`${n} commits landed${on ? ` ${new Date(on).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}`}
      </button>
      {open ? <LinkList g={g} bare /> : null}
    </section>
  );
}

/** Whether every target of a relation is a commit, which its address says. */
const allCommits = (g: LinkGroup): boolean => g.targets.length > 1 && g.targets.every((t) => !!t.url && /\/commit\/[0-9a-f]+$/.test(t.url));

/** The links a person adds from the page, each by what it means for this item. */
const RELS: readonly (readonly [string, string])[] = [
  ['relates', 'Relates to'],
  ['waits-on', 'Blocked by'],
  ['decision', 'Follows the decision'],
  ['duplicates', 'Duplicates'],
];
/** Offered where this hub reads a catalog: a thing there, found by its name. */
const ABOUT = ['about', 'Is about'] as const;

/** Link it to another item or record by its key: the same link verb the API and the agents call. */
function AddLink({ k }: { readonly k: string }) {
  const w = useWrite();
  const [open, setOpen] = useState(false);
  const [rel, setRel] = useState(RELS[0]![0]);
  const { catalog } = useFrame().shell.facts;
  const link = (target: string): Promise<boolean> => w.run('POST', `/api/v1/items/${encodeURIComponent(k)}/links`, { rel, target });
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const form = e.currentTarget;
    void link(String(new FormData(form).get('target') ?? '').trim().toUpperCase()).then((ok) => ok && form.reset());
  };
  if (!open)
    return (
      <button type="button" className="oi-add" onClick={() => setOpen(true)}>
        + Add a link
      </button>
    );
  return (
    <form className="work-move it-link" onSubmit={submit}>
      <select className="field" name="rel" aria-label="What the link means" value={rel} onChange={(e) => setRel(e.target.value)}>
        {[...RELS, ...(catalog ? [ABOUT] : [])].map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
      {rel === ABOUT[0] ? (
        <FindThing pick={(about) => void link(about).then((ok) => ok && setOpen(false))} />
      ) : (
        <>
          <input className="field" name="target" required maxLength={40} placeholder="A key, like SW-12" aria-label="The key it links to" autoFocus />
          <button className="btn sm" disabled={w.busy}>
            Link
          </button>
        </>
      )}
      <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>
        Cancel
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

/** The labels the dates set, in one form of their own. */
const DAYS: ReadonlySet<string> = new Set(['start', 'due']);

/** The side column: the facts a reader asks first, the rest in a fold, and its links. */
export function Rail({ m, asking }: { readonly m: ItemModel; readonly asking?: Asking | undefined }) {
  const ended = m.cls === 'done' || m.cls === 'parked';
  const choice = (name: string) => m.choices.find((c) => c.name === name);
  const size = choice('size');
  // What is still blank stands with the first facts, each with its control; the rest, and a day the dates set, in the fold.
  const blank = new Set(m.look?.map((b) => b.name));
  const wanted = m.choices.filter((c) => blank.has(c.name));
  const others = m.choices.filter((c) => c !== size && !blank.has(c.name) && !(c.takes && DAYS.has(c.name)));
  const field = (c: ItemModel['choices'][number]) => (c.takes ? <TypedFact key={c.name} item={m.key} f={c} wanted={blank.has(c.name)} /> : <ChoiceFact key={c.name} item={m.key} c={c} />);
  const rest = [...m.side.who, ...m.side.plan, ...m.side.whence].filter((r) => !SAID.has(r.label));
  const snoozed = !!(m.snooze?.until || m.snooze?.follows);
  const dated = m.days.edit || !!m.days.start || !!m.days.due;
  const f = m.forecast;
  // An ended item's plan is behind it: when it was planned for is one of its lesser facts.
  const late = ended && m.horizon ? 1 : 0;
  // An open epic keeps its first facts few: its tags are one of the rest.
  const epic = !!m.epic && (!!m.split || !!m.route);
  // What the crossing in the card of one piece of work already says is not said again here.
  const one = m.crossing;
  const placed = !!one?.features.length;
  const tags = epic && (m.tags.held.length > 0 || (m.tags.edit && m.tags.options.length > 0));
  // What its owner has to do with an item someone else asked for: it was sent to them to decide (VAN-5039).
  const routed = m.filing?.routed === 'to-decide' && !m.filing.mine;
  const count = (tags ? 1 : 0) + (m.place && !placed ? 1 : 0) + others.length + (dated ? 1 : 0) + (snoozed ? 1 : 0) + rest.length + (f ? 1 : 0) + late + (m.side.delegation ? 1 : 0) + 1 + (routed ? 1 : 0) + (m.source ? 1 : 0) + (m.plan ? 1 : 0);
  // Worked out from its plan (VAN-3211, One when): a fact to read, never a choice to press.
  const planned = m.horizon ? <Fact label="Planned for">{HORIZON_TEXT[m.horizon] ?? m.horizon}</Fact> : null;
  // The parent leads the page; a link to it here would say it again.
  const up = m.partOf?.parent.key;
  // What an epic waits on and what waits on it stand on its route.
  const drawn = new Set(m.route?.covers);
  const shows = (g: LinkGroup, t: LinkGroup['targets'][number]): boolean => t.text !== up && !((g.label === 'Blocked by' || g.label === 'Frees') && drawn.has(t.text));
  const groups = (m.links?.groups ?? []).map((g) => ({ ...g, targets: g.targets.filter((t) => shows(g, t)) })).filter((g) => g.targets.length);
  return (
    <aside className="oi-side" aria-label="Its facts">
      <dl className="ic-facts">
        {asking ? <AskedBy a={asking} /> : null}
        <OwnerFact m={m} />
        {one && ended && !m.holders.length ? null : <HoldersFact m={m} />}
        {m.look ? <LookFact look={m.look} /> : null}
        {wanted.map(field)}
        {m.go ? <GoFact g={m.go} /> : null}
        {ended ? null : planned}
        {size && blank.has('size') ? null : size ? <ChoiceFact item={m.key} c={size} /> : <Fact label="Size">{m.size ?? <span className="none">Not sized</span>}</Fact>}
        {epic ? null : <TagsFact m={m} />}
        <Fact label={m.when.label}>{m.when.text}</Fact>
        {ended && m.proof ? (
          <Fact label="Proof">
            <span dangerouslySetInnerHTML={{ __html: m.proof.html }} />
          </Fact>
        ) : null}
      </dl>
      <Fold id="more" title="More details" n={count}>
        <dl className="ic-facts">
          <Fact label="Filed by">
            <Filed m={m} />
          </Fact>
          {routed ? <Fact label="To decide">{m.owner ? <PersonName who={m.owner}>{m.me && toWho(m.owner) === m.me ? 'You' : undefined}</PersonName> : 'Nobody yet'}</Fact> : null}
          {m.source ? (
            <Fact label="Came from">
              <span className="oi-src">
                <span className="src-mark" title={m.source.said} role="img" aria-label={m.source.said}>
                  <Icon name="jira" size={14} />
                </span>
                <a href={m.source.url}>{m.source.ticket}</a>
              </span>
            </Fact>
          ) : null}
          {m.plan ? (
            <Fact label="In the plan">
              <a href={m.plan}>Open in plan</a>
            </Fact>
          ) : null}
          {placed ? null : <FeatureFact m={m} />}
          {tags ? <TagsFact m={m} /> : null}
          {ended ? planned : null}
          {others.map(field)}
          <Days m={m} />
          {snoozed && m.snooze ? (
            <Fact label="Snoozed">
              {m.snooze.follows ? `Until ${m.snooze.follows} moves to now` : m.snooze.auto ? `Until ${m.snooze.until}, the day its first part starts` : `Until ${m.snooze.until}`} <UnsnoozeButton item={m.key} />
            </Fact>
          ) : null}
          {f ? (
            <Fact label="Forecast">
              <span id="forecast" data-review={f.review || undefined}>
                {f.head}
                {f.sub ? `${f.review ? '; ' : ', '}${f.sub}` : ''}
              </span>
              <span className="oi-basis" dangerouslySetInnerHTML={{ __html: f.basis.html }} />
            </Fact>
          ) : null}
          {rest.map((r, i) => (
            <Fact key={`${r.label}-${i}`} label={r.label}>
              <PropValue p={r} />
            </Fact>
          ))}
        </dl>
        {m.side.delegation ? <Delegation d={m.side.delegation} me={m.me} /> : null}
      </Fold>
      {groups.flatMap((g) => {
        if (one?.waits && g.label === 'Blocked by') return [];
        if (one?.waits && g.label === 'Frees') {
          const ended = { ...g, targets: g.targets.filter((t) => t.state?.cls === 'done' || t.state?.cls === 'parked') };
          return ended.targets.length ? [<LinkList key={g.label} g={ended} />] : [];
        }
        if (one && g.label === 'Decisions') return [<LinkList key={g.label} g={{ ...g, label: 'Decisions it follows' }} named />];
        if (one && g.label === 'Proof' && allCommits(g)) return [<Commits key={g.label} g={g} on={m.standing?.rows.map((x) => x.at).sort().pop()} />];
        // What an epic still waits on is on its card, where the card says it.
        if (g.label === 'Blocked by') return [<WaitsOn key={g.label} targets={g.targets.filter((t) => !m.card.last?.some((r) => r.key === t.text))} mine={new Set(m.blockers?.steps.flatMap((x) => (x.yours && x.about ? [x.about] : [])))} />];
        return [epic ? <LinkFold key={g.label} id={`links-${g.label}`} g={g} /> : <LinkList key={g.label} g={g} />];
      })}
      {m.links?.hidden ? <p className="oi-quiet">{m.links.hidden} more links you may not see.</p> : null}
      {one && m.parts?.add ? <AddPart parent={m.key} placeholder={m.parts.add} /> : null}
      {m.author ? <AddLink k={m.key} /> : null}
      {m.question ? <Question k={m.key} q={m.question} /> : null}
    </aside>
  );
}
