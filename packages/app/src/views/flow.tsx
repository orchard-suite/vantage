/**
 * How a kind's work flows (VAN-3062): the head every view of the kind wears,
 * the five-second answer, what it builds on and how it differs from that
 * base (VAN-3179 point 3), the path drawn by the hub, each stage as the
 * rule the hub keeps, and the editor for the space's leads; another author
 * reads who they are. A new kind of work starts from a template or on
 * another kind, on its own page; nothing copies one.
 */
import { PageHeader, QuietTitle } from '../kit/marks.tsx';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { WriteError } from '../kit/controls.tsx';
import { useWrite } from '../lib/write.ts';
import { navigate } from '../lib/router.ts';
import { FlowEditor } from './flow-editor.tsx';
import { FlowRules } from './flow-rules.tsx';
import { FlowVersions } from './flow-versions.tsx';
import { ProofSettingSection } from './flow-proof.tsx';
import { SproutSteps } from './flow-sprout.tsx';
import { TypeActions } from './flow-types.tsx';
import { useBarName, usePhone } from '../frame/page-bar.ts';
import { WorkHeader } from './work-head.tsx';

type Flow = ViewOf<'flow'>;

function Origin({ o }: { readonly o: Flow['origin'] }) {
  if ('own' in o) {
    const name = o.href ? (
      <a className="link" href={o.href}>
        {o.name}
      </a>
    ) : (
      <b>{o.name}</b>
    );
    return o.own ? (
      <span>Builds on {name}, and changes some of its steps: a fix to the rest reaches this kind too.</span>
    ) : (
      <span>Builds on {name}, and uses its steps: a fix to them reaches this kind too. A change saved here is this kind's own, and the rest still follows.</span>
    );
  }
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
  const phone = usePhone();
  useBarName(phone ? m.head.title : undefined);
  const redraw = useCallback((svg: string) => setPicture(svg), []);
  // A saved path reads the page again: its picture is the hub's new one.
  useEffect(() => setPicture(m.picture), [m.picture]);
  return (
    <div className="fl-page">
      {phone ? <QuietTitle title={m.head.title} /> : <WorkHeader h={m.head} />}
      <p className="fl-summary">
        {m.summary.text}
        {m.summary.nobody ? (
          <>
            {' '}
            <span className="pill bad">An approval has nobody to approve it</span>
          </>
        ) : null}
      </p>
      <section aria-label="The path">
        <div className="fl-scroll" id="fl-picture" dangerouslySetInnerHTML={{ __html: picture }} />
      </section>
      <div className="ws-meta">
        <Origin o={m.origin} />
        <span>{m.self}</span>
      </div>
      {'own' in m.origin ? (
        <section aria-labelledby="fl-base">
          <h2 id="fl-base">Against its base</h2>
          {m.origin.lines.length ? (
            <ul className="fl-rules">
              {m.origin.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          ) : (
            <p className="none">The same as {m.origin.name}.</p>
          )}
        </section>
      ) : null}
      <section aria-labelledby="fl-rules">
        <h2 id="fl-rules">Stage by stage</h2>
        <ol className="fl-rules">
          {m.rules.map((r, i) => (
            <li key={i} dangerouslySetInnerHTML={{ __html: r.html }} />
          ))}
        </ol>
        <p className="none">Items move only along these arrows.{m.proof.act === 'moves' ? ' Some move on their own when work ships.' : ' People make every move.'}</p>
      </section>
      {m.types ? <TypeActions m={m.types} /> : null}
      <ProofSettingSection key={m.proof.act} m={m.proof} />
      {m.kindRules ? <FlowRules m={m.kindRules} /> : null}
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

/** The pick that builds a new kind on another kind, in place of a template. */
const ON_KIND = 'on-kind';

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
    const from = template === ON_KIND ? { base: text('base') } : { template, approvers };
    void w.run<{ document: string }>('POST', `/api/v1/workspaces/${encodeURIComponent(m.workspace)}/kinds`, { name: text('name'), ...from }, (j) => navigate(`/w/${encodeURIComponent(m.workspace)}/flow/${encodeURIComponent(j.document)}`));
  };
  return (
    <div className="fl-page">
      <PageHeader
        tile={{ form: 'icon', icon: 'flow' }}
        title="A new kind of work"
      />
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
          {m.bases.length ? (
            <label className="fl-pick">
              <input type="radio" name="template" value={ON_KIND} checked={template === ON_KIND} onChange={() => setTemplate(ON_KIND)} />
              <span>
                <b>On another kind</b>
                <span>Builds on a kind you can read and follows its steps. Its page shows how yours differs.</span>
              </span>
            </label>
          ) : null}
        </div>
        {template === ON_KIND ? (
          <label className="fl-field">
            <span className="caps">Builds on</span>
            <select className="field" name="base" required>
              {m.bases.map((g) => (
                <optgroup key={g.space} label={g.space}>
                  {g.kinds.map((k) => (
                    <option key={k.address} value={k.address}>
                      {k.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        ) : null}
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
