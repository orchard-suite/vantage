/**
 * Badges for whoever runs the hub (VAN-5102): whether they are on, how many
 * people hold each one, never who, and Founding Member, which a Platform
 * admin gives by their own hand. A saved one waits here, where only the
 * admins who may give it read it.
 */
import { useState, type FormEvent } from 'react';
import type { AdminBadge } from '../../../hub/src/badges/admin.ts';
import type { Founder, Founders } from '../../../hub/src/badges/founders.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { ADMIN_BADGES, PEOPLE_TABS, PEOPLE_TAB_WORDS, peopleHref } from '../../../hub/src/web/people-paths.ts';
import { userWho } from '../../../hub/src/auth/address.ts';
import { AdmSec } from '../kit/admin.tsx';
import { BadgeArt } from '../kit/badge.tsx';
import { BadgeButton, BadgeWords } from '../kit/badge-parts.tsx';
import { Segmented, WriteError } from '../kit/controls.tsx';
import { PageHeader, PersonFace, PersonName } from '../kit/marks.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { useWrite } from '../lib/write.ts';

const URL = '/api/v1/admin/badges';
const FOUNDERS = `${URL}/founders`;
type State = ViewOf<'admin-badges'>['badges']['state'];
const SAYS: Readonly<Record<State, string>> = {
  off: 'Off. Nobody sees a badge. What people did and hold is kept.',
  practice: 'Practice. Badges are worked out, and only this page shows how many people would hold each.',
  opening: 'Opening. Each person is being read from the start. Badges show once everyone is in.',
  on: 'On. Each person sees their own, and others see them once that person has looked.',
};

/** One founding member's line: who, what they did, and what it waits for. */
function Line({ f, given, closed }: { readonly f: Founder; readonly given: boolean; readonly closed: boolean }) {
  const w = useWrite();
  const [words, setWords] = useState(f.words);
  const [waits, setWaits] = useState(f.waits ?? '');
  const changed = words.trim() !== f.words || waits.trim() !== (f.waits ?? '');
  const save = (e: FormEvent): void => {
    e.preventDefault();
    void w.run('POST', FOUNDERS, { person: f.id, words: words.trim(), waits: waits.trim() });
  };
  const drop = (): void => {
    if (window.confirm(given ? `Take Founding Member back from ${f.name}?` : `Take ${f.name} off the list?`)) void w.run('DELETE', `${FOUNDERS}/${encodeURIComponent(f.id)}`, undefined);
  };
  return (
    <li>
      <PersonFace who={userWho(f.id, f.name)} size="lg" />
      <form onSubmit={save}>
        <b>
          <PersonName who={userWho(f.id, f.name)} />
        </b>
        <input className="field" aria-label={`What ${f.name} did`} maxLength={200} required readOnly={closed} value={words} onChange={(e) => setWords(e.target.value)} />
        {given ? (
          <span>Given by {f.givenBy}</span>
        ) : (
          <input className="field q" aria-label="What it waits for" placeholder="What it waits for, if anything" maxLength={120} value={waits} onChange={(e) => setWaits(e.target.value)} />
        )}
        <div className="bp-acts">
          {changed ? (
            <button type="submit" className="btn sm primary" disabled={w.busy || !words.trim()}>
              Save
            </button>
          ) : null}
          <button type="button" className="btn sm ghost" disabled={w.busy} onClick={drop}>
            {given ? 'Take it back' : 'Remove'}
          </button>
        </div>
        <WriteError text={w.error} />
      </form>
    </li>
  );
}

function AddFounder() {
  const w = useWrite();
  const [person, setPerson] = useState('');
  const [words, setWords] = useState('');
  const add = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (await w.run('POST', FOUNDERS, { person: person.trim(), words: words.trim() })) {
      setPerson('');
      setWords('');
    }
  };
  return (
    <form className="fm-add" onSubmit={(e) => void add(e)}>
      <input className="field" aria-label="Whose" placeholder="Their address" required value={person} onChange={(e) => setPerson(e.target.value)} />
      <input className="field" aria-label="What they did" placeholder="What they did, in a line" required maxLength={200} value={words} onChange={(e) => setWords(e.target.value)} />
      <button type="submit" className="btn" disabled={w.busy}>
        Add
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

const CREST = { id: 'founding-member', name: 'Founding Member', part: 'Across everything', look: 'crest', icon: 'flag', level: 1, metal: false, stars: 0 } as const;

function FoundersPart({ f }: { readonly f: Founders }) {
  const w = useWrite();
  const ready = f.saved.filter((x) => !x.waits);
  const later = f.saved.filter((x) => x.waits);
  const closed = f.closed !== undefined;
  const list = (rows: readonly Founder[], given: boolean) => (
    <ul className="fm-list">
      {rows.map((x) => (
        <Line key={x.id} f={x} given={given} closed={closed} />
      ))}
    </ul>
  );
  return (
    <div className="fm">
      <div className="fm-art">
        <BadgeArt art={CREST} size={132} />
        <b>Founding Member</b>
        <span>Given, not earned</span>
      </div>
      <div>
        {f.given.length ? (
          <>
            <h3>Given</h3>
            {list(f.given, true)}
          </>
        ) : null}
        {ready.length ? (
          <>
            <h3>Ready to give</h3>
            {list(ready, false)}
            <button type="button" className="btn primary" disabled={w.busy} onClick={() => void w.run('POST', `${FOUNDERS}/give`, { people: ready.map((x) => x.id) })}>
              Give to {ready.length} {ready.length === 1 ? 'person' : 'people'}
            </button>
          </>
        ) : null}
        {later.length ? (
          <>
            <h3>
              Saved for later <small>Only Platform admins can see these</small>
            </h3>
            {list(later, false)}
          </>
        ) : null}
        {closed ? (
          <p className="none-line">The list is closed for good.</p>
        ) : (
          <>
            <h3>Add someone</h3>
            <AddFounder />
            {f.given.length ? (
              <button
                type="button"
                className="btn sm ghost"
                disabled={w.busy}
                onClick={() => {
                  if (window.confirm('Close the list of founding members for good? Nobody can be added after, and the ones saved for later go.')) void w.run('POST', `${FOUNDERS}/close`, undefined);
                }}
              >
                Close this list for good
              </button>
            ) : null}
          </>
        )}
        <WriteError text={w.error} />
      </div>
    </div>
  );
}

function Holders({ list }: { readonly list: readonly AdminBadge[] }) {
  return (
    <ul className="ad-badges" data-badges="list=1">
      {list.map((b) => (
        <li key={b.art.id}>
          <BadgeButton art={b.art} size={34} />
          <div>
            <BadgeWords b={{ name: b.art.name, does: b.does }} />
          </div>
          <span title={b.holders.length > 1 ? 'Bronze, silver, gold' : 'People who hold it'}>{b.holders.join(' / ')}</span>
        </li>
      ))}
    </ul>
  );
}

export function AdminBadgesView({ view: m }: { readonly view: ViewOf<'admin-badges'> }) {
  const w = useWrite();
  const b = m.badges;
  const on = b.state === 'opening' ? 'on' : b.state;
  return (
    <div className="adm pa">
      <PageHeader tile={{ form: 'icon', icon: 'star' }} title="Badges" />
      <ViewTabs label="People and agents" tabs={[...PEOPLE_TABS.map((t) => ({ label: PEOPLE_TAB_WORDS[t], href: peopleHref({ tab: t }) })), { label: 'Badges', href: ADMIN_BADGES, current: true }]} />
      <AdmSec title="Badges" note={`${SAYS[b.state]}${b.waiting ? ` ${b.waiting} ${b.waiting === 1 ? 'person waits' : 'people wait'} to be read.` : ''}`}>
        <Segmented label="Badges are" options={(['off', 'practice', 'on'] as const).map((v) => ({ label: { off: 'Off', practice: 'Practice', on: 'On' }[v], value: v, pressed: v === on, disabled: !m.acts || w.busy }))} onPick={(state) => void w.run('PUT', URL, { state })} />
        <WriteError text={w.error} />
      </AdmSec>
      {m.founders ? (
        <AdmSec title="Founding Member">
          <FoundersPart f={m.founders} />
        </AdmSec>
      ) : null}
      <AdmSec title="Who holds what" note={`How many of the ${b.people} people who have signed in hold each one: bronze, silver, and gold of the first round. Never who.`}>
        {b.parts.map((p) => (
          <div key={p.part}>
            <h3 className="ad-part">{p.part}</h3>
            <Holders list={p.badges} />
          </div>
        ))}
        <h3 className="ad-part">Firsts</h3>
        <Holders list={b.firsts} />
      </AdmSec>
    </div>
  );
}
