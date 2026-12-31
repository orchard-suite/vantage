/**
 * The API reference: every route of the REST API, grouped, filtered as the
 * reader types. It only describes; nothing on it sends a request. A link to
 * a route's anchor opens that route.
 */
import { PageHeader } from '../kit/marks.tsx';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ApiOp } from '../../../hub/src/web/api-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { CopyButton, PopButton } from '../kit/controls.tsx';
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

/** An address to copy: its name and what it is on a computer, its name alone on a phone. */
const CopyRow = ({ label, value, short }: { readonly label: string; readonly value: string; readonly short?: string }) => (
  <CopyButton className="btn api-copy" text={value} label={`Copy ${label}: ${value}`}>
    <span className="api-l">{label}</span>
    <code>{short ?? value}</code>
    <Icon name="copy" size={14} />
  </CopyButton>
);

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
      <PageHeader
        tile={{ form: 'icon', icon: 'code' }}
        title="The Vantage API"
        bar
        sub={[<span key="v" className="mono">{`API version ${m.version} · ${m.count} endpoints`}</span>]}
      />
      <div className="api-top pline">
        <CopyRow label="Base URL" value={m.base} />
        <CopyRow label="OpenAPI" value={m.doc} short="openapi.json" />
        <a className="btn api-raw" href="/api/v1/openapi.json" target="_blank" rel="noopener">
          Raw JSON
        </a>
        <PopButton label="Signing in">
          Send a token as <code>Authorization: Bearer &lt;token&gt;</code>. Make one with <a href="#post-tokens">POST /tokens</a>. In the browser, your session works too.
        </PopButton>
        <PopButton label="Roles">Each endpoint says who may call it. A viewer can see a space. An author can change it. An admin runs the hub.</PopButton>
        <PopButton label="For an agent">
          Hand your agent{' '}
          <a href="/api/v1/openapi.json" target="_blank" rel="noopener">
            the OpenAPI document
          </a>
          . It says all of this page in a form a program reads.
        </PopButton>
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
