/**
 * The start page (VAN-5017): nothing on the Desk and no document yet. It
 * says how to get the first thing in: write it, import it, or let an agent
 * do it; then the examples, each a real file to copy and change.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { plural } from '../../../hub/src/web/library-model.ts';
import { Icon } from '../kit/icon.tsx';
import { CopyButton } from '../kit/controls.tsx';
import { useFrame } from '../lib/frame.ts';

export function StartView({ view: m }: { readonly view: ViewOf<'start'> }) {
  const { agents } = useFrame();
  const own = m.own ? encodeURIComponent(m.own) : undefined;
  return (
    <>
      <section className="first plus" aria-labelledby="first">
        <div className="copy">
          <h1 id="first">Nothing here yet.</h1>
          <p>Start with what you know: a decision, a standard, or a picture of your system. Write it, import it, or let an agent do it.</p>
          <span className="f-hint">Or let an agent write it:</span>
          <ol>
            {agents.ways.length ? (
              <li>Pick your assistant under Connect an agent, at the foot of the sidebar, and set it up once.</li>
            ) : (
              <>
                <li>Copy this hub&apos;s MCP address from the sidebar.</li>
                <li>Add it to your agent.</li>
              </>
            )}
            <li>Ask it to record a decision or draw your system. It shows up here.</li>
          </ol>
          <div className="acts">
            {own ? (
              <>
                <a className="btn primary lg" href={`/new?in=${own}`}>
                  <Icon name="plus" />
                  Start a diagram
                </a>
                <a className="btn lg" href={`/import/${own}`}>
                  <Icon name="import" />
                  Import a drawing
                </a>
              </>
            ) : null}
            {agents.ways.length ? null : (
              <CopyButton text={agents.mcpUrl} label="Copy the MCP address" className={`btn${own ? '' : ' primary'} lg`}>
                <Icon name="copy" />
                Copy the MCP address
              </CopyButton>
            )}
            <a className="btn lg" href="/api">
              Use the API
            </a>
          </div>
        </div>
        <div className="art" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      </section>
      {own && m.examples.length ? (
        <section className="examples" id="examples" aria-labelledby="ex">
          <div className="lib-head">
            <h2 id="ex">Start from an example</h2>
            <span>Each one is a real file you can copy and change</span>
          </div>
          <ul className="ex-grid">
            {m.examples.map((s) => (
              <li key={s.id}>
                <a className="tile ex-card" href={`/new?in=${own}&from=${encodeURIComponent(s.id)}`}>
                  <div className="art">
                    <img src={`/starters/${encodeURIComponent(s.id)}.svg`} alt="" loading="lazy" decoding="async" />
                  </div>
                  <div className="words">
                    <b>{s.title}</b>
                    <span>{s.blurb}</span>
                    <span className="views">{plural(s.views, 'view')}</span>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
