/**
 * One person's own page of the Control room (VAN-5048): what is wrong and
 * what fixes it, what their agent starts with, how it is set up, what it is
 * signed in to, what acts in their name, where they can go, and what they
 * used. Most of it is the pane's own model, so it draws at once; the hub is
 * asked for the rest. Everybody else stands beside it, the worst first.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { calls, fails, money, pl, showsOwn, told, untold, used } from '../../../../hub/src/web/admin-pane/facts.ts';
import { adminPersonHref, oneOf, NAMES, paneHref, type One } from '../../../../hub/src/web/admin-pane/paths.ts';
import { factsLine, firstOf, flagsOf, type Flag } from '../../../../hub/src/web/admin-pane/person-facts.ts';
import type { PersonFixes, PersonLine, PersonPage, PersonWords } from '../../../../hub/src/web/admin-pane/person-shape.ts';
import { wrongOf } from '../../../../hub/src/web/admin-pane/reads-facts.ts';
import { ordered, sortOf } from '../../../../hub/src/web/admin-pane/rows.ts';
import type { PaneModel, PanePerson } from '../../../../hub/src/web/admin-pane/shape.ts';
import type { Roster } from '../../../../hub/src/web/sprout-console/blocks.ts';
import { Icon } from '../../kit/icon.tsx';
import { PageTitle } from '../../kit/marks.tsx';
import { ActsContext, useActs } from '../../lib/acts.tsx';
import { get, send } from '../../lib/api.ts';
import { navigate } from '../../lib/router.ts';
import { useReads } from '../sprout-console/do.ts';
import { CallText, giving, HeadActs, WithAct } from './acts.tsx';
import { Days } from './bits.tsx';
import type { Go } from './grid.tsx';
import { n } from './meter.tsx';
import { SideSheet } from './sheet.tsx';
import { ByTool, ONE, oneUrl, StartsWith, type OwnWords } from './starts.tsx';

/** How many people the list beside the page draws; the rest are found by name. */
const LIST = 300;

/** Everybody, the worst first, each with how much is wrong. */
function Others({ m, all, id, one }: { readonly m: PaneModel; readonly all: readonly PanePerson[]; readonly id: string; readonly one: One }) {
  const [typed, setTyped] = useState('');
  const words = typed.trim().toLowerCase();
  const hits = words ? all.filter((p) => p.name.toLowerCase().includes(words)) : all;
  return (
    <aside className="ppl" aria-label="Everybody">
      <a className="all" href={paneHref({ across: m.reads ? 'reads' : undefined, month: one.month })}>
        <Icon name="left" size={14} />
        All {n(all.length)}
      </a>
      <input className="field" placeholder="Find" aria-label="Find a person" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
      <div className="lst">
        {hits.slice(0, LIST).map((p) => {
          const wrong = wrongOf(m, p);
          return (
            <a key={p.id} href={nextTo(p, one)} aria-current={p.id === id || undefined}>
              <span>{p.name}</span>
              {wrong.length ? (
                <i className={wrong[0]!.tone === 'bad' ? 'b' : 'w'} title={wrong.map((w) => w.says).join(', ')}>
                  {wrong.length}
                </i>
              ) : null}
            </a>
          );
        })}
        {hits.length ? null : <p className="mut em">Nobody by that name.</p>}
        {hits.length > LIST ? <p className="mut em">Find the other {n(hits.length - LIST)} by name.</p> : null}
      </div>
    </aside>
  );
}
/** The same view of somebody else: a space is one person's to work in, so it does not carry over. */
const nextTo = (p: PanePerson, one: One): string => adminPersonHref(p.id, { see: one.see, agent: one.agent, month: one.month });

function FlagLine({ f, p, fixes, roster }: { readonly f: Flag; readonly p: PanePerson; readonly fixes: PersonFixes; readonly roster: Roster }) {
  const cls = f.tone === 'bad' ? 'flag b' : 'flag';
  const { fix } = f;
  if (fix && 'act' in fix)
    return (
      <WithAct className={cls} act={fixes[fix.act]} roster={roster}>
        {(act) => (
          <>
            <span>{f.text}</span>
            {act}
          </>
        )}
      </WithAct>
    );
  const me = [`user:${p.id}`];
  return (
    <div className={cls}>
      <span>{f.text}</span>
      {fix ? <CallText className="lnk" label={fix.label} call={'give' in fix ? giving(me, { give: fix.give }) : giving(me, { take: 'all' }, `Take every tool back from ${p.name}?`)} /> : null}
    </div>
  );
}

function Kv({ l, roster }: { readonly l: PersonLine; readonly roster: Roster }) {
  return (
    <WithAct className="kv" act={l.act} roster={roster}>
      {(act) => (
        <>
          <span className="k">{l.k}</span>
          <span className="v">
            {l.bad ? <b className="bad">{l.v}</b> : l.v}
            {l.sub ? <small>{l.sub}</small> : null}
          </span>
          <span className="e">{act}</span>
        </>
      )}
    </WithAct>
  );
}
const Kvs = ({ list, roster }: { readonly list: readonly PersonLine[]; readonly roster: Roster }) => <>{list.map((l, i) => <Kv key={`${l.k}:${i}`} l={l} roster={roster} />)}</>;

/** The copies their computers hold, each as a fact of how they are set up. */
function copiesOf(m: PaneModel, p: PanePerson, page: PersonPage): readonly PersonLine[] {
  const old = m.reads?.people[p.id]?.old ?? [];
  if (!page.copies.length) return [{ k: 'Copy on a computer', v: 'None known', sub: p.invited ? 'Waits for the first sign-in' : 'A session that starts on one says so' }];
  return page.copies.map((c): PersonLine => {
    const late = old.filter((o) => o.machine === c.machine);
    const what = late.map((o) => `version ${o.version} of ${m.reads?.sources.find((s) => s.id === o.source)?.name ?? 'one of them'}`).join(', ');
    return { k: `Copy on ${c.machine}`, v: late.length ? `Still ${what}` : 'Up to date', sub: `${c.says}${c.asked ? '. Asked to read again' : ''}`, ...(late.length ? { bad: true as const } : {}), ...(late.length && !c.asked && page.fixes.reread ? { act: page.fixes.reread } : {}) };
  });
}

function MoneyAndUse({ m, p }: { readonly m: PaneModel; readonly p: PanePerson }) {
  const own = showsOwn(m, p);
  const [spent, lost, n30] = [used(p), untold(p), calls(p)];
  let inside: ReactNode;
  if (p.hidden) inside = <p className="mut em">What they used and cost is not yours to see.</p>;
  else if (!spent && !own) inside = <p className="mut em">{`Nothing spent in ${m.monthName}. What they ran is not yours to see.`}</p>;
  else if (!spent && !n30) inside = <p className="mut em">{p.last === null ? 'Nothing yet. The days show here after the first chat.' : `Nothing in ${m.monthName}.`}</p>;
  else
    inside = (
      <>
        <div className="nums">
          <span>
            <b>{money(spent)}</b>
            <small>in {m.monthName}</small>
          </span>
          {lost >= 1 ? (
            <span>
              <b>{money(lost)}</b>
              <small>not reported</small>
            </span>
          ) : null}
          {own ? (
            <>
              <span>
                <b>{n(n30)}</b>
                <small>tool calls, 30 days</small>
              </span>
              <span>
                <b>{n(fails(p))}</b>
                <small>failed</small>
              </span>
            </>
          ) : null}
        </div>
        {spent ? <Days small days={m.days} values={p.spend} told={p.rep} seen={p.seen} says={`${money(spent)} used, ${money(told(p))} reported`} /> : null}
        {p.sent ? <p className="mut em">Their computers sent Tally {money(p.sent)} of agent work. Their agents reported {money(p.said ?? 0)} here.</p> : null}
      </>
    );
  return (
    <section>
      <h2>Money and use</h2>
      {inside}
    </section>
  );
}

function One({ m, p, one, before, after }: { readonly m: PaneModel; readonly p: PanePerson; readonly one: One; readonly before: PanePerson | undefined; readonly after: PanePerson | undefined }) {
  const { say } = useActs();
  const reads = useReads();
  const q = useQuery({ queryKey: [ONE, p.id, 'page'], queryFn: ({ signal }) => get<PersonPage>(oneUrl(p.id), signal), retry: false });
  const page = q.data;
  const [words, setWords] = useState<PersonWords>();
  const [busy, setBusy] = useState(false);
  const first = firstOf(p);
  const roster = page?.roster ?? {};
  const show = (): void => {
    navigate(adminPersonHref(p.id, { ...one, see: 'words' }), { replace: true });
    requestAnimationFrame(() => document.getElementById('own-words')?.scrollIntoView({ block: 'center' }));
  };
  const own: OwnWords = {
    words,
    busy,
    open: () => {
      if (words) return show();
      setBusy(true);
      send<PersonWords>('POST', oneUrl(p.id, '/words'))
        .then((w) => (setWords(w), show()))
        .catch((e: unknown) => say(e instanceof Error && e.message ? e.message : 'The hub did not answer. Try again.'))
        .finally(() => setBusy(false));
    },
  };
  const step = (to: PanePerson | undefined, says: string, mark: string): ReactNode => (
    <button type="button" className="btn sm" aria-label={says} title={to?.name} disabled={!to} onClick={() => to && navigate(nextTo(to, one), { replace: true })}>
      {mark}
    </button>
  );
  return (
    <div className="det">
      <a className="back" href={paneHref({ across: m.reads ? 'reads' : undefined, month: one.month })}>
        <Icon name="left" size={14} />
        Everyone
      </a>
      <div className="hd">
        <div className="say">
          <PageTitle>{p.name}</PageTitle>
        </div>
        <div className="rt">
          {step(before, 'The person before', '↑')}
          {step(after, 'The next person', '↓')}
        </div>
      </div>
      <p className="fct">
        {factsLine(m, p)}
        {page?.says ? ` ${page.says}` : ''}
      </p>
      {page?.acts.length ? <HeadActs acts={page.acts} roster={roster} className="acts2" /> : null}
      {flagsOf(m, p, page).map((f, i) => (
        <FlagLine key={`${f.is}:${i}`} f={f} p={p} fixes={page?.fixes ?? {}} roster={roster} />
      ))}
      {q.error ? <p className="mut em">{q.error.message}</p> : null}
      {reads ? <p className="mut em">You can read this, not change it.</p> : null}
      {p.left ? (
        Object.keys(p.hold).length ? (
          <section className="st1">
            <div className="ph">
              <h2>What {first} still holds</h2>
            </div>
            <ByTool m={m} p={p} page={page} one={{}} stack={undefined} />
          </section>
        ) : null
      ) : m.reads ? (
        <StartsWith m={m} p={p} page={page} one={one} own={own} />
      ) : null}
      {page ? (
        <div className="two">
          {page.setup.length ? (
            <section>
              <h2>How it is set up</h2>
              <Kvs list={[...page.setup, ...(p.left ? [] : copiesOf(m, p, page))]} roster={roster} />
            </section>
          ) : null}
          <section>
            {p.left ? null : (
              <>
                <h2>Signed in to</h2>
                {page.signed.length ? <Kvs list={page.signed} roster={roster} /> : <p className="mut em">Nothing here needs a sign-in of {first}'s own.</p>}
              </>
            )}
            <h2 className={p.left ? undefined : 'nx'}>Acts in {first}'s name</h2>
            {page.names.length ? <Kvs list={page.names} roster={roster} /> : <p className="mut em">{p.invited ? 'Nothing yet. ' : ''}No key, no agent, no job.</p>}
          </section>
          <section>
            <h2>Where {first} can go</h2>
            <Kvs list={page.places} roster={roster} />
            <p className="mut em">{page.owns}</p>
          </section>
          <MoneyAndUse m={m} p={p} />
        </div>
      ) : null}
    </div>
  );
}

export function PersonView({ m, id, query }: { readonly m: PaneModel; readonly id: string; readonly query: string }) {
  const one = useMemo(() => oneOf(new URLSearchParams(query)), [query]);
  const all = useMemo(() => ordered(m, m.people.filter((p) => !p.away), sortOf(undefined, m.reads ? 'reads' : undefined)), [m]);
  const client = useQueryClient();
  const outer = useActs();
  const acts = useMemo(() => ({ ...outer, refresh: async () => void (await Promise.all([outer.refresh(), client.invalidateQueries({ queryKey: [ONE] })])) }), [outer, client]);
  const p = m.people.find((x) => x.id === id);
  const name = m.names?.find((x) => x.id === id);
  const at = all.findIndex((x) => x.id === id);
  // A sheet opened from here stays over this page; anything else it asks for is the Control room's.
  const go: Go = (to) => navigate(to.sheet && !to.sheet.startsWith('person:') ? adminPersonHref(id, { ...one, sheet: to.sheet }) : to.sheet ? adminPersonHref(to.sheet.slice('person:'.length)) : paneHref({ month: one.month, ...to }));
  return (
    <div className="op ad">
      <div className="one">
        <Others m={m} all={all} id={id} one={one} />
        {p ? (
          <ActsContext.Provider value={acts}>
            <One key={p.id} m={m} p={p} one={one} before={at > 0 ? all[at - 1] : undefined} after={at >= 0 ? all[at + 1] : undefined} />
          </ActsContext.Provider>
        ) : (
          <div className="det">
            <a className="back" href={paneHref({ across: m.reads ? 'reads' : undefined, month: one.month })}>
              <Icon name="left" size={14} />
              Everyone
            </a>
            <div className="hd">
              <div className="say">
                <PageTitle>{name ? name.name : 'Nobody here goes by that address'}</PageTitle>
              </div>
            </div>
            {name ? (
              <p className="fct">
                It is only a name an issue tracker mentioned, so it has no agent and is not counted. <a href={paneHref({ month: one.month, sheet: `${NAMES}:${name.id}` })}>Join it to its person</a>
              </p>
            ) : null}
          </div>
        )}
      </div>
      {one.sheet ? <SideSheet m={m} at={one.sheet} go={go} close={() => navigate(adminPersonHref(id, { ...one, sheet: undefined }), { replace: true })} /> : null}
    </div>
  );
}
