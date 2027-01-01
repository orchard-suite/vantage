/**
 * Where a request goes, as the person writes it (VAN-3155 point 6): the
 * hub's one read says which space it belongs in and why, and the person may
 * pick another they may file in. The pick follows their words until they
 * choose a space or a type themselves. When nothing fits, it says whom to
 * ask.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AskPlace } from '../../../hub/src/tracking/request-door.ts';
import type { AskInstead, Route, Routed } from '../../../hub/src/tracking/request-route.ts';
import type { RequestForm } from '../../../hub/src/web/request-model.ts';
import { WriteError } from '../kit/controls.tsx';
import { get, send } from '../lib/api.ts';
import { nameOf } from '../lib/people.ts';
import type { Written } from './request-near.tsx';

/** A pause this long is the end of a word, in milliseconds. */
const PAUSE = 300;

/** Where the words as they stand belong; an answer to words since changed is dropped, and a read that fails leaves the last one. */
function useRoute(w: Written): Route {
  const [route, setRoute] = useState<Route>({});
  const turn = useRef(0);
  const title = w.title.trim();
  const body = w.body.trim();
  useEffect(() => {
    const mine = ++turn.current;
    if (!title && !body) {
      setRoute({});
      return undefined;
    }
    const timer = setTimeout(() => void send<Route>('POST', '/api/v1/requests/route', { title, body }).then((a) => turn.current === mine && setRoute(a), () => undefined), PAUSE);
    return () => clearTimeout(timer);
  }, [title, body]);
  return route;
}

export interface Where {
  readonly route: Route;
  /** What the space it goes to asks; none until a space is known. */
  readonly form?: RequestForm | undefined;
  /** The space it goes to, by its slug; empty for none yet. */
  readonly to: string;
  /** Another space than the hub's pick, by the person's own choice. */
  readonly pick: (space: string) => void;
  /** The person settled on the space the form shows, so new words no longer move it. */
  readonly hold: () => void;
  readonly error: string | null;
}

/** The space a request goes to: the one its page was opened for, the one the person picked, or the one the hub reads from the words. */
export function useWhere(opened: RequestForm | undefined, w: Written): Where {
  const route = useRoute(w);
  const [chosen, setChosen] = useState(opened?.workspace);
  const [forms, setForms] = useState<Readonly<Record<string, RequestForm>>>(opened ? { [opened.workspace]: opened } : {});
  const [error, setError] = useState<string | null>(null);
  const to = chosen ?? route.pick?.space ?? '';
  const form = forms[to];
  useEffect(() => {
    if (!to || form) return undefined;
    let gone = false;
    setError(null);
    void get<RequestForm>(`/api/v1/requests/${encodeURIComponent(to)}`).then((f) => gone || setForms((was) => ({ ...was, [to]: f })), () => gone || setError('Could not read what this space asks. Pick it again.'));
    return () => {
      gone = true;
    };
  }, [to, form]);
  return { route, form, to, pick: (space) => setChosen(space || undefined), hold: () => to && setChosen(to), error };
}

/** Whom to ask, by name: a person, or a team of the hub. */
const whom = (who: string | undefined): string => (who === undefined ? 'someone who runs this hub' : who.startsWith('team:') ? `the team ${nameOf(who).replace(/^team:/, '')}` : nameOf(who));

/** What the hub says when no space fits, and what the person may do. */
export const askWords = (a: AskInstead): string => `${a.why} Ask ${whom(a.who)} where it belongs, or pick a space yourself.`;

/** What the asker meets there: the lane they enter. */
const laneWords = (r: Routed): string => (r.lane?.weigh ? ' They weigh a request like yours before they say yes.' : '');

const option = (x: AskPlace): ReactNode => (
  <option key={x.slug} value={x.slug}>
    {x.name}
  </option>
);

/** The space it goes to, with the hub's reason, and a list to pick another from. */
export function WhereTo({ at, places }: { readonly at: Where; readonly places: readonly AskPlace[] }) {
  const { route, to } = at;
  const { pick, ask } = route;
  const own = pick && pick.space === to;
  const teams = places.filter((x) => !x.person);
  const folk = places.filter((x) => x.person);
  return (
    <div className="rq-where">
      <label htmlFor="rq-where">Send it to</label>
      <select className="field" id="rq-where" required value={to} aria-describedby="rq-where-why" onChange={(e) => at.pick(e.target.value)}>
        <option value="">{to ? 'Let the hub pick' : 'The hub picks as you write'}</option>
        {pick && !places.some((x) => x.slug === pick.space) ? <option value={pick.space}>{pick.name}</option> : null}
        {folk.length ? <optgroup label="Teams">{teams.map(option)}</optgroup> : teams.map(option)}
        {folk.length ? <optgroup label="People">{folk.map(option)}</optgroup> : null}
      </select>
      <span className="f-hint" id="rq-where-why" role="status">
        {own ? `${pick.why}${laneWords(pick)}` : to ? `You picked ${at.form?.person ?? 'this space'}.` : ask ? askWords(ask) : 'Say what you need, and the hub finds who looks after it.'}
      </span>
      {pick && !own ? <Belongs pick={pick} at={at} /> : null}
      <WriteError text={at.error} />
    </div>
  );
}

/** The words belong in another space than the one it goes to: said in a line, and taken there in one press. */
export function Belongs({ pick, at }: { readonly pick: Routed; readonly at: Where }) {
  return (
    <p className="rq-else" role="status">
      {pick.why}{' '}
      <button type="button" className="btn sm" onClick={() => at.pick(pick.space)}>
        Send it to {pick.name}
      </button>
    </p>
  );
}
