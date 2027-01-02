/**
 * The page of one tracked item (VAN-5017, VAN-5084), as item-model.ts lays
 * it out. Its head says what it is and its title (item-title.tsx), and for
 * work with parts what it is part of, or what an epic is for. Under it one
 * card says where it stands, what is in its way, and what to do next, and
 * holds every act. For work with no parts the card draws where it sits
 * (item-crossing.tsx), and for an epic its route, which zooms out to the
 * plan around it (epic/route.tsx). Summarize, in the head, opens Sprout's
 * words above it (item-summary.tsx). Then the work: what it is, its parts in the order they run, and
 * its Done when. Everything else folds to one line each (the rest of what
 * was written, what is for the agent, files, where its commits went, how it was
 * weighed, and its notes), and a fold a person opened stays open. Beside
 * the work, a column of its facts and its links, who filed it and how among
 * them. Every button calls the same
 * verbs the API and the agents call; a peek of the Work tab draws the same
 * view.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { RequestSide } from '../../../hub/src/web/public-item.ts';
import { useFileViewer } from '../kit/file-viewer.tsx';
import { PersonName } from '../kit/marks.tsx';
import { whoName } from '../lib/people.ts';
import { ItemTitle, useTitle } from './item-title.tsx';
import { ItemCard } from './item-card.tsx';
import { LockNote } from './item-lock.tsx';
import { useSummary } from './item-summary.tsx';
import { Fold } from './item-fold.tsx';
import { NamedIn } from '../kit/named-in.tsx';
import { RestsOn } from '../kit/rests-on.tsx';
import type { Rests } from '../../../hub/src/web/rests.ts';
import type { NamedList } from '../../../hub/src/identity/linked.ts';
import { DoneWhen } from './item-done-when.tsx';
import { Parts } from './item-parts.tsx';
import { Crossing, crosses } from './item-crossing.tsx';
import { Words, type Section } from './item-words.tsx';
import { ItemTeams } from './item-teams.tsx';
import { EpicAbout } from './item-epic.tsx';
import { FitProvider } from './epic/route.tsx';
import { Alignment, Frontier, Insight, Standing, Steps } from './item-sections.tsx';
import { Files, FileStrip } from './item-files.tsx';
import { OwnRequestActs } from './item-own.tsx';
import { GoalSection } from './item-goal.tsx';
import { JobsThatDoIt } from './item-jobs.tsx';
import { ItemNotes } from './item-notes.tsx';
import { RateCard } from './item-solved.tsx';
import { ParentLine } from './item-lead.tsx';
import { NoBody } from './item-write-body.tsx';
import { CameFrom } from '../frame/comments/came-from.tsx';
import { Rail } from './item-rail.tsx';

/** Words that come drawn as HTML; the one place this page takes them in as they are. */
const Prose = ({ html }: { readonly html: string }) => <div className="rec-body" dangerouslySetInnerHTML={{ __html: html }} />;

/** A section's place on the page, for a link to it. */
const anchorOf = (id: string): string => id.replace(':', '-');

/** One section of what was written, under its own heading; a brief line says a list's count alone. */
function Written({ s, shown, brief }: { readonly s: Section; readonly shown?: boolean; readonly brief?: boolean }) {
  return (
    <Fold id={s.id} anchor={anchorOf(s.id)} title={s.title} n={s.n} right={brief && s.n ? undefined : s.first} {...(shown ? { shown } : {})}>
      <Prose html={s.html} />
    </Fold>
  );
}

/** Whose words the body holds, over them, when someone other than the reader wrote it: their "I" is never read as the reader's own (VAN-5039). */
function Whose({ m }: { readonly m: ItemModel }) {
  if (!m.asker || !m.filing?.words) return null;
  const who = <PersonName who={m.asker} />;
  return m.filing.words === 'theirs' ? <h2 className="oi-whose">In the words of {who}</h2> : <h2 className="oi-whose">Filed by {who}, and changed by someone else since</h2>;
}

/** A first person: the words of whoever wrote it, which the line under a title has no room to say. */
const FIRST_PERSON = /\b(I|me|my|mine|we|us|our|ours)\b/i;

/** What an epic is for, in its first sentence. */
function Purpose({ m }: { readonly m: ItemModel }) {
  const says = m.body?.kind === 'work' ? m.body.purpose : undefined;
  return !says || (m.filing?.words && FIRST_PERSON.test(says)) ? null : <p className="it-for">{says}</p>;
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
        <Prose html={b.lead.html} />
      </section>
    );
  return b.sections.length ? <Whose m={m} /> : null;
}

/** The page of one item; a peek draws it too. */
export function ItemCase({ m, ask, named, rests }: { readonly m: ItemModel; readonly ask?: RequestSide | undefined; readonly named?: NamedList | undefined; readonly rests?: Rests | undefined }) {
  const title = useTitle(m);
  const summary = useSummary(m);
  const { onClick, viewer } = useFileViewer(m.files.flatMap((f) => (f.preview ? [{ name: f.name, href: f.href, preview: f.preview }] : [])));
  const runs = m.agents?.runs;
  const work = m.body?.kind === 'work' ? m.body : undefined;
  // A piece of work with no parts: its card draws where it sits, and its words stand beside its Done when.
  const one = !!m.crossing;
  const crossed = crosses(m);
  // Nobody wrote what the work is: one line asks for it, after the parts of a parent, which say more than it does.
  const unwritten = work && !work.lead && !work.sections.length && !work.agent ? <NoBody item={m.days.edit ? m.key : undefined} /> : null;
  // What was written past its first words, each a fold.
  const written = (
    <>
      {one ? null : work?.sections.map((s) => <Written key={s.id} s={s} brief />)}
      {work?.agent ? (
        <Fold id="agent" title="For the agent" {...(one ? { n: work.agent.n, right: work.agent.first } : {})}>
          <Prose html={work.agent.html} />
        </Fold>
      ) : null}
    </>
  );
  // An epic leads with its parts: what it is for is one line under its title, and the rest of its words are one fold after them.
  const epic = !!m.epic && (!!m.split || !!m.route);
  const holds = [...(work?.sections.map((s) => anchorOf(s.id)) ?? []), ...(work?.agent ? ['agent'] : []), ...(m.criteria ? ['done-when'] : [])];
  const under = m.frontier?.groups.reduce((n, g) => n + g.rows.length, 0);
  return (
    <FitProvider m={m}>
      <div className={one ? 'case item-case one-work' : 'case item-case'} onClick={onClick}>
        <ItemTitle m={m} title={title} acts={summary.button} under={m.partOf && !m.crossing?.parent ? <ParentLine p={m.partOf} /> : epic ? <Purpose m={m} /> : null} />
        <div className="oi-cols">
          <div className="oi-main">
            <LockNote m={m} />
            {summary.panel}
            <ItemCard m={m} title={title} foot={crossed ? <Crossing m={m} /> : undefined} />
            {ask ? <RateCard a={ask.asking} /> : null}
            {ask?.jobs ? <JobsThatDoIt jobs={ask.jobs} /> : null}
            {m.from ? <CameFrom f={m.from} /> : null}
            {/* A request that shipped says its words on its card, beside what they got. */}
            {one ? <Words m={m} lead={m.got ? null : <>{unwritten}<Lead m={m} /></>} sections={work?.sections ?? []} written={(s, shown) => <Written key={s.id} s={s} shown={shown} />} /> : m.got || epic ? null : <Lead m={m} />}
            {ask?.own ? <OwnRequestActs key={`${ask.own.title}-${ask.own.open}`} own={ask.own} /> : null}
            {one || m.parts || m.got ? null : unwritten}
            {m.goal ? <GoalSection g={m.goal} /> : null}
            {one ? null : <Parts m={m} />}
            <ItemTeams m={m} />
            {epic && (work?.lead || holds.length) ? (
              <EpicAbout lead={work?.lead?.html} whose={<Whose m={m} />} holds={holds}>
                {written}
                <DoneWhen m={m} />
              </EpicAbout>
            ) : null}
            {m.parts && !one ? unwritten : null}
            {epic || one ? null : <DoneWhen m={m} />}
            <div className="oi-folds">
              {epic ? null : written}
              {m.files.length ? (
                <Fold id="files" title="Files" n={m.files.length} right={m.folds.files} glance={<FileStrip files={m.files} />}>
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
              {rests ? (
                <Fold id="rests" title={rests.claim.stale.length ? 'What it rests on, out of date' : 'What it rests on'} n={rests.claim.lines.length} right={rests.claim.stale[0] ?? rests.claim.stands}>
                  <RestsOn claim={rests.claim} href={rests.href} />
                </Fold>
              ) : null}
              {named ? (
                <Fold id="named" title="Named in" n={named.in.length + named.more} right={named.in[0]?.title}>
                  <NamedIn list={named} />
                </Fold>
              ) : null}
              <ItemNotes m={m} ask={ask} />
            </div>
          </div>
          <Rail m={m} asking={ask?.asking} />
        </div>
      </div>
      {viewer}
    </FitProvider>
  );
}

export function ItemView({ view: v }: { readonly view: ViewOf<'item'> }) {
  return <ItemCase m={v.item} ask={v.ask} named={v.named} rests={v.rests} />;
}
