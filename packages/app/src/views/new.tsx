/**
 * The new diagram page: a start (blank or an example), a name, the space it
 * saves to, and the YAML in the code editor with the picture redrawn beside
 * it; or, when the hub has a model API, Describe it. The app draws the page
 * and the editor bundle's client wires the editor, the preview, Describe,
 * and Create onto it; leaving the page takes the client down, and a created
 * diagram opens in place.
 */
import { PageHeader } from '../kit/marks.tsx';
import { useEffect, useRef } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { EditorKit } from '../../../viewer/src/editor/kit.ts';
import { Icon } from '../kit/icon.tsx';
import { csrfToken } from '../lib/api.ts';
import { loadBundle } from '../lib/bundles.ts';
import { useFrame } from '../lib/frame.ts';
import { navigate } from '../lib/router.ts';

type New = ViewOf<'new'>;

function DescribePanel({ limits }: { readonly limits: New['limits'] }) {
  return (
    <section className="new-describe" id="new-describe" aria-label="Describe it" hidden>
      <div className="f-row">
        <label className="f-label" htmlFor="new-desc">
          Describe the system
        </label>
        <textarea className="field new-desc" id="new-desc" maxLength={limits.description} placeholder="Shoppers use a web app that calls a checkout API. The API writes to Postgres and puts events on a queue that a worker reads to send email." />
        <span className="f-hint">Say what exists, what talks to what, and the questions the diagram should answer.</span>
      </div>
      <details className="new-paste">
        <summary>Paste notes</summary>
        <div className="f-row">
          <label className="f-label" htmlFor="new-paste">
            Notes
          </label>
          <textarea className="field" id="new-paste" maxLength={limits.notes} placeholder="An inventory, a README, meeting notes: facts the model may use." />
        </div>
      </details>
      <div className="new-gen-row">
        <select className="field" id="new-model" aria-label="Model" />
        <button className="btn primary" type="button" id="new-gen" disabled>
          Generate
        </button>
        <p className="f-hint" id="new-gen-allow" />
      </div>
      <p className="f-hint" id="new-gen-state" aria-live="polite" />
    </section>
  );
}

export function NewView({ view: m }: { readonly view: New }) {
  const at = useRef<HTMLFormElement>(null);
  const version = useFrame().version;
  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    const form = at.current;
    const root = form?.parentElement;
    loadBundle<EditorKit>('editor', 'VantageEditor', version)
      .then((kit) => {
        if (gone || !root) return;
        const csrf = csrfToken();
        stop = kit.mountNew(root, { ...(csrf ? { csrf } : {}), ...(m.describe ? { describe: m.describe } : {}), opened: (href) => navigate(href) });
      })
      .catch((e: unknown) => {
        const state = root?.querySelector('#new-state');
        if (!gone && state) state.textContent = e instanceof Error ? e.message : 'The editor did not load.';
      });
    return () => {
      gone = true;
      stop?.();
    };
    // The page's view is fixed for its address; a new start is a new page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  return (
    <div className="new-page">
      <form className="new" id="new" aria-labelledby="new-title" ref={at}>
        <PageHeader
          tile={{ form: 'icon', icon: 'diagram' }}
          title="New diagram"
          titleId="new-title"
          help="Write what exists in YAML: boxes, what they talk to, and the views that answer a question. Vantage lays it out as you type."
        />
        <div className="new-from" role="group" aria-label="Start from">
          {m.starts.map((s) => (
            <a key={s.id} className="chip" href={s.href} {...(s.on ? { 'aria-pressed': true, 'aria-current': 'page' as const } : {})}>
              {s.id === 'blank' ? <Icon name="plus" size={14} /> : null}
              {s.title}
            </a>
          ))}
        </div>
        {m.describe ? (
          <>
            <div className="seg" id="new-mode" role="group" aria-label="How to start" hidden>
              <button type="button" data-mode="yaml" aria-pressed="true">
                <Icon name="code" size={14} />
                Write YAML
              </button>
              <button type="button" data-mode="describe" aria-pressed="false">
                <Icon name="chat" size={14} />
                Describe it
              </button>
            </div>
            <DescribePanel limits={m.limits} />
          </>
        ) : null}
        <div id="new-draft" aria-live="polite" />
        <div className="new-grid">
          <section className="new-edit" aria-label="The file">
            <div className="new-meta">
              <div className="f-row">
                <label className="f-label" htmlFor="new-name">
                  Name
                </label>
                <input className="field" id="new-name" placeholder={m.starter.title} autoComplete="off" />
                <span className="f-hint">Leave it empty to use the title in the file.</span>
              </div>
              <div className="f-row">
                <label className="f-label" htmlFor="new-ws">
                  Save to
                </label>
                <select className="field" id="new-ws" defaultValue={m.workspace}>
                  {m.spaces.map((s) => (
                    <option key={s.slug} value={s.slug}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="f-row new-yaml-row">
              <label className="f-label" htmlFor="new-yaml">
                YAML
              </label>
              <textarea className="field new-yaml" id="new-yaml" spellCheck={false} autoCapitalize="off" autoComplete="off" wrap="off" defaultValue={m.starter.yaml} />
              <div className="new-code" id="new-code" hidden />
            </div>
          </section>
          <section className="new-prev" aria-label="Preview">
            <div className="bar2">
              <b>Preview</b>
              <select className="field" id="new-view" aria-label="View" hidden />
              <span className="score" id="new-score" />
              <span className="state" id="new-state" aria-live="polite">
                Loading the editor
              </span>
            </div>
            <div className="new-canvas plus" id="new-canvas">
              <img id="new-img" alt="Preview of the diagram" hidden />
              <p className="none-here" id="new-empty" hidden>
                <b>Nothing to draw yet.</b> Add a box under <code>nodes</code> and a view under <code>views</code>.
              </p>
            </div>
            <div className="new-notes" id="new-notes" aria-live="polite" />
          </section>
        </div>
        <div id="new-error" />
        <footer className="new-foot">
          <span className="f-hint">Agents can keep editing it too: the file lives in the space like any other diagram.</span>
          <a className="btn" href="/">
            Cancel
          </a>
          <button className="btn primary" id="new-go">
            Create diagram
          </button>
        </footer>
      </form>
    </div>
  );
}
