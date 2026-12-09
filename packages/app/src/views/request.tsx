/**
 * A space's front door (VAN-3029, VAN-3103): a request with a title and what
 * the asker needs, filed as a put of the kind through the same verb every
 * door calls, then opened.
 */
import type { FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Icon } from '../kit/icon.tsx';
import { navigate } from '../lib/router.ts';
import { useWrite } from '../lib/write.ts';

export function RequestView({ view: m }: { readonly view: ViewOf<'request'> }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const title = String(f.get('title') ?? '');
    const body = String(f.get('body') ?? '');
    void w.run<{ key?: string }>('PUT', '/api/v1/items', { kind: m.asks.address, title, body }, (a) => {
      if (a.key) navigate(`/w/${encodeURIComponent(m.workspace)}/work/${encodeURIComponent(a.key)}`);
      else w.fail('Could not send. Try again.');
    });
  };
  return (
    <>
      <section className="hello">
        <h1>Ask {m.asks.name}</h1>
        <p>
          Say what you need and why. {m.scope ? `It goes to ${m.scope}. They` : 'Someone'} will pick an owner and a size, and you hear when it moves.
        </p>
      </section>
      <form className="work-note" onSubmit={submit}>
        <label htmlFor="rq-title">What you need</label>
        <input className="field" id="rq-title" name="title" maxLength={200} required placeholder="A short sentence" />
        <label htmlFor="rq-body">Why, and anything else they should know</label>
        <textarea className="field" id="rq-body" name="body" rows={6} maxLength={20000} />
        <button className="btn primary sm" disabled={w.busy}>
          <Icon name="plus" size={15} />
          File the request
        </button>
        {w.error ? (
          <p className="work-error" role="alert">
            {w.error}
          </p>
        ) : null}
      </form>
    </>
  );
}
