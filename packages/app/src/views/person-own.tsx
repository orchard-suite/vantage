/**
 * What only its owner sees and does on their own page (VAN-5102): the
 * badges new since they last looked, what they say about themselves, which
 * badges stand first and which they keep to themselves, and the private
 * half: what is close, their year, and what they have tried. Nobody else
 * reads any of it, not a manager and not an admin (VAN-3094).
 */
import { useState, type FormEvent } from 'react';
import type { NewsLine } from '../../../hub/src/badges/news.ts';
import type { ToldBadge } from '../../../hub/src/badges/shown.ts';
import { ABOUT_MAX, ASK_MAX } from '../../../hub/src/people/about.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { AnyBadge } from '../kit/badge.tsx';
import { BadgeButton, BadgeWords, PrestigeCard } from '../kit/badge-parts.tsx';
import { PART_KEY } from '../kit/badge-shapes.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { useWrite } from '../lib/write.ts';
import { Head } from './person.tsx';

type PersonPage = ViewOf<'person'>;
type Badges = NonNullable<PersonPage['profile']['badges']>;
const PREFS = '/api/v1/me/prefs';
const PICKS = '/api/v1/badges/picks';
/** The badges a person may put first. */
const MOST = 6;

function FreshRow({ line: l, picked }: { readonly line: NewsLine; readonly picked: readonly string[] }) {
  const w = useWrite();
  const [stay, setStay] = useState(false);
  if (l.prestige && !stay)
    return (
      <li className="wide">
        <PrestigeCard art={l.art} does={l.why} mark={l.mark} offer={l.prestige} onStay={() => setStay(true)} />
      </li>
    );
  const first = picked.includes(l.art.id);
  return (
    <li>
      <span className="pf-art">
        <BadgeButton art={l.art} size={l.art.look === 'pin' ? 60 : 96} mark={l.mark} rare={l.rare} />
      </span>
      <div>
        <h3>{l.art.name}</h3>
        <p>
          {l.word ? `${l.word}. ` : ''}
          {l.why}
          {l.thing ? (
            <>
              {' '}
              <a href={l.thing.href}>{l.thing.title}</a>
            </>
          ) : null}
        </p>
        {l.share || l.next ? <p className="q">{[l.share, l.next].filter(Boolean).join(' ')}</p> : null}
        {l.picks && !first ? (
          <button type="button" className="btn sm" disabled={w.busy} onClick={() => void w.run('PUT', PICKS, { badges: [l.art.id, ...picked.filter((id) => id !== 'founding-member')].slice(0, MOST) })}>
            Put in my showcase
          </button>
        ) : null}
        <WriteError text={w.error} />
      </div>
    </li>
  );
}

/** What is new since they last looked, big. */
export function Fresh({ fresh, picked }: { readonly fresh: NonNullable<PersonPage['fresh']>; readonly picked: readonly string[] }) {
  const near = /^(today|yesterday)$/i.test(fresh.since);
  return (
    <section>
      <Head>{near ? `New ${fresh.since.toLowerCase()}` : `New since ${fresh.since}`}</Head>
      <ul className="pf-fresh">
        {fresh.lines.map((l) => (
          <FreshRow key={l.art.id} line={l} picked={picked} />
        ))}
      </ul>
    </section>
  );
}

/** What the page says about them, in their own words. */
export function AboutForm({ about, ask, done }: { readonly about: string; readonly ask: readonly string[]; readonly done: () => void }) {
  const w = useWrite();
  const [text, setText] = useState(about);
  const [asks, setAsks] = useState(ask.join(', '));
  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const list = [...new Set(asks.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))];
    if (list.length > ASK_MAX) return w.fail(`Up to ${ASK_MAX} things to ask about.`);
    if (await w.run('PUT', PREFS, { 'profile.about': { text: text.trim(), ask: list } })) done();
  };
  return (
    <form className="pf-form" onSubmit={(e) => void save(e)}>
      <label htmlFor="pf-about">What you do</label>
      <textarea id="pf-about" className="field" rows={4} maxLength={ABOUT_MAX} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      <label htmlFor="pf-ask">Ask me about, with commas between</label>
      <input id="pf-ask" className="field" value={asks} onChange={(e) => setAsks(e.target.value)} />
      <div className="bp-acts">
        <button type="submit" className="btn sm primary" disabled={w.busy}>
          Save
        </button>
        <button type="button" className="btn sm" onClick={done}>
          Cancel
        </button>
      </div>
      <WriteError text={w.error} />
    </form>
  );
}

/** A wall of badges to press: each says whether it is on, and where it stands when the order counts. */
function Wall({ arts, label, at, press }: { readonly arts: readonly ToldBadge[]; readonly label: string; readonly at: (id: string) => string | undefined; readonly press: (id: string) => void }) {
  return (
    <div className="pf-wall" role="group" aria-label={label}>
      {arts.map((a) => {
        const on = at(a.id);
        return (
          <button key={a.id} type="button" aria-pressed={on !== undefined} onClick={() => press(a.id)}>
            <AnyBadge art={a} size={a.look === 'pin' ? 34 : 48} />
            <span>
              <BadgeWords b={{ name: a.name, does: a.does }} />
            </span>
            {on ? <i>{on}</i> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Which badges stand first, in which order, and which stay with them alone. */
export function ChooseBadges({ badges, hide, done }: { readonly badges: Badges; readonly hide: NonNullable<PersonPage['hide']>; readonly done: () => void }) {
  const w = useWrite();
  const own = badges.badges.filter((b) => b.look !== 'crest');
  const [picks, setPicks] = useState<readonly string[]>(own.slice(0, badges.picked).map((b) => b.id));
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set(hide.ids));
  const [all, setAll] = useState(hide.all);
  const save = async (): Promise<void> => {
    if (await w.run('PUT', PREFS, { 'badges.hide': { all, ids: [...kept] } }, () => undefined)) if (await w.run('PUT', PICKS, { badges: picks })) done();
  };
  const pick = (id: string): void => setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < MOST ? [...p, id] : p));
  const keep = (id: string): void =>
    setKept((k) => {
      const next = new Set(k);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <div className="pf-choose">
      <p>
        Press up to {MOST}, in the order you want. {picks.length ? null : 'Until you pick, the ones that stand out most fill it.'}
        {picks.length ? (
          <button type="button" className="pf-link" onClick={() => setPicks([])}>
            Let it fill itself
          </button>
        ) : null}
      </p>
      <Wall arts={own} label="Badges that stand first" at={(id) => (picks.includes(id) ? String(picks.indexOf(id) + 1) : undefined)} press={pick} />
      <details>
        <summary>Keep some to yourself{all ? ': all of them' : kept.size ? `: ${kept.size}` : ''}</summary>
        <label className="pf-check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          Keep all my badges to myself
        </label>
        {all ? null : (
          <>
            <p>Or press the ones only you should see.</p>
            <Wall arts={[...badges.badges, ...badges.firsts]} label="Badges only you see" at={(id) => (kept.has(id) ? 'Yours' : undefined)} press={keep} />
          </>
        )}
      </details>
      <div className="bp-acts">
        <button type="button" className="btn sm primary" disabled={w.busy} onClick={() => void save()}>
          Save
        </button>
        <button type="button" className="btn sm" onClick={done}>
          Cancel
        </button>
      </div>
      <WriteError text={w.error} />
    </div>
  );
}

const count = (n: number): string => n.toLocaleString('en-US');
const split = (all: number, agents: number): string => (!agents ? 'All by you' : agents >= all ? 'All by your agents' : `${count(all - agents)} by you, ${count(agents)} by your agents`);

/** The half of the page nobody else sees. */
export function OwnPartView({ own }: { readonly own: NonNullable<PersonPage['own']> }) {
  const y = own.year;
  const stats: readonly (readonly [string, number, string])[] = [
    ['Items finished', y.finished, y.finished ? split(y.finished, y.byAgents) : 'With proof'],
    ['Pages written', y.pages, y.pages ? split(y.pages, y.pagesByAgents) : 'By you or your agents'],
    ['Decisions', y.decisions, 'In your own words'],
    ['Sent to agents', y.runs, y.atOnce ? `Most at one time: ${count(y.atOnce)}` : 'That finished work'],
    ['Guide pages read', y.read, `of ${y.readOf}`],
  ];
  return (
    <section className="pf-own" aria-label="Only you see this part">
      <p className="pf-only">
        <span>
          <Icon name="eyeoff" size={14} />
          Only you see this part
        </span>
        <a href="?as=others">See it as others do</a>
      </p>
      {own.closest.length ? (
        <section>
          <Head>Closest to you</Head>
          <ul className="pf-near">
            {own.closest.map((c) => (
              <li key={c.art.id}>
                <BadgeButton art={c.art} size={56} />
                <div>
                  <b>{c.art.name}</b>
                  <span>
                    Next, {c.next.to.replace('to ', '')}. {c.does}
                  </span>
                  <progress max={c.next.need} value={c.next.count} aria-label={`${c.art.name}: ${count(c.next.count)} of ${count(c.next.need)}`} />
                  <span>
                    {count(c.next.count)} of {count(c.next.need)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section>
        <Head aside={<span className="pf-n">{y.year}</span>}>Your year</Head>
        <dl className="pf-stats">
          {stats.map(([name, n, sub]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                <strong>{count(n)}</strong>
                <span>{sub}</span>
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section>
        <Head
          aside={
            <span className="pf-n">
              {own.tried.done} of {own.tried.of} features. Press a dot to learn that one.
            </span>
          }
        >
          What you have tried
        </Head>
        <div className="pf-tried">
          {own.tried.parts.map((p) => (
            <div key={p.part} className={`bd-c-${PART_KEY[p.part]}`}>
              <span>{p.part}</span>
              <div>
                {p.dots.map((d) => (
                  <a key={d.title} href={d.href} title={`${d.title}${d.done ? '' : ', not yet'}`} aria-label={`${d.title}${d.done ? ', tried' : ', not yet'}`} className={d.done ? 'on' : ''} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}
