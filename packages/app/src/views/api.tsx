/**
 * The API reference: every route of the REST API, grouped, filtered as the
 * reader types. It only describes; nothing on it sends a request. A link to
 * a route's anchor opens that route.
 */
import { PageHeader } from '../kit/marks.tsx';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ApiOp } from '../../../hub/src/web/api-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { CopyButton } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { useHash } from '../lib/router.ts';

type Api = ViewOf<'api'>;

/** The ops whose words hold every word of the filter. */
export function matching(ops: readonly ApiOp[], filter: string): readonly ApiOp[] {
  const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return ops.filter((o) => words.every((w) => o.words.includes(w)));
}

/** A path with its parameters picked out: /workspaces/:workspace reads /workspaces/{workspace}. */
function Path({ path }: { readonly path: string }) {
  return (
    <code className="api-path">
      {path.split('/').map((seg, i) => (
        <Fragment key={i}>
          {i ? (
            <>
              /<wbr />
            </>
          ) : null}
          {seg.startsWith(':') ? <span className="api-var">{`{${seg.slice(1)}}`}</span> : seg}
        </Fragment>
      ))}
    </code>
  );
}

function Op({ o, open }: { readonly o: ApiOp; readonly open: boolean }) {
  return (
    <details className="api-op" id={o.id} open={open || undefined}>
      <summary>
        <span className={`api-m fam-${o.fam}`}>{o.method.toUpperCase()}</span>
        <Path path={o.path} />
        <span className={`pill api-role fam-${o.role.fam}`} title={o.role.hint}>
          {o.role.label}
        </span>
        <span className="api-sum">{o.summary}</span>
        <Icon name="chevron" size={14} />
      </summary>
      <div className="api-detail">
        {o.fields.map((f) => (
          <div key={f.title} className="api-fields">
            <span className="caps">{f.title}</span>
            <dl>
              {f.rows.map(([k, v]) => (
                <Fragment key={k}>
                  <dt>
                    <code>{k}</code>
                  </dt>
                  <dd>{v}</dd>
                </Fragment>
              ))}
            </dl>
          </div>
        ))}
        <p className="f-hint">{`${o.role.hint}.`}</p>
      </div>
    </details>
  );
}

function CopyRow({ label, value, children }: { readonly label: string; readonly value: string; readonly children?: ReactNode }) {
  return (
    <div className="api-url">
      <span className="caps">{label}</span>
      <div className="url">
        <code title={value}>{value}</code>
        <CopyButton className="btn ghost sm icon" text={value} label={`Copy the ${label.toLowerCase()}`} />
        {children}
      </div>
    </div>
  );
}

export function ApiView({ view: m }: { readonly view: Api }) {
  const [filter, setFilter] = useState('');
  const hash = useHash().slice(1);
  const groups = useMemo(() => m.groups.map((g) => ({ ...g, shown: matching(g.ops, filter) })), [m.groups, filter]);
  // A route reached by its anchor opens and comes into view.
  useEffect(() => {
    if (hash) document.getElementById(hash)?.scrollIntoView?.({ block: 'start' });
  }, [hash]);
  const any = groups.some((g) => g.shown.length);
  return (
    <>
      <div className="api-head">
        <PageHeader
          tile={{ form: 'icon', icon: 'code' }}
          title="The Vantage API"
          sub={[<span key="v" className="mono">{`API version ${m.version} · ${m.count} endpoints`}</span>]}
          help="Everything you can do in the hub, a script or an agent can do over HTTP. This page lists every endpoint in plain words. It only describes them; nothing here sends a request."
        />
        <div className="api-links">
          <CopyRow label="Base URL" value={m.base} />
          <CopyRow label="OpenAPI document" value={m.doc}>
            <a className="btn sm" href="/api/v1/openapi.json" target="_blank" rel="noopener">
              <Icon name="code" size={14} />
              Raw JSON
            </a>
          </CopyRow>
        </div>
      </div>
      <div className="api-facts">
        <div>
          <b>
            <Icon name="users" />
            Signing in
          </b>
          <p>
            Send a token as <code>Authorization: Bearer &lt;token&gt;</code>. Make one with <a href="#post-tokens">POST /tokens</a>. In the browser, your session works too.
          </p>
        </div>
        <div>
          <b>
            <Icon name="layers" />
            Roles
          </b>
          <p>Each endpoint says who may call it. A viewer can see a space. An author can change it. An admin runs the hub.</p>
        </div>
        <div>
          <b>
            <Icon name="code" />
            For an agent
          </b>
          <p>Hand your agent the OpenAPI document above. It holds this whole page in a form a program reads.</p>
        </div>
      </div>
      <div className="api-body">
        <nav className="api-toc" aria-label="Groups">
          <label className="well">
            <Icon name="search" />
            <span className="sr-only">Filter endpoints</span>
            <input type="search" placeholder="Filter endpoints" autoComplete="off" value={filter} onChange={(e) => setFilter(e.currentTarget.value)} />
          </label>
          <div className="nav">
            {groups.map((g) => (
              <a key={g.tag} href={`#api-${g.tag}`} hidden={!g.shown.length}>
                <span className="label">{g.title}</span>
                <span className="n">{g.shown.length}</span>
              </a>
            ))}
          </div>
        </nav>
        <div className="api-groups">
          {groups.map((g) => (
            <section key={g.tag} className="api-group" id={`api-${g.tag}`} aria-labelledby={`api-${g.tag}-h`} hidden={!g.shown.length}>
              <header>
                <h2 id={`api-${g.tag}-h`}>{g.title}</h2>
                {g.blurb ? <p>{g.blurb}</p> : null}
              </header>
              <div className="api-ops">
                {g.ops.map((o) => (g.shown.includes(o) ? <Op key={o.id} o={o} open={o.id === hash} /> : null))}
              </div>
            </section>
          ))}
          <p className="none-here" hidden={any}>
            <b>No endpoint matches.</b> Try fewer words.
          </p>
        </div>
      </div>
    </>
  );
}
