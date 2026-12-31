/**
 * The page of one tracked item (VAN-5017, VAN-5084), as item-model.ts lays
 * it out. Its head names what it is part of, then its title. Under it, one
 * shut line offers a summary by Sprout (item-summary.tsx), then one card
 * says where it stands, what is in its way, and what to do next, and holds
 * every act. Then the work: what it is, its parts in the order they run, and
 * its Done when. Everything else folds to one line each (the rest of what
 * was written, the agent's notes, files, where its commits went, how it was
 * weighed, and its activity), and a fold a person opened stays open. Beside
 * the work, a column of its facts and its links. Every button calls the same
 * verbs the API and the agents call; a peek of the Work tab draws the same
 * view.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { RequestSide } from '../../../hub/src/web/public-item.ts';
import { toWho } from '../../../hub/src/auth/address.ts';
import { Icon } from '../kit/icon.tsx';
import { useFileViewer } from '../kit/file-viewer.tsx';
import { KeyChip, PersonFace, PersonName } from '../kit/marks.tsx';
import { standsText } from '../../../hub/src/tracking/came-words.ts';
import { whoName } from '../lib/people.ts';
import { ItemTitle, useTitle } from './item-title.tsx';
import { ItemCard } from './item-card.tsx';
import { LockNote } from './item-lock.tsx';
import { ItemSummary } from './item-summary.tsx';
import { Fold } from './item-fold.tsx';
import { NamedIn } from '../kit/named-in.tsx';
import type { NamedList } from '../../../hub/src/identity/linked.ts';
import { DoneWhen } from './item-done-when.tsx';
import { Parts } from './item-parts.tsx';
import { ItemTeams } from './item-teams.tsx';
import { EpicAbout, EpicMark } from './item-epic.tsx';
import { Runs } from './item-runs.tsx';
import { MyChats } from './item-chats.tsx';
import { Alignment, Frontier, Insight, Standing, Steps } from './item-sections.tsx';
import { Files } from './item-files.tsx';
import { OwnRequestActs } from './item-own.tsx';
import { GoalSection } from './item-goal.tsx';
import { JobsThatDoIt } from './item-jobs.tsx';
import { SendHelp } from './item-help.tsx';
import { SendOn } from './item-send-on.tsx';
import { Timeline } from './item-timeline.tsx';
import { ParentLine } from './item-lead.tsx';
import { NoBody } from './item-write-body.tsx';
import { CameFrom } from '../frame/comments/came-from.tsx';
import { Rail } from './item-rail.tsx';

/** What its owner has to do with an item someone else asked for: it was sent to them to decide (VAN-5039). */
function Routed({ m }: { readonly m: ItemModel }) {
  if (m.filing?.routed !== 'to-decide' || m.filing.mine) return null;
  if (!m.owner) return <>Routed to nobody yet</>;
  return (
    <>
      Routed to <PersonName who={m.owner}>{m.me && toWho(m.owner) === m.me ? 'you' : undefined}</PersonName> to decide
    </>
  );
}

/** Under its title: its key, its work type, who filed it, when, and how, how they stand in the space, whose it is to decide, how its type flows, and where it sits in the plan. */
function sub(m: ItemModel) {
  return [
    <KeyChip key="k" k={m.key} {...(m.href ? { href: m.href } : {})} />,
    m.kind,
    <span key="by" className="oi-from">
      {m.asker ? (
        <>
          {m.filing && !m.filing.mine ? <PersonFace who={toWho(m.asker)} size="sm" /> : null}
          <span>
            Filed by {m.filing?.filedBy ? <><PersonName who={m.filing.filedBy}>{m.me && toWho(m.filing.filedBy) === m.me ? 'you' : undefined}</PersonName> for </> : null}
            <PersonName who={m.asker}>{m.me && toWho(m.asker) === m.me ? 'you' : undefined}</PersonName>, {m.filed}
            {m.filing?.how ? `, ${m.filing.how}` : ''}
            {m.filing?.unmet ? '. They never signed in, so they hear by mail' : ''}
          </span>
        </>
      ) : (
        `Filed ${m.filed}`
      )}
    </span>,
    m.filing?.stands && !m.filing.mine && !m.source ? standsText(m.filing.stands, m.lane) : null,
    m.filing?.routed === 'to-decide' && !m.filing.mine ? (
      <span key="r">
        <Routed m={m} />
      </span>
    ) : null,
    m.flow ? (
      <a key="f" href={m.flow.href}>
        {m.flow.text}
      </a>
    ) : null,
    m.plan ? (
      <a key="p" href={m.plan}>
        Open in plan
      </a>
    ) : null,
    m.source ? (
      <span key="s" className="oi-src">
        <span className="src-mark" title={m.source.said} role="img" aria-label={m.source.said}>
          <Icon name="jira" size={14} />
        </span>
        <a className="link" href={m.source.url}>
          {m.source.ticket}
        </a>
      </span>
    ) : null,
  ];
}

/** Whose words the body holds, over them, when someone other than the reader wrote it: their "I" is never read as the reader's own (VAN-5039). */
function Whose({ m }: { readonly m: ItemModel }) {
  if (!m.asker || !m.filing?.words) return null;
  const who = <PersonName who={m.asker} />;
  return m.filing.words === 'theirs' ? <h2 className="oi-whose">In the words of {who}</h2> : <h2 className="oi-whose">Filed by {who}, and changed by someone else since</h2>;
}

/** What the work is: its first words, large, and the rest of them under. */
function Lead({ m }: { readonly m: ItemModel }) {
  const b = m.body;
  if (!b) return null;
  if (b.kind === 'insight') return <Insight b={b} />;
  if (b.lead)
    return (
      <section className="oi-lead" aria-label={m.proposal ? 'Why this came up' : 'The work'}>
        {m.proposal ? <h2>Why this came up</h2> : null}
        <Whose m={m} />
        <div className="rec-body" dangerouslySetInnerHTML={{ __html: b.lead.html }} />
      </section>
    );
  return b.sections.length ? <Whose m={m} /> : null;
}

/** A section's place on the page, for a link to it. */
const anchorOf = (id: string): string => id.replace(':', '-');

/** The page of one item; a peek draws it too. */
export function ItemCase({ m, ask, named }: { readonly m: ItemModel; readonly ask?: RequestSide | undefined; readonly named?: NamedList | undefined }) {
  const title = useTitle(m);
  const { onClick, viewer } = useFileViewer(m.files.flatMap((f) => (f.preview ? [{ name: f.name, href: f.href, preview: f.preview }] : [])));
  const runs = m.agents?.runs;
  const work = m.body?.kind === 'work' ? m.body : undefined;
  // Nobody wrote what the work is: one line asks for it, after the parts of a parent, which say more than it does.
  const unwritten = work && !work.lead && !work.sections.length && !work.agent ? <NoBody item={m.days.edit ? m.key : undefined} /> : null;
  // What was written past its first words, each a fold.
  const written = (
    <>
      {work?.sections.map((s) => (
        <Fold key={s.id} id={s.id} anchor={anchorOf(s.id)} title={s.title} n={s.n} right={s.first}>
          <div className="rec-body" dangerouslySetInnerHTML={{ __html: s.html }} />
        </Fold>
      ))}
      {work?.agent ? (
        <Fold id="agent" title="For the agent">
          <div className="rec-body" dangerouslySetInnerHTML={{ __html: work.agent.html }} />
        </Fold>
      ) : null}
    </>
  );
  // An open epic leads with its parts: what it is for comes after them, with the rest of its words in one fold.
  const epic = !!m.epic && !!m.split;
  const holds = [...(work?.sections.map((s) => anchorOf(s.id)) ?? []), ...(work?.agent ? ['agent'] : []), ...(m.criteria ? ['done-when'] : [])];
  const under = m.frontier?.groups.reduce((n, g) => n + g.rows.length, 0);
  return (
    <>
      <div className="case item-case" onClick={onClick}>
        <ItemTitle m={m} title={title} {...(m.partOf ? { above: <ParentLine p={m.partOf} /> } : m.epic && m.parts ? { above: <EpicMark n={m.parts.total} /> } : {})} sub={sub(m)} />
        <div className="oi-cols">
          <div className="oi-main">
            <LockNote m={m} />
            <ItemSummary m={m} />
            <ItemCard m={m} title={title} />
            {ask?.jobs ? <JobsThatDoIt jobs={ask.jobs} /> : null}
            {m.from ? <CameFrom f={m.from} /> : null}
            {/* A request that shipped says its words on its card, beside what they got. */}
            {m.got || epic ? null : <Lead m={m} />}
            {ask?.own ? <OwnRequestActs key={`${ask.own.title}-${ask.own.open}`} own={ask.own} /> : null}
            {m.parts || m.got ? null : unwritten}
            {m.goal ? <GoalSection g={m.goal} /> : null}
            <Parts m={m} />
            <ItemTeams m={m} />
            {epic && (work?.lead || holds.length) ? (
              <EpicAbout lead={work?.lead?.html} whose={<Whose m={m} />} holds={holds}>
                {written}
                <DoneWhen m={m} />
              </EpicAbout>
            ) : null}
            {m.parts ? unwritten : null}
            {epic ? null : <DoneWhen m={m} />}
            <div className="oi-folds">
              {epic ? null : written}
              {m.files.length ? (
                <Fold id="files" title="Files" n={m.files.length} right={m.folds.files}>
                  <Files files={m.files} />
                </Fold>
              ) : null}
              {m.standing ? (
                <Fold id="commits" title="Where its commits went" n={m.standing.rows.length} right={m.folds.commits}>
                  <Standing s={m.standing} />
                </Fold>
              ) : null}
              {m.alignment ? (
                <Fold id="alignment" title={m.alignment.stands ? 'Alignment' : 'Alignment, out of date'} right={m.alignment.words}>
                  <Alignment a={m.alignment} />
                </Fold>
              ) : null}
              {m.frontier ? (
                <Fold id="frontier" title="Open work around it" n={under}>
                  <Frontier f={m.frontier} />
                </Fold>
              ) : null}
              {m.steps ? (
                <Fold id="steps" title={`Each step across ${m.steps.copies} cop${m.steps.copies === 1 ? 'y' : 'ies'}`} n={m.steps.rows.length}>
                  <Steps s={m.steps} />
                </Fold>
              ) : null}
              {named ? (
                <Fold id="named" title="Named in" n={named.in.length + named.more} right={named.in[0]?.title}>
                  <NamedIn list={named} />
                </Fold>
              ) : null}
              {/* The agent's runs sit in the activity, newest heard first, never as a card of their own. */}
              <Fold id="activity" title="Activity" n={m.timeline.total} right={m.folds.activity} lead={<MyChats itemKey={m.key} />}>
                {runs ? <Runs p={runs} /> : null}
                <Timeline t={m.timeline} api={m.api} notes={!!m.notes || ask?.notes === 'own'} reach={m.noteReach} audience={ask?.notes} under={<>{ask?.help ? <SendHelp api={m.api} help={ask.help} /> : null}{ask?.sendOn ? <SendOn item={m.key} /> : null}</>} />
              </Fold>
            </div>
          </div>
          <Rail m={m} asking={ask?.asking} />
        </div>
      </div>
      {viewer}
    </>
  );
}

export function ItemView({ view: v }: { readonly view: ViewOf<'item'> }) {
  return <ItemCase m={v.item} ask={v.ask} named={v.named} />;
}
