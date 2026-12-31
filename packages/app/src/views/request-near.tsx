/**
 * What already answers a request, beside the form as the person writes it
 * (VAN-3155): the space's help pages that fit, the jobs that do it already,
 * and the requests there that ask for the same. Each opens in a tab of its own, so what they wrote
 * stays; a job whose switch is the person's own is turned on here, and an
 * open request is joined, each in one press in place of filing it. The hub's one read finds them, the one an agent makes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { peopleWords } from '../../../hub/src/tracking/asker-shape.ts';
import type { JobAnswer } from '../../../hub/src/jobs/answers.ts';
import type { Answers, AskedBefore } from '../../../hub/src/tracking/request-answers.ts';
import { Switch, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { useWrite } from '../lib/write.ts';
import { JoinButton } from './item-askers.tsx';

/** What the person has written so far. */
export interface Written {
  readonly title: string;
  readonly body: string;
}

/** A pause this long is the end of a word, in milliseconds. */
const PAUSE = 300;

const NONE: Answers = { pages: [], requests: [], jobs: [] };

/** What answers the words as they stand; an answer to words since changed is dropped. */
function useAnswers(space: string, w: Written): { readonly found: Answers; readonly again: () => Promise<void> } {
  const [found, setFound] = useState<Answers>(NONE);
  const turn = useRef(0);
  const title = w.title.trim();
  const body = w.body.trim();
  // A read that fails takes nothing from the form: what was found stays until the next word.
  const read = useCallback((): Promise<void> => {
    const mine = ++turn.current;
    return send<Answers>('POST', `/api/v1/requests/${encodeURIComponent(space)}/answers`, { title, body }).then((a) => {
      if (turn.current === mine) setFound(a);
    }, () => undefined);
  }, [space, title, body]);
  useEffect(() => {
    if (!title && !body) {
      turn.current += 1;
      setFound(NONE);
      return undefined;
    }
    // An answer to words since changed is dropped.
    turn.current += 1;
    const timer = setTimeout(() => void read(), PAUSE);
    return () => clearTimeout(timer);
  }, [read, title, body]);
  return { found, again: read };
}

/** A request's state, how many asked, and whether the reader did. */
const stands = (r: AskedBefore): string => [r.state, `${peopleWords(r.asked)} asked`, ...(r.mine ? ['you asked for this'] : [])].join(' \u00b7 ');

/** A job that does it: what it does, where it stands for the person, and their own switch when they hold it. */
function Job({ j, again }: { readonly j: JobAnswer; readonly again: () => Promise<void> }) {
  const w = useWrite();
  return (
    <li>
      <Icon name="bot" size={15} />
      <div>
        {j.href ? (
          <a href={j.href} target="_blank" rel="noopener">
            {j.does}
          </a>
        ) : (
          <b>{j.does}</b>
        )}
        <span>{`The ${j.title} job \u00b7 ${j.says}`}</span>
        {j.install ? (
          <label className="rq-turn">
            <Switch on={false} label={`Turn on the ${j.title} job`} disabled={w.busy} onFlip={() => void w.run('POST', `/api/v1/installs/${encodeURIComponent(j.install!)}/switch`, { on: true }, again)} />
            <span>Turn it on</span>
          </label>
        ) : null}
        <WriteError text={w.error} />
      </div>
    </li>
  );
}

export function Near({ space, written }: { readonly space: string; readonly written: Written }) {
  const { found, again } = useAnswers(space, written);
  const { pages, requests, jobs } = found;
  const n = pages.length + requests.length + jobs.length;
  return (
    <aside className={n ? 'rq-near' : 'rq-near none'} aria-label="What may answer this already">
      <p className="sr-only" role="status">
        {n ? `${n} ${n === 1 ? 'thing' : 'things'} here may answer this already` : ''}
      </p>
      {jobs.length ? (
        <section>
          <h2>{jobs.length === 1 ? 'A job here does this' : 'Jobs here do this'}</h2>
          <ul>
            {jobs.map((j) => (
              <Job key={j.name} j={j} again={again} />
            ))}
          </ul>
        </section>
      ) : null}
      {pages.length ? (
        <section>
          <h2>This may answer it</h2>
          <ul>
            {pages.map((p) => (
              <li key={p.href}>
                <Icon name="book" size={15} />
                <div>
                  <a href={p.href} target="_blank" rel="noopener">
                    {p.title}
                  </a>
                  {p.line ? <span>{p.line}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {requests.length ? (
        <section>
          <h2>Asked before</h2>
          <ul>
            {requests.map((r) => (
              <li key={r.key}>
                <Icon name="send" size={15} />
                <div>
                  <a href={r.href} target="_blank" rel="noopener">
                    {r.title}
                  </a>
                  <span>{stands(r)}</span>
                  {r.join ? <JoinButton a={{ api: `/api/v1/items/${encodeURIComponent(r.key)}` }} then={() => navigate(`/w/${encodeURIComponent(space)}/work/${encodeURIComponent(r.key)}`)} /> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </aside>
  );
}
