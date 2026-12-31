/**
 * What already answers a request, beside the form as the person writes it
 * (VAN-3155): the space's help pages that fit, and the requests there that
 * ask for the same. Each opens in a tab of its own, so what they wrote
 * stays; an open request is joined in one press, in place of filing it
 * again. The hub's one read finds them, the one an agent makes.
 */
import { useEffect, useRef, useState } from 'react';
import { peopleWords } from '../../../hub/src/tracking/asker-shape.ts';
import type { Answers, AskedBefore } from '../../../hub/src/tracking/request-answers.ts';
import { Icon } from '../kit/icon.tsx';
import { send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { JoinButton } from './item-askers.tsx';

/** What the person has written so far. */
export interface Written {
  readonly title: string;
  readonly body: string;
}

/** A pause this long is the end of a word, in milliseconds. */
const PAUSE = 300;

const NONE: Answers = { pages: [], requests: [] };

/** What answers the words as they stand; an answer to words since changed is dropped. */
function useAnswers(space: string, w: Written): Answers {
  const [found, setFound] = useState<Answers>(NONE);
  const turn = useRef(0);
  const title = w.title.trim();
  const body = w.body.trim();
  useEffect(() => {
    const mine = ++turn.current;
    if (!title && !body) {
      setFound(NONE);
      return undefined;
    }
    const timer = setTimeout(() => {
      // A read that fails takes nothing from the form: what was found stays until the next word.
      void send<Answers>('POST', `/api/v1/requests/${encodeURIComponent(space)}/answers`, { title, body }).then((a) => turn.current === mine && setFound(a), () => undefined);
    }, PAUSE);
    return () => clearTimeout(timer);
  }, [space, title, body]);
  return found;
}

/** A request's state, how many asked, and whether the reader did. */
const stands = (r: AskedBefore): string => [r.state, `${peopleWords(r.asked)} asked`, ...(r.mine ? ['you asked for this'] : [])].join(' \u00b7 ');

export function Near({ space, written }: { readonly space: string; readonly written: Written }) {
  const { pages, requests } = useAnswers(space, written);
  const n = pages.length + requests.length;
  return (
    <aside className={n ? 'rq-near' : 'rq-near none'} aria-label="What may answer this already">
      <p className="sr-only" role="status">
        {n ? `${n} ${n === 1 ? 'thing' : 'things'} here may answer this already` : ''}
      </p>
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
