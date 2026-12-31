/**
 * Two pages every signed-in person reads (VAN-3093): the standards library,
 * every scope with the lines that bind it and one scope's lines with why
 * each binds there and where it reaches; and a department's front page,
 * its domain lines, its people, its programs, and its workspaces' names.
 */
import { Alert } from '../kit/alert.tsx';
import type { CSSProperties } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { PageHeader, PersonLine } from '../kit/marks.tsx';
import { Area, SideCard } from '../kit/standard.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';

export function StandardsView({ view: m }: { readonly view: ViewOf<'standards'> }) {
  return (
    <div className="standard library">
      <PageHeader tile={{ form: 'standard' }} title={m.title} about={[m.sub, m.lead].filter(Boolean).join(' ')} />
      {m.withheld ? (
        <Alert tone="warn">{m.withheld}</Alert>
      ) : null}
      <div className={`sd-body${m.none || m.areas.length ? '' : ' alone'}`}>
        <div className="sd-main">
          {m.none ? <p className="none-line">{m.none}</p> : null}
          {m.areas.map((a) => (
            <Area key={a.title} a={a} />
          ))}
        </div>
        <aside className="sd-side" aria-label="Areas">
          <SideCard title="Areas">
            <ul className="gov-tree lib-tree">
              {m.scopes.map((s) => (
                <li key={s.href} style={{ '--d': s.depth } as CSSProperties}>
                  <a className="link" href={s.href} {...(s.current ? { 'aria-current': 'page' as const } : {})}>
                    <b>{s.name}</b>
                  </a>
                  <span className="pill">{s.kind}</span>
                  <span className="gov-sets">{s.lines}</span>
                  {s.front ? (
                    <a className="link gov-sets" href={s.front}>
                      Front page
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </SideCard>
        </aside>
      </div>
    </div>
  );
}

function Names({ title, items, none, people }: { readonly title: string; readonly items: readonly string[]; readonly none: string; readonly people?: true }) {
  return (
    <SideCard title={title} count={items.length}>
      {items.length ? (
        <ul className="sd-list">
          {items.map((x) => (
            <li key={x}>
              <div>{people ? <PersonLine who={toWho(x)} /> : x}</div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="none-line">{none}</p>
      )}
    </SideCard>
  );
}

export function ScopeFrontView({ view: f }: { readonly view: ViewOf<'scope-front'> }) {
  const sub = [
    f.scopeKind,
    f.steward ? (
      <>
        Steward <PersonLine who={toWho(f.steward)} />
      </>
    ) : null,
    <a className="link" href={f.library}>
      Its standard in the library
    </a>,
  ];
  const home = f.home ? (
    <a className="btn sm" href={f.home.href}>
      {f.home.label}
    </a>
  ) : null;
  return (
    <div className="standard front">
      <PageHeader tile={{ form: 'icon', icon: 'org' }} title={f.title} sub={sub} actions={home} />
      <div className="sd-body">
        <div className="sd-main">
          <h2 className="sec">What its domains ask of you</h2>
          {f.none ? <p className="none-line">{f.none}</p> : null}
          {f.areas.map((a) => (
            <Area key={a.title} a={a} />
          ))}
        </div>
        <aside className="sd-side" aria-label={`About ${f.title}`}>
          <Names title="People" items={f.people} none="Nobody signs in through its groups yet." people />
          <Names title="Programs" items={f.programs} none="No program." />
          <Names title="Spaces" items={f.workspaces} none="No space." />
        </aside>
      </div>
    </div>
  );
}
