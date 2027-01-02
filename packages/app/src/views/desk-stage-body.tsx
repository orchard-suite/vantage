/**
 * What each kind of row shows on the Desk's stage (VAN-5017): a record its
 * whole case (desk-record.tsx); a batch of records its table (desk-batch.tsx); a conflict its fix; a question the item it
 * is on; a proposal its changes as cards, old to new, each with a tick; a
 * move the item and the move that waits; a check the finished item and
 * what proves it.
 */
import { StartsRows } from './desk-starts.tsx';
import { Alert } from '../kit/alert.tsx';
import { WebLink } from '../kit/web-link.tsx';
import { LeftOut } from './item-proposal.tsx';
import { Fragment, type ReactNode } from 'react';
import { PageEdits } from './item-proposal.tsx';
import type { ChangeCard, ItemView, StageView } from '../../../hub/src/web/desk-stage-model.ts';
import { SureMeter } from './conflict.tsx';
import type { LineView } from '../../../hub/src/web/criteria-view.ts';
import { useFileViewer } from '../kit/file-viewer.tsx';
import { CritPicture, picturesOf } from './crit-picture.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';
import { dayOf } from '../../../hub/src/day.ts';
import { shortWhen } from '../../../hub/src/floor/words.ts';
import { named } from '../lib/people.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, PersonFace, PersonName } from '../kit/marks.tsx';
import { FixAlsoList, FixCards, FixHeadline } from './conflict-fix.tsx';
import { ProseBlock } from './desk-marks.tsx';
import { Time } from '../kit/time.tsx';
import { RecordCase } from './desk-record.tsx';
import { JobsThatDoIt } from './item-jobs.tsx';
import { BatchTable } from './desk-batch.tsx';

const isUrl = (l: string): boolean => /^https?:\/\//.test(l);
const Out = ({ l }: { readonly l: string }) =>
  isUrl(l) ? (
    <WebLink href={l}>
      {l}
    </WebLink>
  ) : (
    <span>{l}</span>
  );

const Meta = ({ children }: { readonly children: ReactNode }) => <p className="sg-meta">{children}</p>;

function ItemHead({ i }: { readonly i: ItemView }) {
  return (
    <header>
      <span className="sg-pill">{i.state}</span>
    </header>
  );
}

/** The item a card is about, as a sheet of paper: its title, its first lines, where it stands, and the way to all of it. */
export function ItemCard({ i }: { readonly i: ItemView }) {
  const a = i.asked;
  const owner = a?.routed ? `Routed to ${a.routed === 'reader' ? 'you' : i.owner ? named(i.owner) : 'nobody yet'}${i.owner ? ' to decide' : ''}` : i.owner ? `owner ${named(i.owner)}` : 'no owner';
  const who = [owner, ...(i.holders.length ? [`${i.holders.map(named).join(', ')} on it`] : [])];
  return (
    <section className="sg-card sg-paper">
      <p className="sg-t">{i.title}</p>
      {a ? (
        <Meta>
          <span className="oi-from">
            <PersonFace who={toWho(a.who)} size="sm" />
            <span>
              Filed by <PersonName who={a.who} />, {a.on}
              {a.how ? `, ${a.how}` : ''}
            </span>
          </span>
          {a.stands ? <span>{a.stands}</span> : null}
        </Meta>
      ) : null}
      {i.excerpt && a?.words ? (
        <p className="sg-whose">{a.words === 'theirs' ? `In the words of ${named(a.who)}` : 'Changed by someone else since'}</p>
      ) : null}
      {i.excerpt ? <p className="sg-ex">{i.excerpt}</p> : null}
      <Meta>
        <span className="sg-pill">{i.state}</span>
        {who.map((x) => (
          <span key={x}>{x}</span>
        ))}
        <a className="link" href={i.href}>
          Read it all
        </a>
      </Meta>
    </section>
  );
}

const metWords = (list: readonly LineView[]): string => {
  const n = list.filter((c) => c.met).length;
  return n === list.length ? `all ${n} met` : `${n} of ${list.length} met`;
};

/** A check's item: its key and state, then what done means, or its first lines when it does not say. */
function CheckCard({ i }: { readonly i: ItemView }) {
  const { onClick, viewer } = useFileViewer(picturesOf(i.done.flatMap((c) => (c.picture ? [c.picture] : []))));
  return (
    <>
      <section className="sg-card" onClick={onClick}>
        <ItemHead i={i} />
        {i.done.length ? (
          <>
            <h3>
              Done when <span className="ct">{metWords(i.done)}</span>
            </h3>
            <ol className="crit-list">
              {i.done.map((c) => (
                <li key={c.n} className={`crit${c.met ? ' met' : ''}`}>
                  <span className="crit-mark" aria-hidden="true">
                    {c.met ? <Icon name="check" size={14} /> : null}
                  </span>
                  <span className="crit-t" dangerouslySetInnerHTML={{ __html: c.line.html }} />
                  {c.met ? <span className="crit-ev" dangerouslySetInnerHTML={{ __html: c.met.html }} /> : <span className="crit-ev">open</span>}
                  {c.picture ? <CritPicture src={c.picture.src} name={c.picture.name} /> : null}
                </li>
              ))}
            </ol>
    </>
      ) : i.excerpt ? (
        <p className="sg-ex">{i.excerpt}</p>
      ) : null}
    </section>
    {viewer}
    </>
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
        {c.page ? <PageEdits page={c.page} /> : null}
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
      return <RecordCase s={s} />;
    case 'batch':
      return <BatchTable s={s} ticks={ticks} />;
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
          {s.also ? <FixAlsoList also={s.also} /> : null}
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
      // The stage draws it with the chat's question card (VAN-3142).
      return null;
    case 'proposal': {
      if (s.starts) return <StartsRows c={s.starts} ticks={ticks} />;
      const tick = s.acts.some((a) => a.ticks);
      return (
        <>
          {s.stale.length ? (
            <Alert tone="warn">{`${s.stale.join(', ')} changed since this was proposed. Each change below reads against the roadmap as it is now, so approve it as it reads, or send it back.`}</Alert>
          ) : null}
          {s.gone.length ? <LeftOut why={s.gone} /> : null}
          {s.cards.length ? (
            <section className="sg-board">
              <header>
                <b>{s.item.key.slice(0, s.item.key.lastIndexOf('-'))} roadmap</b>
                <span>{`${s.cards.length} change${s.cards.length === 1 ? '' : 's'}${tick ? ', tick the ones to keep' : ''}`}</span>
              </header>
              <div className="sg-changes">
                {s.cards.map((c) => (
                  <Change key={c.id} c={c} tick={tick} on={ticks.on.has(c.id)} onTick={(on) => ticks.set(c.id, on)} />
                ))}
              </div>
            </section>
          ) : null}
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
          {s.item.jobs ? <JobsThatDoIt jobs={s.item.jobs} /> : null}
        </>
      );
    case 'approval':
      return (
        <>
          {s.facts.length ? <Facts facts={s.facts} /> : null}
          {s.reason && s.planned ? <ProseBlock p={s.reason} className="ap-why" /> : null}
          {s.reason && !s.planned ? (
            <section className="sg-why">
              <h3>Why</h3>
              <ProseBlock p={s.reason} />
            </section>
          ) : null}
          {s.elsewhere ? (
            <Meta>
              <span>
                To do more,{' '}
                <WebLink href={s.elsewhere.url}>
                  open it in {s.elsewhere.source}
                </WebLink>
                .
              </span>
            </Meta>
          ) : null}
        </>
      );
    case 'gate': {
      const g = s.gate;
      return (
        <>
          <Facts facts={g.facts} />
          <Meta>
            <span>{g.says}</span>
            <a className="link" href={s.row.href}>
              {g.see}
            </a>
          </Meta>
        </>
      );
    }
    case 'review':
      return s.review.pictures.length ? (
        <div className="rc-strip">
          {s.review.pictures.map((x) => (
            <figure key={x.src}>
              <img src={x.src} alt="" />
              <figcaption>{x.name}</figcaption>
            </figure>
          ))}
        </div>
      ) : null;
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
      return (
        <>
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
