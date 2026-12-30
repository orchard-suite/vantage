/**
 * A record's whole case on the Inbox's card (VANW-1179, VAN-5013): its
 * Context, Decision, Consequences, and Alternatives considered, each folded
 * open or shut, and what it rests on. The folds a person opens or shuts stay
 * that way on the next record, so a queue of records reads the same way.
 */
import { useState, type ReactNode } from 'react';
import type { RecordCaseView, StageView } from '../../../hub/src/web/desk-stage-model.ts';
import type { Rest } from '../../../hub/src/desk/record-case.ts';
import { Icon } from '../kit/icon.tsx';
import { Diff } from '../kit/record.tsx';
import { Ago, ProseBlock } from './desk-marks.tsx';
import { PersonName } from '../kit/marks.tsx';

type Fold = 'change' | 'work' | 'since' | 'context' | 'decision' | 'consequences' | 'alternatives';

/** Which folds stand open, kept while the Inbox is open so the next record opens the same way. */
const OPEN: Record<Fold, boolean> = { change: true, work: true, since: true, context: true, decision: true, consequences: false, alternatives: false };

function Section({ fold, title, sum, children }: { readonly fold: Fold; readonly title: string; readonly sum?: string | undefined; readonly children: ReactNode }) {
  const [open, setOpen] = useState(OPEN[fold]);
  return (
    <details
      className="sg-how rc-fold"
      open={open}
      onToggle={(e) => {
        OPEN[fold] = e.currentTarget.open;
        setOpen(e.currentTarget.open);
      }}
    >
      <summary>
        <Icon name="right" size={12} />
        <b>{title}</b>
        {sum ? <span>{sum}</span> : null}
      </summary>
      <div className="sg-said rc-fold-b">{children}</div>
    </details>
  );
}

function RestList({ title, rows }: { readonly title?: string; readonly rows: readonly Rest[] }) {
  if (!rows.length) return null;
  return (
    <div className="rc-rest">
      {title ? <span className="sg-h">{title}</span> : null}
      <ul>
        {rows.map((r) => (
          <li key={r.href + r.rel}>
            <a className="link" href={r.href}>
              {r.key.startsWith('/') || r.key.startsWith('http') ? r.title : `${r.key} ${r.title}`}
            </a>
            <span>{r.rel}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What the record rests on: records, documents, links and files in its text, and the notes left on it. */
function RestsOn({ c, href }: { readonly c: RecordCaseView; readonly href: string }) {
  const { records, documents, links } = c.rests;
  if (!records.length && !documents.length && !links.length && !c.notesAll) return null;
  return (
    <section className="rc-rests" aria-label="What it rests on">
      <h3>
        <Icon name="link" size={14} />
        What it rests on
      </h3>
      <RestList title="Records" rows={records} />
      <RestList title="Documents it governs" rows={documents} />
      <RestList title="Links and files in its text" rows={links} />
      {c.notesAll ? (
        <div className="rc-rest">
          <span className="sg-h">{c.notesAll === 1 ? 'A note on it' : `${c.notesAll} notes on it`}</span>
          <ul>
            {c.notes.map((n) => (
              <li key={n.at} className="rc-note">
                <span>
                  <b>
                    <PersonName who={n.who} />
                  </b>{' '}
                  <Ago at={n.at} />
                </span>
                <p>{n.text}</p>
              </li>
            ))}
          </ul>
          {c.notesAll > c.notes.length ? (
            <a className="link" href={`${href}#comments`}>
              {`All ${c.notesAll} notes`}
            </a>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** The record's sections and what it rests on, as its card shows them. */
export function RecordCase({ s }: { readonly s: Extract<StageView, { readonly form: 'record' }> }) {
  const c = s.case;
  const alts = c.alternatives.length;
  return (
    <>
      {s.revision ? (
        <Section fold="change" title="What changes" sum={s.revision.why}>
          {s.revision.says ? <p className="sg-meta">{s.revision.says}</p> : null}
          <Diff lines={s.revision.diff} />
        </Section>
      ) : null}
      {s.revision?.work ? (
        <Section fold="work" title="What Accept does to open work">
          <RestList rows={s.revision.work.rows} />
          {s.revision.work.hidden ? <p className="sg-meta">{`${s.revision.work.hidden} more in places you cannot open.`}</p> : null}
        </Section>
      ) : null}
      {s.revision?.since ? (
        <Section fold="since" title="What changed in the record since">
          <Diff lines={s.revision.since} label="What changed in the record since" />
        </Section>
      ) : null}
      {c.context ? (
        <Section fold="context" title="Context">
          <ProseBlock p={c.context} />
        </Section>
      ) : null}
      <Section fold="decision" title="Decision" sum="what it binds">
        {s.rest ? <ProseBlock p={s.rest} /> : <p className="sg-meta">The line above is the whole decision.</p>}
        {s.position ? (
          <section className="sg-std">
            <h3>
              <Icon name="standard" size={14} />
              If you accept, this becomes a rule
            </h3>
            <p className="sg-line">
              <span className="sg-pill">{s.position.binding}</span>
              {s.position.line}
            </p>
            <p className="sg-meta">
              <span>Applies to {s.position.binds.join(', ')}</span>
            </p>
          </section>
        ) : null}
        {s.changes.length ? (
          <ul className="sg-list">
            {s.changes.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        ) : null}
      </Section>
      {c.consequences ? (
        <Section fold="consequences" title="Consequences" sum="what it costs, and what it gains">
          <ProseBlock p={c.consequences} />
        </Section>
      ) : null}
      {alts ? (
        <Section fold="alternatives" title="Alternatives considered" sum={alts === 1 ? 'one, rejected' : `${alts}, each rejected`}>
          {c.alternatives.map((a) => (
            <div key={a.option} className="rc-alt">
              <h3>{a.option}</h3>
              <ProseBlock p={a.body} />
            </div>
          ))}
        </Section>
      ) : null}
      <RestsOn c={c} href={s.row.href} />
    </>
  );
}
