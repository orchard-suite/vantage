/**
 * Kept conversations (VAN-5029 point 3): a compliance reader searches the
 * organization's kept Sprout conversations and reads one, each look with
 * its reason, which the hub logs before it answers. An admin who reads no
 * records sees only the log of who looked.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { RecordHit, RecordRead } from '../../../hub/src/sprout/record-reader.ts';
import { get, Refused } from '../lib/api.ts';
import { PageHeader } from '../kit/marks.tsx';
import { AdmSec, GovTable } from '../kit/admin.tsx';

type Model = ViewOf<'sprout-records'>;

const when = (at: string): string => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function Reader({ whyMax }: { readonly whyMax: number }) {
  const [why, setWhy] = useState('');
  const [q, setQ] = useState('');
  const [person, setPerson] = useState('');
  const [hits, setHits] = useState<readonly RecordHit[] | null>(null);
  const [open, setOpen] = useState<RecordRead | null>(null);
  const [error, setError] = useState('');
  const ask = async <T,>(url: string, then: (t: T) => void): Promise<void> => {
    setError('');
    try {
      then(await get<T>(url));
    } catch (e) {
      setError(e instanceof Refused ? e.message : 'That did not work.');
    }
  };
  const reason = `why=${encodeURIComponent(why)}`;
  const search = (): void => void ask<{ matches: RecordHit[] }>(`/api/sprout/records?${reason}&q=${encodeURIComponent(q)}&person=${encodeURIComponent(person)}`, (r) => (setHits(r.matches), setOpen(null)));
  const read = (id: string): void => void ask<RecordRead>(`/api/sprout/records/${encodeURIComponent(id)}?${reason}`, setOpen);
  return (
    <>
      <AdmSec title="Search" note="Every search and every read is logged with you, the time, and your reason.">
        <div className="rec-form">
          <input className="field" aria-label="Why you look" placeholder="Why you look, such as the matter it is for" maxLength={whyMax} value={why} onChange={(e) => setWhy(e.target.value)} />
          <input className="field" aria-label="Words" placeholder="Words in it" value={q} onChange={(e) => setQ(e.target.value)} />
          <input className="field" aria-label="Person" placeholder="A person's email" value={person} onChange={(e) => setPerson(e.target.value)} />
          <button className="btn primary sm" type="button" disabled={!why.trim()} onClick={search}>
            Search
          </button>
        </div>
        {error ? <p className="none-line">{error}</p> : null}
        {hits ? (
          <GovTable
            head={['Conversation', 'Person', 'Begun', 'Last touched', '']}
            none="No kept conversation matches."
            rows={hits.map((h) => [
              <button key="t" className="btn sm ghost" type="button" disabled={!why.trim()} onClick={() => read(h.id)}>
                {h.title}
              </button>,
              h.person,
              when(h.begun),
              when(h.touched),
              h.deleted ? 'Deleted by its person, kept as a record' : '',
            ])}
          />
        ) : null}
      </AdmSec>
      {open ? (
        <AdmSec title={open.title} note={`${open.person}, begun ${when(open.begun)}${open.deleted ? '. Its person deleted it; it is kept as a record.' : ''}`}>
          <ol className="rec-lines">
            {open.lines.map((l, i) => (
              <li key={i} className={`rec-${l.who}`}>
                <small>
                  {l.who === 'person' ? open.person : l.who === 'sprout' ? 'Sprout' : l.who === 'tool' ? 'Tool' : 'Act'} · {when(l.at)}
                </small>
                <p>{l.text}</p>
              </li>
            ))}
          </ol>
        </AdmSec>
      ) : null}
    </>
  );
}

export function SproutRecords({ view }: { readonly view: Model }) {
  return (
    <div className="adm">
      <PageHeader tile={{ form: 'icon', icon: 'bot' }} title="Kept conversations" sub={[view.mode === 'records' ? 'This organization keeps Sprout conversations as records.' : 'Conversations are private. Only those kept while records were on can be read here.']} />
      {view.reader ? <Reader whyMax={view.whyMax} /> : <p className="sec-note">You are not a compliance reader, so you see only who looked and why.</p>}
      <AdmSec title="Who looked" count={view.looks.length} note="Each search and read, newest first.">
        <GovTable head={['When', 'Who', 'What', 'Why']} none="Nobody has looked." rows={view.looks.map((l) => [when(l.at), l.reader, l.conversation ?? `search: ${l.query ?? ''}`, l.why])} />
      </AdmSec>
    </div>
  );
}
