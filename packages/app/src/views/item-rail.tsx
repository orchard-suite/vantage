/**
 * The rail beside an item's work: when it should be done first, and the
 * path to its done, then its
 * facts as one list a reader scans (who owns it, who works on it, where
 * it sits in the product, who asked, its size, and its days), every link it has by relation with each
 * target's state, and the rest of its record. Nothing
 * here folds: a fact the reader needs is never one press away.
 */
import { useState, type FormEvent } from 'react';
import type { ItemModel, Prop } from '../../../hub/src/web/item-model.ts';
import type { LinkGroup } from '../../../hub/src/tracking/related.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { AgentFace, Nobody, PersonFace, PersonLine, Ring } from '../kit/marks.tsx';
import { HoldersFact, OwnerFact } from './item-assign.tsx';
import { UnsnoozeButton } from './snooze-menu.tsx';
import { Delegation } from './item-runs.tsx';
import { Fact, Forecast } from './item-lead.tsx';
import { FeatureFact } from './item-feature.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';

/** How many targets of one relation the rail lists before it offers the rest. */
const SHOWN = 5;

/** The side rows the rail's own facts already say. */
const SAID = new Set(['Owner', 'Assignee', 'Working on it', 'Asked by', 'Filed by', 'Reporter', 'State', 'Size', 'Horizon', 'When']);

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

/** What a reader calls a choice label in the rail. */
const CHOICE_TEXT: Readonly<Record<string, string>> = { horizon: 'Planned for' };

/** A choice label the reader may set (priority, size, horizon): the value it has, changed in place with one put, the same the board's drop and an agent send. */
function ChoiceFact({ item, c }: { readonly item: string; readonly c: ItemModel['choices'][number] }) {
  const w = useWrite();
  const label = CHOICE_TEXT[c.name] ?? c.title;
  return (
    <Fact label={label}>
      <select className="field it-choice" aria-label={label} value={c.value ?? ''} disabled={w.busy} onChange={(e) => void w.run('PUT', '/api/v1/items', { item, labels: { [c.name]: e.target.value || null } })}>
        <option value="">{`No ${label.toLowerCase()}`}</option>
        {c.options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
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
            <PersonLine key={w} who={toWho(w)} />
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
      return (
        <span className="who-line">
          <AgentFace label={v.who} size="sm" />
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

/** One relation's targets, each with its state; past five, a press lists the rest. */
function LinkList({ g }: { readonly g: LinkGroup }) {
  const [all, setAll] = useState(false);
  const shown = all ? g.targets : g.targets.slice(0, SHOWN);
  return (
    <section className="ic-links" aria-label={g.label}>
      <h2 className="ic-label">
        {g.label} <span>{g.targets.length}</span>
      </h2>
      <ul>
        {shown.map((t, i) => (
          <li key={`${t.text}-${i}`}>
            {t.state ? <Ring cls={t.state.cls} /> : <i className="ic-dot" aria-hidden="true" />}
            {t.url ? (
              <a className="key" href={t.url}>
                {t.text}
              </a>
            ) : (
              <span className="key">{t.text}</span>
            )}
            {t.title ? <span className="t">{t.title}</span> : null}
            {t.state ? <span className="st">{t.state.text}</span> : null}
          </li>
        ))}
      </ul>
      {g.targets.length > shown.length ? (
        <button type="button" className="ic-more" onClick={() => setAll(true)}>
          {`Show ${g.targets.length - shown.length} more`}
        </button>
      ) : null}
    </section>
  );
}

/** The links a person adds from the page, each by what it means for this item. */
const RELS: readonly (readonly [string, string])[] = [
  ['relates', 'Relates to'],
  ['waits-on', 'Waits on'],
  ['decision', 'Follows the decision'],
  ['duplicates', 'Duplicates'],
];

/** Link it to another item or record by its key: the same link verb the API and the agents call. */
function AddLink({ k, bare }: { readonly k: string; readonly bare: boolean }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    void w.run('POST', `/api/v1/items/${encodeURIComponent(k)}/links`, { rel: String(f.get('rel')), target: String(f.get('target') ?? '').trim().toUpperCase() }).then((ok) => ok && form.reset());
  };
  return (
    <section className="ic-links" aria-label="Add a link">
      {bare ? <h2 className="ic-label">Links</h2> : null}
      <details className="ic-addlink">
        <summary>
          <Icon name="plus" size={13} />
          Add a link
        </summary>
        <form className="work-move it-link" onSubmit={submit}>
          <select className="field" name="rel" aria-label="What the link means">
            {RELS.map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
          <input className="field" name="target" required maxLength={40} placeholder="A key, like SW-12" aria-label="The key it links to" />
          <button className="btn sm" disabled={w.busy}>
            Link
          </button>
          <WriteError text={w.error} />
        </form>
      </details>
    </section>
  );
}

/** The rail: when it should be done, its facts, its links, and the rest of its record. */
export function Rail({ m, held }: { readonly m: ItemModel; readonly held: string | null }) {
  const more = [...m.side.who, ...m.side.plan, ...m.side.whence].filter((r) => !SAID.has(r.label));
  // The parent leads the page; a link to it here would say it again.
  const up = m.partOf?.parent.key;
  const groups = (m.links?.groups ?? []).map((g) => ({ ...g, targets: g.targets.filter((t) => t.text !== up) })).filter((g) => g.targets.length);
  return (
    <aside className="ic-rail" aria-label="Its facts">
      {held ? <p className="ic-held">{held}: the forecast waits too.</p> : m.forecast ? <Forecast f={m.forecast} /> : null}
      <dl className="ic-facts">
        <OwnerFact m={m} />
        <HoldersFact m={m} />
        <FeatureFact m={m} />
        {m.choices.some((c) => c.name === 'size') ? null : <Fact label="Size">{m.size ? <b>{m.size}</b> : <span className="none">Not sized</span>}</Fact>}
        {m.horizon && !m.choices.some((c) => c.name === 'horizon') ? (
          <Fact label="Planned for">
            <b>{m.horizon}</b>
          </Fact>
        ) : null}
        {m.choices.map((c) => (
          <ChoiceFact key={c.name} item={m.key} c={c} />
        ))}
        <Days m={m} />
        {m.snooze?.until || m.snooze?.follows ? (
          <Fact label="Snoozed">
            {m.snooze.follows ? `Until ${m.snooze.follows} moves to now` : m.snooze.auto ? `Until ${m.snooze.until}, the day its first part starts` : `Until ${m.snooze.until}`} <UnsnoozeButton item={m.key} />
          </Fact>
        ) : null}
        {more.map((r, i) => (
          <Fact key={`${r.label}-${i}`} label={r.label}>
            <PropValue p={r} />
          </Fact>
        ))}
      </dl>
      {groups.map((g) => (
        <LinkList key={g.label} g={g} />
      ))}
      {m.links?.hidden ? <p className="ic-none">{m.links.hidden} more links you may not see.</p> : null}
      {m.author ? <AddLink k={m.key} bare={!groups.length} /> : null}
      {m.side.delegation ? <Delegation d={m.side.delegation} me={m.me} /> : null}
    </aside>
  );
}
