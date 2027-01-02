/**
 * A space's Service desk settings (VAN-5108): who works its requests, who
 * runs the desk, who reads its numbers, and the phone queues whose missed
 * calls are the desk's. Its owner and Platform admins change them; everyone
 * else who opens the page reads them.
 */
import { useQuery } from '@tanstack/react-query';
import { toWho } from '../../../hub/src/auth/address.ts';
import { numbersHref } from '../../../hub/src/service-desk/numbers/shape.ts';
import type { Standing } from '../../../hub/src/service-desk/roster.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { MenuButton } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { cols } from '../kit/admin.tsx';
import { PersonFace, PersonName } from '../kit/marks.tsx';
import { CallButton, CallForm, Note, Row, Sec, useCall } from '../kit/settings.tsx';
import { get } from '../lib/api.ts';

type Desk = NonNullable<ViewOf<'space-settings'>['desk']>;

const WORD: Readonly<Record<Standing, string>> = { agent: 'Works the desk', manager: 'Runs the desk', reader: 'Reads its numbers' };
const LIST = { agent: 'agents', manager: 'managers', reader: 'readers' } as const satisfies Readonly<Record<Standing, string>>;
const STANDINGS = Object.keys(WORD) as Standing[];

const COLS = cols('minmax(0,1.6fr) minmax(0,1fr) auto');

function Phones({ url, keys, owner }: { readonly url: string; readonly keys: readonly string[]; readonly owner: boolean }) {
  const { call } = useCall();
  const all = useQuery({ queryKey: ['desk-phones'], queryFn: ({ signal }) => get<{ phones: readonly { readonly id: string; readonly name: string }[] }>('/api/v1/service-desk/phones', signal), staleTime: 60_000, retry: false });
  const phones = all.data?.phones ?? [];
  const name = (id: string): string => phones.find((x) => x.id === id)?.name ?? id;
  const more = phones.filter((x) => !keys.includes(x.id));
  return (
    <>
      <Row label="Phone queues" small="A missed call to one of these waits on the Desk until someone calls back.">
        {owner && more.length ? <MenuButton label="Add a phone queue" ariaLabel="Add a phone queue" items={more.map((x) => ({ label: x.name, value: x.id }))} onPick={(id) => void call('PUT', url, { phones: [...keys, id] })} /> : all.isError ? <span>The phone queues could not be read.</span> : keys.length ? null : <span>None</span>}
      </Row>
      {keys.map((id) => (
        <Row key={id} label={name(id)}>
          {owner ? <CallButton label="Remove" method="PUT" url={url} body={{ phones: keys.filter((k) => k !== id) }} /> : null}
        </Row>
      ))}
    </>
  );
}

export function DeskSec({ slug, d }: { readonly slug: string; readonly d: Desk }) {
  const url = `/api/v1/workspaces/${encodeURIComponent(slug)}/desk`;
  const { call } = useCall();
  return (
    <Sec id="sp-desk" title="Service desk" lead="The people here open a page called Desk. It lists this space's open requests and missed calls.">
      {d.owner ? (
        <CallForm className="st-make" method="PUT" url={url} button="Add" body={(f) => ({ [LIST[f.get('standing') as Standing]]: [String(f.get('who')).trim()] })}>
          <label className="sr-only" htmlFor="sd-who">
            Email or team
          </label>
          <input className="field" id="sd-who" name="who" placeholder="Email, or team:name" autoComplete="off" required />
          <label className="sr-only" htmlFor="sd-standing">
            What they do
          </label>
          <select className="field" id="sd-standing" name="standing" defaultValue="agent">
            {STANDINGS.map((s) => (
              <option key={s} value={s}>
                {WORD[s]}
              </option>
            ))}
          </select>
        </CallForm>
      ) : null}
      {d.people.length ? (
        <div className="st-tbl" style={COLS}>
          <div className="st-tr h">
            <span>Who</span>
            <span>On the desk</span>
            <span />
          </div>
          {d.people.map((x) => (
            <div key={`${x.kind}:${x.id}`} className="st-tr">
              <div className="st-td">
                {x.kind === 'user' ? (
                  <PersonFace who={toWho(x.ref)} size="lg" />
                ) : (
                  <span className="st-ic" aria-hidden="true">
                    <Icon name="users" size={14} />
                  </span>
                )}
                <span className="st-who">
                  <b>{x.kind === 'user' ? <PersonName who={x.ref}>{x.name}</PersonName> : x.name}</b>
                  <small>{x.ref}</small>
                </span>
              </div>
              <div className="st-td" data-l="On the desk">
                {d.owner ? <MenuButton label={WORD[x.standing]} ariaLabel={`What ${x.name} does`} items={STANDINGS.map((s) => ({ label: WORD[s], value: s, checked: s === x.standing }))} onPick={(s) => void call('PUT', url, { [LIST[s as Standing]]: [x.ref] })} /> : WORD[x.standing]}
              </div>
              <div className="st-td end">{d.owner ? <CallButton label="Remove" method="PUT" url={url} body={{ remove: [x.ref] }} /> : null}</div>
            </div>
          ))}
        </div>
      ) : (
        <Note>Nobody is on this desk yet.</Note>
      )}
      <Note>Someone who works or runs the desk can open and answer its requests, and nothing else in this space. Someone who reads its numbers cannot open a request.</Note>
      {d.people.some((x) => x.standing !== 'reader') ? (
        <Row label="Numbers" small="How the desk did in the last 30 days.">
          <a className="btn sm" href={numbersHref(slug)}>
            Open the numbers
          </a>
        </Row>
      ) : null}
      {d.phones ? <Phones url={url} keys={d.phones} owner={d.owner} /> : null}
    </Sec>
  );
}
