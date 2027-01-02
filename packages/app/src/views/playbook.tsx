/**
 * The Playbook (VAN-3223): how a desk works, in twelve parts. Whoever runs
 * it sees what is decided and what is left; everyone else reads it whole,
 * in plain sentences. A question stands on a page of its own, with what the
 * desk's own tickets say beside it and what an answer would change today.
 */
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { daysOf, detailsFor, sameAnswer, wholeAnswer, questionOf, type Answer, type Detail } from '../../../hub/src/service-desk/playbook/questions.ts';
import { dateText, listed } from '../../../hub/src/service-desk/playbook/words.ts';
import type { PartCard, PlaybookAsk, PlaybookParts, PlaybookTeam } from '../../../hub/src/web/playbook-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MenuButton, Switch, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { PageHeader, PageTitle } from '../kit/marks.tsx';
import { useActs } from '../lib/acts.tsx';
import { get } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { usePhone } from '../lib/window-width.ts';
import { useWrite } from '../lib/write.ts';
import { DeskTabs } from './desk-tabs.tsx';
import { NewsCards, TellTeam, type Told } from './playbook-tell.tsx';
import { PlayEditor, Plays, TeamPlays } from './playbook-plays.tsx';

type Page = ViewOf<'playbook'>;

const STATE: Readonly<Record<PartCard['state'], string>> = { decided: 'Decided', usual: 'Usual answer', yours: 'Your turn' };

function Head({ m, actions }: { readonly m: PlaybookParts | PlaybookTeam; readonly actions?: React.ReactNode }) {
  const phone = usePhone();
  const name = m.others.length ? <MenuButton label={m.space.name} ariaLabel="Which Playbook" align="left" items={m.others.map((o) => ({ label: o.name, href: o.href }))} /> : <span className="qd-of">{m.space.name}</span>;
  return (
    <>
      <PageHeader title={m.tabs.length && !phone ? 'Desk' : 'Playbook'} mode={name} actions={actions} />
      <DeskTabs tabs={m.tabs} />
    </>
  );
}

function Parts({ m }: { readonly m: PlaybookParts }) {
  const n = (s: PartCard['state']): number => m.parts.filter((x) => x.state === s).length;
  const counts = [n('decided') ? `${n('decided')} decided` : '', n('usual') ? `${n('usual')} on the usual answer` : '', n('yours') ? `${n('yours')} your turn` : ''].filter(Boolean).join(', ');
  return (
    <div className="playbook">
      <Head
        m={m}
        actions={
          <>
            <a className="btn" href="?as=team">
              Show it as the team sees it
            </a>
            <a className="btn" href={m.add}>
              Add a play
            </a>
          </>
        }
      />
      {m.next ? (
        <section className="pbk-next" aria-label="Next to decide">
          <div>
            <small>Next to decide</small>
            <h2>{m.next.ask}</h2>
            <p>{m.next.line}</p>
          </div>
          <a className="btn primary" href={m.next.href}>
            Decide it
          </a>
        </section>
      ) : null}
      <p className="pbk-count">
        <b>
          {m.parts.length} parts of a {m.desk ? 'desk' : 'team'} that runs well
        </b>
        {counts}
      </p>
      <ol className="pbk-parts">
        {m.parts.map((x) => (
          <li key={x.n}>
            <span className="pbk-top">
              {x.n}
              <span className={`pbk-pill ${x.state}`}>{STATE[x.state]}</span>
            </span>
            <a href={x.href}>{x.name}</a>
            <span>{x.line}</span>
          </li>
        ))}
      </ol>
      {m.know || m.talk ? (
        <div className="pbk-two">
          {m.know ? (
            <section className="pbk-card">
              <h2>Does the team know?</h2>
              {m.know.length ? (
                <ul className="pbk-know">
                  {m.know.map((k) => (
                    <li key={k.line}>
                      <span>{k.line}</span>
                      <span className={`pbk-pill ${k.not.length ? 'yours' : 'decided'}`}>{knows(k)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Nothing changed in the last 30 days.</p>
              )}
            </section>
          ) : null}
          {m.talk ? (
            <section className="pbk-card">
              <h2>Talk about it on {m.talk.on}</h2>
              <p>{m.talk.line}</p>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Who has read a line, or who has not while anyone is left: two by name, and the rest by how many. */
function knows({ read, not }: { readonly read: readonly string[]; readonly not: readonly string[] }): string {
  const who = not.length ? not : read;
  const names = who.length > 3 ? [...who.slice(0, 2), `${who.length - 2} more`] : who;
  return `${listed(names)} ${!not.length ? 'read it' : not.length === 1 ? 'has not' : 'have not'}`;
}

function Team({ m }: { readonly m: PlaybookTeam }) {
  const [find, setFind] = useState('');
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const has = (...text: readonly string[]): boolean => words.every((w) => text.join(' ').toLowerCase().includes(w));
  const plays = m.plays.filter((x) => has(x.title, ...x.steps.map((s) => s.text)));
  const parts = m.parts.filter((x) => has(x.name, ...x.says));
  return (
    <div className="playbook">
      <Head
        m={m}
        actions={
          m.back ? (
            <a className="btn" href={m.back}>
              Decide how we work
            </a>
          ) : undefined
        }
      />
      <input className="field pbk-find" type="search" aria-label="Find something in the Playbook" placeholder="What do we do when…" value={find} onChange={(e) => setFind(e.target.value)} />
      <NewsCards slug={m.space.slug} news={m.news} since={m.since} />
      {plays.length ? (
        <>
          <h2 className="pbk-head">What we do when</h2>
          <TeamPlays rows={plays} />
          {parts.length ? <h2 className="pbk-head">How we work</h2> : null}
        </>
      ) : null}
      {plays.length || parts.length ? null : <p className="pbk-own">Nothing in this Playbook says that.</p>}
      {parts.length ? <div className="pbk-card pbk-team">
        {parts.map((x) => (
          <section key={x.name}>
            <h2>{x.name}</h2>
            <div>
              {x.says.map((s) => (
                <p key={s}>{s}</p>
              ))}
            </div>
          </section>
        ))}
      </div> : null}
    </div>
  );
}

/** Days of the year a desk is closed, each taken off with a press. */
function Days({ value, set, shut }: { readonly value: string; readonly set: (v: string) => void; readonly shut: boolean }) {
  const [day, setDay] = useState('');
  const days = daysOf(value);
  return (
    <span className="pbk-set">
      {days.map((d) => (
        <button key={d} type="button" className="pbk-val" disabled={shut} aria-label={`Take off ${dateText(d)}`} onClick={() => set(days.filter((x) => x !== d).join(','))}>
          {dateText(d)}
          {shut ? null : <Icon name="close" size={12} />}
        </button>
      ))}
      {shut ? null : (
        <>
          <input className="field" type="date" aria-label="A day you are closed" value={day} onChange={(e) => setDay(e.target.value)} />
          <button type="button" className="btn sm" disabled={!day} onClick={() => (set([...new Set([...days, day])].sort().join(',')), setDay(''))}>
            Add the day
          </button>
        </>
      )}
    </span>
  );
}

function DetailRow({ d, value, set, people, shut }: { readonly d: Detail; readonly value: string; readonly set: (v: string) => void; readonly people: PlaybookAsk['people']; readonly shut: boolean }) {
  const picked = daysOf(value);
  return (
    <div className="pbk-row">
      <span>{d.label}</span>
      {d.kind === 'switch' ? (
        <Switch on={value === 'on'} label={d.label} disabled={shut} onFlip={(on) => set(on ? 'on' : 'off')} />
      ) : d.kind === 'days' ? (
        <Days value={value} set={set} shut={shut} />
      ) : d.kind === 'people' ? (
        <span className="pbk-set">
          {people.map((h) => (
            <button key={h.id} type="button" className="pbk-val" disabled={shut} aria-pressed={picked.includes(h.id)} onClick={() => set((picked.includes(h.id) ? picked.filter((x) => x !== h.id) : [...picked, h.id]).join(','))}>
              {h.name}
            </button>
          ))}
        </span>
      ) : shut ? (
        <span>{d.options.find((o) => o.value === value)?.label}</span>
      ) : (
        <MenuButton label={d.label} ariaLabel={d.label} align="right" className="pbk-val" items={d.options.map((o) => ({ label: o.label, value: o.value, checked: o.value === value }))} onPick={set} />
      )}
    </div>
  );
}

function Ask({ m }: { readonly m: PlaybookAsk }) {
  const q = questionOf(m.id)!;
  const { say } = useActs();
  const { run, busy, error } = useWrite();
  // The settings say what no choice here does, so none stands until one is picked.
  const [a, setA] = useState<Answer>(m.own ? { pick: [], with: m.answer.with } : (m.filled?.answer ?? m.answer));
  /** The answer that waits for its line to the team. */
  const [telling, setTelling] = useState<Answer>();
  const shut = m.closed !== undefined;
  const details = a.pick.length ? detailsFor(q, a.pick) : [];
  const valid = a.pick.length > 0 && details.every((d) => d.kind !== 'people' || daysOf(a.with[d.id]).length > 0);
  const url = `/api/v1/playbook/${encodeURIComponent(m.space.slug)}/${encodeURIComponent(m.id)}`;
  const changes = useQuery({ queryKey: ['playbook-changes', m.space.slug, m.id, a], queryFn: ({ signal }) => get<{ changes: string }>(`${url}/changes?answer=${encodeURIComponent(JSON.stringify(a))}`, signal), enabled: m.desk && !shut && valid, placeholderData: keepPreviousData, retry: false });
  const change = (to: Answer): void => (setA(to), setTelling(undefined));
  const pick = (id: string): void => {
    const next = !m.many ? [id] : a.pick.includes(id) ? a.pick.filter((x) => x !== id) : m.choices.map((c) => c.id).filter((c) => c === id || a.pick.includes(c));
    change(next.length ? { pick: next, with: { ...wholeAnswer(q, { pick: next, with: a.with }).with } } : { pick: [], with: a.with });
  };
  const name = (id: string): string => m.people.find((h) => h.id === id)?.name ?? 'someone';
  const short = (x: Answer): string => q.short(x, name);
  const send = (answer: Answer, told?: Told): void =>
    void run('PUT', url, { ...answer, ...told }, () => {
      say('Decided. The desk works this way from now on.');
      navigate(m.then);
    });
  const decide = (answer: Answer): void => (m.tell && (m.own !== undefined || !sameAnswer(m.answer, answer)) ? setTelling(answer) : send(answer));
  return (
    <div className="playbook">
      <div className="pbk-ask">
        <ul className="pbk-list" aria-label="Parts of the Playbook">
          {m.parts.map((x) => (
            <li key={x.name}>
              <a href={x.href} {...(x.on ? { 'aria-current': 'true' as const } : {})}>
                <span className={x.decided ? 'pbk-tick' : 'pbk-tick open'} role="img" aria-label={x.decided ? 'Decided' : 'Not decided yet'}>
                  {x.decided ? <Icon name="check" size={11} /> : null}
                </span>
                {x.name}
              </a>
            </li>
          ))}
        </ul>
        <section className="pbk-mid">
          <p className="pbk-of">
            <span>{m.of}</span>
            {m.given ? <span>{m.given}</span> : null}
          </p>
          <PageTitle>{m.ask}</PageTitle>
          <p className="pbk-why">{m.why}</p>
          {m.own || m.filled ? <p className="pbk-own">{m.own ?? m.filled?.says}</p> : null}
          <div className="pbk-picks" role={m.many ? 'group' : 'radiogroup'} aria-label={m.ask}>
            {m.choices.map((c) => (
              <button key={c.id} type="button" className="pbk-pick" role={m.many ? 'checkbox' : 'radio'} aria-checked={a.pick.includes(c.id)} disabled={shut} onClick={() => pick(c.id)}>
                <i>{m.many && a.pick.includes(c.id) ? <Icon name="check" size={12} /> : null}</i>
                <span>
                  <b>
                    {c.label}
                    {c.usual ? <span className="pbk-pill usual">Usual answer</span> : null}
                  </b>
                  <small>{c.line}</small>
                </span>
              </button>
            ))}
          </div>
          {details.length ? (
            <div className="pbk-card pbk-rows">
              {details.map((d) => (
                <DetailRow key={d.id} d={d} value={a.with[d.id] ?? d.usual} people={m.people} shut={shut} set={(v) => change({ ...a, with: { ...a.with, [d.id]: v } })} />
              ))}
            </div>
          ) : null}
          {telling ? <TellTeam start={!m.own && short(telling) === short(m.answer) ? '' : short(telling)} busy={busy} error={error} send={(told) => send(telling, told)} back={() => setTelling(undefined)} /> : <WriteError text={error} />}
          {telling ? null : <div className="pbk-foot">
            {shut ? (
              <span className="pbk-own">{m.closed}</span>
            ) : (
              <button type="button" className="btn" disabled={busy} onClick={() => decide(wholeAnswer(q, { pick: m.usual, with: {} }))}>
                Use the usual answer
              </button>
            )}
            <a className="btn apart" href={m.back}>
              Back
            </a>
            {shut ? null : (
              <button type="button" className="btn primary" disabled={busy || !valid} onClick={() => decide({ pick: a.pick, with: Object.fromEntries(details.map((d) => [d.id, a.with[d.id] ?? d.usual])) })}>
                {m.tell ? 'Decide and tell the team' : 'Decide it'}
              </button>
            )}
          </div>}
        </section>
        <aside className="pbk-side" aria-label="What to know">
          {m.fact ? (
            <section className="pbk-card">
              <h2>On your desk now</h2>
              <b className="pbk-big">{m.fact.big}</b>
              <p>{m.fact.line}</p>
            </section>
          ) : null}
          {m.desk && !shut ? (
            <section className="pbk-card">
              <h2>What changes when you decide</h2>
              <p aria-live="polite">{!valid ? 'Pick an answer to see it.' : changes.isError ? 'This could not be read. Your answer still holds once you decide.' : (changes.data?.changes ?? 'Reading your desk.')}</p>
            </section>
          ) : null}
          <section className="pbk-card">
            <h2>How you will know it is kept</h2>
            <p>{m.kept}</p>
          </section>
          {m.settings ? (
            <p className="pbk-own">
              This is also in the space&apos;s settings. <a href={m.settings}>Open them</a>
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

export function PlaybookView({ view: m }: { readonly view: Page }) {
  switch (m.at) {
    case 'parts':
      return <Parts m={m} />;
    case 'team':
      return <Team m={m} />;
    case 'ask':
      return <Ask key={m.id} m={m} />;
    case 'plays':
      return <Plays m={m} />;
    case 'play':
      return <PlayEditor key={m.id ?? 'new'} m={m} />;
  }
}
