/**
 * What each kind of row shows on the Desk's stage (VAN-5017): a record the
 * line it adds to the standard; a conflict its fix; a question the item it
 * is on; a proposal its changes as cards, old to new, each with a tick; a
 * move the item and the move that waits; a check the finished item and
 * what proves it.
 */
import { Fragment, type ReactNode } from 'react';
import type { ChangeCard, ItemView, StageView } from '../../../hub/src/web/desk-stage-model.ts';
import { ASK } from '../../../hub/src/web/desk-stage-model.ts';
import { SureMeter } from './conflict.tsx';
import { evidenceText, pictureSrc, type Criterion } from '../../../hub/src/tracking/criteria.ts';
import { CritPicture } from './crit-picture.tsx';
import { dayOf } from '../../../hub/src/day.ts';
import { shortWhen } from '../../../hub/src/floor/words.ts';
import { named } from '../lib/people.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { FixCards, FixHeadline } from './conflict-fix.tsx';
import { ProseBlock } from './desk-marks.tsx';
import { Time } from '../kit/time.tsx';

const isUrl = (l: string): boolean => /^https?:\/\//.test(l);
const Out = ({ l }: { readonly l: string }) =>
  isUrl(l) ? (
    <a className="link" href={l} target="_blank" rel="noopener">
      {l}
    </a>
  ) : (
    <span>{l}</span>
  );

const Meta = ({ children }: { readonly children: ReactNode }) => <p className="sg-meta">{children}</p>;

function ItemHead({ i }: { readonly i: ItemView }) {
  return (
    <header>
      <KeyChip k={i.key} href={i.href} card={{ title: i.title, mark: { ring: 'in-progress' } }} />
      <span className="sg-pill">{i.state}</span>
    </header>
  );
}

export function ItemCard({ i }: { readonly i: ItemView }) {
  const who = [i.owner ? `owner ${named(i.owner)}` : 'no owner', ...(i.holders.length ? [`held by ${i.holders.map(named).join(', ')}`] : [])];
  return (
    <section className="sg-card">
      <ItemHead i={i} />
      <p className="sg-t">{i.title}</p>
      <Meta>
        {who.map((x) => (
          <span key={x}>{x}</span>
        ))}
      </Meta>
      {i.excerpt ? <p className="sg-ex">{i.excerpt}</p> : null}
    </section>
  );
}

const metWords = (list: readonly Criterion[]): string => {
  const n = list.filter((c) => c.tick).length;
  return n === list.length ? `all ${n} met` : `${n} of ${list.length} met`;
};

/** A check's item: its key and state, then what done means, or its first lines when it does not say. */
function CheckCard({ i }: { readonly i: ItemView }) {
  return (
    <section className="sg-card">
      <ItemHead i={i} />
      {i.done.length ? (
        <>
          <h3>
            Done when <span className="ct">{metWords(i.done)}</span>
          </h3>
          <ol className="crit-list">
            {i.done.map((c) => (
              <li key={c.n} className={`crit${c.tick ? ' met' : ''}`}>
                <span className="crit-mark" aria-hidden="true">
                  {c.tick ? <Icon name="check" size={14} /> : null}
                </span>
                <span className="crit-t">{c.text}</span>
                <span className="crit-ev">{c.tick ? `${evidenceText(c.tick.evidence)}, ${dayOf(c.tick.at)}` : 'open'}</span>
                {c.tick && 'picture' in c.tick.evidence ? <CritPicture src={pictureSrc(i.key, c.tick.evidence)} name={c.tick.evidence.name} /> : null}
              </li>
            ))}
          </ol>
        </>
      ) : i.excerpt ? (
        <p className="sg-ex">{i.excerpt}</p>
      ) : null}
    </section>
  );
}

/** Proof folded to a count, each one a link when it is one; a check with none says so, so its acts are judged knowing it. */
function ProofFold({ links }: { readonly links: readonly string[] }) {
  if (!links.length) return <p className="sg-ex">No proof: no commit, check, or file names this work.</p>;
  return (
    <details className="sg-how">
      <summary>
        <Icon name="right" size={12} />
        <b>Proof</b>
        <span>
          {links.length} link{links.length === 1 ? '' : 's'}
        </span>
      </summary>
      <ul className="sg-list">
        {links.map((l) => (
          <li key={l}>
            <Out l={l} />
          </li>
        ))}
      </ul>
    </details>
  );
}

function Change({ c, tick, on, onTick }: { readonly c: ChangeCard; readonly tick: boolean; readonly on: boolean; readonly onTick: (on: boolean) => void }) {
  return (
    <label className={`sg-change ch-${c.kind}`}>
      {tick ? <input type="checkbox" checked={on} onChange={(e) => onTick(e.target.checked)} aria-label={`Keep change ${c.id}`} /> : null}
      <span className="sg-ch">
        <span className="sg-cl">
          {c.kind === 'new' ? <span className="sg-new">new</span> : c.key ? <span className="key">{c.key}</span> : null}
          <span className="sg-id">{c.id}</span>
        </span>
        <span className="sg-ct">{c.title}</span>
        {c.from !== undefined && c.to !== undefined ? (
          <span className="sg-diff">
            <span>{c.field ?? ''}</span>
            <del>{c.from}</del>
            <Icon name="right" size={12} />
            <ins>{c.to}</ins>
          </span>
        ) : c.to || c.field ? (
          <span className="sg-diff">
            <span>{c.field ?? ''}</span>
            {c.to ? <ins>{c.to}</ins> : null}
          </span>
        ) : null}
        {c.note ? <span className="sg-cn">{c.note}</span> : null}
        {c.proof?.length ? (
          <span className="sg-cp">
            {c.proof.map((l) => (
              <Out key={l} l={l} />
            ))}
          </span>
        ) : null}
      </span>
    </label>
  );
}

const Facts = ({ facts }: { readonly facts: readonly (readonly [string, string])[] }) => (
  <dl className="sg-facts">
    {facts.map(([k, v]) => (
      <Fragment key={k}>
        <dt>{k}</dt>
        <dd>{v}</dd>
      </Fragment>
    ))}
  </dl>
);

/** The ticked parts of a proposal, kept by the stage so an act sends them. */
export interface Ticks {
  readonly on: ReadonlySet<string>;
  readonly set: (id: string, on: boolean) => void;
}

/**
 * What an item's card folds under its acts (VAN-5039): the last note and
 * the item it asks about, each behind one line that says what is inside,
 * so the ask, who asked, and the acts fit a phone's first screen.
 */
export function ItemFolds({ s }: { readonly s: StageView }) {
  if (s.form !== 'question') return null;
  return (
    <>
      {s.note ? (
        <details className="sg-how">
          <summary>
            <Icon name="right" size={12} />
            <b>Its last note</b>
            <span className="sg-sum">{s.note.lead}</span>
            <Time at={s.note.at}>{shortWhen(s.note.at)}</Time>
          </summary>
          <div className="sg-said">
            <ProseBlock p={s.note.prose} />
          </div>
        </details>
      ) : null}
      <details className="sg-how">
        <summary>
          <Icon name="right" size={12} />
          <b>What it asks about</b>
          <span className="sg-sum">{`${s.item.key}, ${s.item.state}: ${s.item.title}`}</span>
        </summary>
        <div className="sg-said">
          <ItemCard i={s.item} />
        </div>
      </details>
    </>
  );
}

export function StageBody({ s, ticks }: { readonly s: StageView; readonly ticks: Ticks }) {
  switch (s.form) {
    case 'record':
      return (
        <>
          {s.rest ? <ProseBlock p={s.rest} /> : null}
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
              <Meta>
                <span>Applies to {s.position.binds.join(', ')}</span>
              </Meta>
            </section>
          ) : (
            <section className="sg-std">
              <h3>If you accept</h3>
              <Meta>
                <span>It is saved as decided.</span>
              </Meta>
            </section>
          )}
          {s.changes.length ? (
            <ul className="sg-list">
              {s.changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          ) : null}
        </>
      );
    case 'conflict':
      return (
        <>
          {s.sure ? (
            <>
              <div className="sg-lead">
                <FixHeadline parts={s.headline} />
              </div>
              <Meta>
                <SureMeter sure={s.sure} />
              </Meta>
            </>
          ) : null}
          <div className="sg-fix">
            <FixCards cards={s.cards} />
          </div>
          {s.reason ? (
            <section className="sg-why">
              <h3>What the fix keeps</h3>
              <ProseBlock p={s.reason} />
            </section>
          ) : null}
          {s.against ? (
            <section className="sg-against">
              <h3>The case against</h3>
              <ProseBlock p={s.against} />
            </section>
          ) : null}
          {s.waits ? (
            <Meta>
              <span>{s.waits}</span>
            </Meta>
          ) : null}
        </>
      );
    case 'question':
      return (
        <>
          {/* The question as its agent wrote it, in Markdown: the ask and its link first (VAN-0009). */}
          <section className="sg-ask">
            <ProseBlock p={s.question} />
          </section>
        </>
      );
    case 'proposal': {
      const tick = s.acts.some((a) => a.ticks);
      return (
        <>
          {s.stale.length ? (
            <p className="sg-warn">
              <Icon name="warn" size={14} />
              <span>{`${s.stale.join(', ')} moved since this was proposed, so it cannot be accepted. Send it back to be proposed again.`}</span>
            </p>
          ) : null}
          <section className="sg-board">
            <header>
              <b>{s.item.key.slice(0, s.item.key.lastIndexOf('-'))} plan</b>
              <span>{`${s.cards.length} change${s.cards.length === 1 ? '' : 's'}${tick ? ', tick the ones to keep' : ''}`}</span>
            </header>
            <div className="sg-changes">
              {s.cards.map((c) => (
                <Change key={c.id} c={c} tick={tick} on={ticks.on.has(c.id)} onTick={(on) => ticks.set(c.id, on)} />
              ))}
            </div>
          </section>
          {s.reason ? (
            <section className="sg-why">
              <h3>Why it asks</h3>
              <p>{s.reason}</p>
              {s.evidence.length ? (
                <Meta>
                  <span>Evidence: {s.evidence.join(', ')}</span>
                </Meta>
              ) : null}
            </section>
          ) : null}
        </>
      );
    }
    case 'insight':
      return (
        <>
          {s.lead ? <p className="sg-lead">{s.lead}</p> : null}
          {s.about ? (
            <section className="sg-ctx">
              <h3>What it is about</h3>
              <ItemCard i={s.about} />
            </section>
          ) : null}
          {s.seen.length ? (
            <section className="sg-why">
              <h3>What Vantage saw</h3>
              <ul className="sg-list">
                {s.seen.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </section>
          ) : null}
          <Meta>
            <span>{s.about ? `Fix it in ${s.about.key}, or say why it is fine.` : 'Say why it is fine, and Vantage stops asking.'}</span>
          </Meta>
        </>
      );
    case 'move':
      return (
        <>
          <ItemCard i={s.item} />
          {s.moves.length ? (
            <Meta>
              <span>{`Choose: ${s.moves.join(' or ')}.`}</span>
            </Meta>
          ) : null}
        </>
      );
    case 'approval':
      return (
        <>
          <Facts facts={s.facts} />
          {s.reason ? (
            <section className="sg-why">
              <h3>Why</h3>
              <ProseBlock p={s.reason} />
            </section>
          ) : null}
          {s.elsewhere ? (
            <Meta>
              <span>
                To do more,{' '}
                <a className="link" href={s.elsewhere.url} target="_blank" rel="noopener">
                  open it in {s.elsewhere.source}
                </a>
                .
              </span>
            </Meta>
          ) : null}
        </>
      );
    case 'gate': {
      const g = s.gate;
      const facts: [string, string][] = [[g.kind === 'connector' ? 'Reads' : 'Sends to', g.what], ['Space', g.workspaceName], ...(g.by ? [['Changed by', g.by] as [string, string]] : [])];
      return (
        <>
          <Facts facts={facts} />
          <Meta>
            <span>{g.kind === 'connector' ? 'Until an admin approves it, it reads nothing and its pushes are refused.' : 'Until an admin approves it, it never runs.'}</span>
            <a className="link" href={s.row.href}>
              See every connector and publication
            </a>
          </Meta>
        </>
      );
    }
    case 'mention':
      return (
        <>
          <blockquote className="sg-quote">{s.mention.text}</blockquote>
          <Meta>
            <span>In {s.mention.documentName}</span>
            <a className="link" href={s.mention.link}>
              Open the thread
            </a>
          </Meta>
        </>
      );
    case 'check': {
      const ask = ASK[s.row.form];
      return (
        <>
          {ask ? <p className="sg-lead">{ask}</p> : null}
          <CheckCard i={s.item} />
          {s.run ? (
            <section className="sg-why">
              <h3>What the agent said</h3>
              <p>{s.run.summary}</p>
            </section>
          ) : null}
          <ProofFold links={[...new Set([...(s.run?.proof ?? []), ...s.proof])]} />
        </>
      );
    }
  }
}
