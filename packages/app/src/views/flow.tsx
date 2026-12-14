/**
 * How a kind's work flows (VAN-3062): the head every view of the kind wears,
 * the five-second answer, where its steps come from, the path drawn by the
 * hub, each stage as the rule the hub keeps, and the editor for the space's
 * leads; another author reads who they are (VAN-3179). A new kind of work starts from a template on its own page.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { WriteError } from '../kit/controls.tsx';
import { useWrite } from '../lib/write.ts';
import { navigate } from '../lib/router.ts';
import { FlowEditor } from './flow-editor.tsx';
import { FlowVersions } from './flow-versions.tsx';
import { SproutSteps } from './flow-sprout.tsx';
import { WorkHeader } from './work-head.tsx';

type Flow = ViewOf<'flow'>;

function Origin({ o }: { readonly o: Flow['origin'] }) {
  if ('follows' in o)
    return (
      <span>
        Uses the built-in <b>{o.follows}</b> steps. If you change them, this kind gets its own copy.
      </span>
    );
  if ('shipped' in o) return <span>Uses the built-in {o.shipped} steps.</span>;
  return (
    <span>
      Drawn from{' '}
      {o.document ? (
        <a className="link" href={o.document}>
          its own document
        </a>
      ) : (
        'its own document'
      )}
      .
    </span>
  );
}

export function FlowView({ view: m }: { readonly view: Flow }) {
  const [picture, setPicture] = useState(m.picture);
  const redraw = useCallback((svg: string) => setPicture(svg), []);
  // A saved path reads the page again: its picture is the hub's new one.
  useEffect(() => setPicture(m.picture), [m.picture]);
  return (
    <div className="fl-page">
      <WorkHeader h={m.head} />
      <p className="fl-summary">
        {m.summary.text}
        {m.summary.nobody ? (
          <>
            {' '}
            <span className="pill bad">An approval has nobody to approve it</span>
          </>
        ) : null}
      </p>
      <div className="ws-meta">
        <Origin o={m.origin} />
        <span>{m.self}</span>
      </div>
      <section aria-label="The path">
        <div className="fl-scroll" id="fl-picture" dangerouslySetInnerHTML={{ __html: picture }} />
      </section>
      <section aria-labelledby="fl-rules">
        <h2 id="fl-rules">Stage by stage</h2>
        <ol className="fl-rules">
          {m.rules.map((r, i) => (
            <li key={i} dangerouslySetInnerHTML={{ __html: r.html }} />
          ))}
        </ol>
        <p className="none">Items move only along these arrows. Some move on their own when work ships.</p>
      </section>
      {m.sprout ? <SproutSteps m={m.sprout} /> : null}
      {m.editor ? <FlowEditor key={m.editor.version ?? ''} m={m.editor} onPicture={redraw} /> : null}
      {m.versions ? <FlowVersions key={m.versions.head} m={m.versions} /> : null}
      {m.leads ? <p className="none">{m.leads}</p> : null}
    </div>
  );
}

const TEMPLATES = [
  { id: 'expedited', title: 'Expedited', text: 'Building, in delivery, shipped. Ships when a production deployment carries its commits, or for a library, its release tag.' },
  { id: 'gated', title: 'Gated', text: 'Building, in delivery, in test, validated by an approver, shipped on a release branch or a production deployment.' },
] as const;

export function NewKindView({ view: m }: { readonly view: ViewOf<'new-kind'> }) {
  const w = useWrite();
  const [template, setTemplate] = useState<string>('expedited');
  const make = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string): string => String(f.get(k) ?? '');
    const approvers = text('approvers')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    void w.run<{ document: string }>('POST', `/api/v1/workspaces/${encodeURIComponent(m.workspace)}/kinds`, { name: text('name'), template, approvers }, (j) => navigate(`/w/${encodeURIComponent(m.workspace)}/flow/${encodeURIComponent(j.document)}`));
  };
  return (
    <div className="fl-page">
      <header className="dec-head">
        <h1>A new kind of work</h1>
        <p className="fl-summary">Pick how its work reaches people. You can change any stage after it is made.</p>
      </header>
      <form className="fl-new" onSubmit={make}>
        <div className="fl-picks" role="radiogroup" aria-label="Template">
          {TEMPLATES.map((t) => (
            <label key={t.id} className="fl-pick">
              <input type="radio" name="template" value={t.id} checked={template === t.id} onChange={() => setTemplate(t.id)} />
              <span>
                <b>{t.title}</b>
                <span>{t.text}</span>
              </span>
            </label>
          ))}
        </div>
        <label className="fl-field">
          <span className="caps">Name</span>
          <input className="field" name="name" maxLength={80} required placeholder="Shop roadmap" />
        </label>
        {template === 'gated' ? (
          <label className="fl-field">
            <span className="caps">Who approves in test</span>
            <input className="field" name="approvers" placeholder="ada@example.com, team:qa" />
          </label>
        ) : null}
        <WriteError text={w.error} />
        <button className="btn primary" disabled={w.busy}>
          Make the kind
        </button>
      </form>
    </div>
  );
}
