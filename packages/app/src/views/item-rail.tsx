/**
 * The rail beside an item's work: its facts as one list a reader scans
 * (where it stands, who owns it, who works on it, who asked, its size,
 * when, and its days), when it should be done, every link it has by
 * relation with each target's state, and the rest of its record. Nothing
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
import { toWho } from '../../../hub/src/auth/address.ts';

/** How many targets of one relation the rail lists before it offers the rest. */
const SHOWN = 5;

/** The side rows the rail's own facts already say. */
const SAID = new Set(['Owner', 'Assignee', 'Working on it', 'Asked by', 'Reporter', 'State']);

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

/** One relation's targets, each with its state, the parent marked as such; past five, a press lists the rest. */
function LinkList({ g, parent }: { readonly g: LinkGroup; readonly parent?: string | undefined }) {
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
            {t.state || t.text === parent ? <span className="st">{[t.text === parent ? 'Its parent' : '', t.state?.text ?? ''].filter(Boolean).join(', ')}</span> : null}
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

/** The rail: its facts, when it should be done, its links, and the rest of its record. */
export function Rail({ m, held }: { readonly m: ItemModel; readonly held: string | null }) {
  const more = [...m.side.who, ...m.side.plan, ...m.side.whence].filter((r) => !SAID.has(r.label));
  return (
    <aside className="ic-rail" aria-label="Its facts">
      <dl className="ic-facts">
        <Fact label="State">
          <Ring cls={m.cls} />
          <b>{m.state.text}</b>
        </Fact>
        <OwnerFact m={m} />
        <HoldersFact m={m} />
        <Fact label="Asked by">{m.asker ? <PersonLine who={toWho(m.asker)} me={m.me} /> : <Nobody />}</Fact>
        <Fact label="Size">{m.size ? <b>{m.size}</b> : <span className="none">Not sized</span>}</Fact>
        {m.horizon ? (
          <Fact label="Horizon">
            <b>{m.horizon}</b>
          </Fact>
        ) : null}
        <Days m={m} />
        {m.snooze?.until ? (
          <Fact label="Snoozed">
            {m.snooze.auto ? `Until ${m.snooze.until}, the day its first part starts` : `Until ${m.snooze.until}`} <UnsnoozeButton item={m.key} />
          </Fact>
        ) : null}
      </dl>
      {held ? <p className="ic-held">{held}: the forecast waits too.</p> : m.forecast ? <Forecast f={m.forecast} /> : null}
      {m.links?.groups.map((g) => <LinkList key={g.label} g={g} parent={m.partOf?.parent.key} />)}
      {m.links?.hidden ? <p className="ic-none">{m.links.hidden} more links you may not see.</p> : null}
      {more.length ? (
        <section className="ic-more-facts" aria-labelledby="ic-rec">
          <h2 className="ic-label" id="ic-rec">
            On record
          </h2>
          <dl className="ic-facts">
            {more.map((r, i) => (
              <Fact key={`${r.label}-${i}`} label={r.label}>
                <PropValue p={r} />
              </Fact>
            ))}
          </dl>
        </section>
      ) : null}
      {m.side.delegation ? <Delegation d={m.side.delegation} me={m.me} /> : null}
    </aside>
  );
}
