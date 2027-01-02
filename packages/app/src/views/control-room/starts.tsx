/**
 * What one person's agent starts with (VAN-5048): how full it is, and the
 * same thing three ways: by where it comes from, tool by tool, and the
 * words. It is asked for by the agent and by the space it works in. The
 * person's own words are never in what this reads; they come only when an
 * administrator opens them.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { adminPersonHref, BUILDER, CHIEF, SEES, type One, type See } from '../../../../hub/src/web/admin-pane/paths.ts';
import { appOf, firstOf, lacks, sourceRows, toolRows, type SourceRow, type ToolRow } from '../../../../hub/src/web/admin-pane/person-facts.ts';
import type { PersonPage, PersonStack, PersonWords } from '../../../../hub/src/web/admin-pane/person-shape.ts';
import { isFull } from '../../../../hub/src/web/admin-pane/reads-facts.ts';
import type { PaneModel, PanePerson } from '../../../../hub/src/web/admin-pane/shape.ts';
import { sproutHref } from '../../../../hub/src/web/sprout-paths.ts';
import { Icon } from '../../kit/icon.tsx';
import { get } from '../../lib/api.ts';
import { CallText, giving } from './acts.tsx';
import { Dot, Meter, n, PlainTag, TagKey, ToolTag } from './meter.tsx';
import { PopButton } from './pop.tsx';
import { Bars, Stand, TrendKey } from './trend.tsx';
import { Words } from './words.tsx';

export const ONE = 'pane-one';
export const oneUrl = (id: string, more = ''): string => `/api/v1/admin/pane/people/${encodeURIComponent(id)}${more}`;

/** Their own words, once opened: what they say, and the way to open them. */
export interface OwnWords {
  readonly words: PersonWords | undefined;
  readonly busy: boolean;
  readonly open: () => void;
}

interface Of {
  readonly m: PaneModel;
  readonly p: PanePerson;
  readonly page: PersonPage | undefined;
  readonly one: One;
  readonly own: OwnWords;
}

/** A few answers side by side, each an address of this page. */
function Seg({ says, options }: { readonly says: string; readonly options: readonly { readonly label: string; readonly href: string; readonly on: boolean }[] }) {
  return (
    <div className="seg" role="group" aria-label={says}>
      {options.map((o) => (
        <a key={o.label} className="sg" href={o.href} aria-current={o.on || undefined}>
          {o.label}
        </a>
      ))}
    </div>
  );
}

const Picked = ({ k, v }: { readonly k: string; readonly v: string }) => (
  <>
    {k}: <b>{v}</b>
    <Icon name="chevron" size={14} />
  </>
);

/** Which agent of theirs, and where it works. */
function Pickers({ p, page, one }: Omit<Of, 'm' | 'own'>) {
  const builders = page?.builders ?? [];
  const builder = one.agent?.startsWith(BUILDER) ? one.agent.slice(BUILDER.length) : undefined;
  const to = (o: Partial<Record<keyof One, string | undefined>>): string => adminPersonHref(p.id, { ...one, ...o } as One);
  const spots = page?.at ?? [];
  const at = spots.find((x) => x.value === (one.at ?? ''))?.label ?? 'In no space';
  return (
    <div className="pk">
      <span className="lb">Agent</span>
      <Seg
        says="Which agent"
        options={[
          { label: 'Chat', href: to({ agent: undefined }), on: !one.agent },
          { label: 'Chief of staff', href: to({ agent: CHIEF }), on: one.agent === CHIEF },
          ...(builders.length ? [{ label: 'Builder', href: to({ agent: `${BUILDER}${builder ?? builders[0]!}` }), on: !!builder }] : []),
        ]}
      />
      {builder && builders.length > 1 ? (
        <PopButton className="bt" label={<Picked k="Builder" v={builder} />} says="Which builder">
          {builders.map((b) => (
            <a key={b} href={to({ agent: `${BUILDER}${b}` })} aria-current={b === builder || undefined}>
              {b}
            </a>
          ))}
        </PopButton>
      ) : null}
      <PopButton className="bt" label={<Picked k="Where" v={at} />} says="Where the agent works">
        {spots.map((x) => (
          <a key={x.value} href={to({ at: x.value || undefined })} aria-current={x.value === (one.at ?? '') || undefined}>
            {x.label}
          </a>
        ))}
      </PopButton>
    </div>
  );
}

const Read = ({ own, chars, className }: { readonly own: OwnWords; readonly chars: number; readonly className: string }) =>
  chars ? (
    <button type="button" className={className} disabled={own.busy} onClick={own.open}>
      {className.includes('lk') ? <Icon name="lock" size={14} /> : null}
      Read them
    </button>
  ) : null;

/** Where a row leads: its source's sheet, or for a builder's own words the page they are written on. */
const leadsTo = (p: PanePerson, one: One, r: SourceRow): string | undefined => (r.key.startsWith('role:') ? sproutHref('agents') : r.source && r.key !== 'hand' && (r.chars || r.tools.length || r.skills) ? adminPersonHref(p.id, { ...one, sheet: `source:${r.source}` }) : undefined);

function BySource({ m, rows, p, page, one, own }: Of & { readonly rows: readonly SourceRow[] }) {
  const row = (r: SourceRow): ReactNode => {
    const href = leadsTo(p, one, r);
    const inside = (
      <>
        <Dot hue={r.hue} />
        <span className="a">
          <b>{r.name}</b>
          {r.sub ? <small>{r.sub}</small> : null}
        </span>
        <span className="w">{r.chars === undefined ? '' : n(r.chars)}</span>
        <span className="t">
          {r.tools.map((t) => (
            <ToolTag key={t.id} t={t} days={m.lately} />
          ))}
          {r.skills ? <small className="sk">{r.skills === 1 ? '1 skill' : `${r.skills} skills`}</small> : null}
          {r.own && page?.fixes.words ? <Read own={own} chars={r.chars ?? 0} className="lnk lk" /> : null}
        </span>
        <span className="g">{href ? <Icon name="right" size={12} /> : null}</span>
      </>
    );
    return href ? (
      <a key={r.key} className="sr" href={href}>
        {inside}
      </a>
    ) : (
      <div key={r.key} className={r.off ? 'sr off' : 'sr'}>
        {inside}
      </div>
    );
  };
  return (
    <>
      <div className="srl">{rows.map(row)}</div>
      {one.agent?.startsWith(BUILDER) ? <p className="tkey">A builder holds what its own list gives, not what {firstOf(p)} holds</p> : <TagKey tags={rows.flatMap((r) => r.tools)} />}
    </>
  );
}

function ToolLine({ m, r, p, page }: { readonly m: PaneModel; readonly r: ToolRow; readonly p: PanePerson; readonly page: PersonPage | undefined }) {
  const me = [`user:${p.id}`];
  const taken = r.mark === 'taken';
  const signin = r.act && 'signin' in r.act && page?.fixes.signin?.kind === 'call' ? page.fixes.signin : undefined;
  return (
    <div className="tr">
      <span>
        <ToolTag t={{ name: r.name, mark: r.mark, app: r.app }} />
      </span>
      <span>
        {r.from}
        {r.sub ? <small>{r.sub}</small> : null}
      </span>
      <span>{taken || !r.trend || (!r.trend.length && r.uses) ? null : <Bars t={r.trend} days={m.lately} size="row" />}</span>
      <span>{taken ? null : r.uses === undefined || !r.trend ? <span className="mut">Not counted</span> : r.trend.length ? <Stand t={r.trend} days={m.lately} under={used(r.uses)} /> : <span className="stand">{used(r.uses)}</span>}</span>
      <span>{taken ? '' : r.where}</span>
      <span className="e">{signin ? <CallText className="lnk" label={signin.label} call={signin} /> : r.act && 'give' in r.act ? <CallText className="lnk" label="Give it back" call={giving(me, { give: [r.act.give] })} /> : r.act && 'take' in r.act ? <CallText className="lnk" label="Take it" call={giving(me, { take: [r.act.take] })} /> : null}</span>
    </div>
  );
}

const used = (times: number): string => (times ? `Used ${n(times)} ${times === 1 ? 'time' : 'times'} in 30 days` : 'Not used in 30 days');

const NAMED = 4;
export function ByTool({ m, p, page, one, stack }: Omit<Of, 'own'> & { readonly stack: PersonStack | undefined }) {
  const rows = toolRows(m, p, page, stack, one.agent);
  const builder = !!one.agent?.startsWith(BUILDER);
  const waits = m.tools.filter((t) => p.waits?.[t.id] !== undefined && !p.hold[t.id]);
  const none = builder || p.left ? [] : lacks(m, p).filter((t) => p.waits?.[t.id] === undefined);
  const give = none.filter((t) => m.gives && m.tools.some((x) => x.id === t.id && x.gives));
  return (
    <div className="tt">
      <div className="tr hdx">
        <span>Tool</span>
        <span>Comes from</span>
        <span>Last 14 days</span>
        <span>Now</span>
        <span>Where</span>
        <span />
      </div>
      {rows.map((r) => (
        <ToolLine key={`${r.mark}:${r.id}`} m={m} r={r} p={p} page={page} />
      ))}
      {waits.map((t) => (
        <div key={t.id} className="tr">
          <span>
            <PlainTag name={t.name} app={appOf(m, t.id)} />
          </span>
          <span>Waits for a second yes</span>
          <span />
          <span />
          <span />
          <span className="e">
            {p.waits![t.id] ? (
              <a className="lnk" href={p.waits![t.id]}>
                Decide
              </a>
            ) : null}
          </span>
        </div>
      ))}
      {rows.some((r) => r.trend?.length) ? <TrendKey /> : null}
      {rows.length || waits.length ? null : <p className="mut em">{builder ? 'Its list gives it no tools.' : `${firstOf(p)} holds no tools.`}</p>}
      {none.length ? (
        <div className="tr no">
          <span className="mut">{firstOf(p)} does not hold</span>
          <span className="w2">
            {none.slice(0, NAMED).map((t) => (
              <PlainTag key={t.id} name={t.name} app={appOf(m, t.id)} />
            ))}
            {none.length > NAMED ? <small>and {none.length - NAMED} more</small> : null}
          </span>
          <span className="e">
            {give.length ? (
              <PopButton className="lnk" label="Give one">
                {give.map((t) => (
                  <CallText key={t.id} label={t.name} call={giving([`user:${p.id}`], { give: [t.id] })} />
                ))}
              </PopButton>
            ) : null}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function ByWords({ rows, page, own, p }: Omit<Of, 'm' | 'one'> & { readonly rows: readonly SourceRow[] }) {
  const said = rows.filter((r) => r.chars && r.key !== 'own');
  const mine = rows.find((r) => r.key === 'own');
  return (
    <div className="wds">
      {said.map((r) => (
          <article key={r.key}>
            <header>
              <Dot hue={r.hue} />
              <b>{r.name}</b>
              <span className="w">{n(r.chars!)} characters</span>
            </header>
            {r.text ? <Words text={r.text} /> : <div className="wd">You may not open this space, so its words stay there.</div>}
          </article>
      ))}
      {mine ? (
        <article id="own-words">
          <header>
            <Dot hue={mine.hue} />
            <b>{mine.name}</b>
            <span className="w">{n(mine.chars ?? 0)} characters</span>
          </header>
          {mine.off ? (
            <div className="wd">A builder never reads these.</div>
          ) : own.words ? (
            <>
              {own.words.parts.map((x) => (
                <div key={x.title} className="wd own">
                  <b>{x.title}</b>
                  <Words text={x.text} all />
                </div>
              ))}
            </>
          ) : (
            <div className="wd lkd">
              <p>
                <Icon name="lock" size={14} /> {mine.chars ? `${page?.own ?? `${firstOf(p)}'s own cards and note`}.${page?.fixes.words ? '' : ' A System admin or a Platform admin can open them.'}` : 'Nothing yet.'}
              </p>
              {page?.fixes.words ? <Read own={own} chars={mine.chars ?? 0} className="btn sm" /> : null}
            </div>
          )}
        </article>
      ) : null}
    </div>
  );
}

export function StartsWith({ m, p, page, one, own }: Of) {
  const see: See = one.see ?? 'source';
  const q = useQuery({ queryKey: [ONE, p.id, 'reads', one.agent ?? '', one.at ?? ''], queryFn: ({ signal }) => get<PersonStack>(oneUrl(p.id, `/reads?agent=${encodeURIComponent(one.agent ?? '')}&at=${encodeURIComponent(one.at ?? '')}`), signal), retry: false, placeholderData: keepPreviousData });
  const stack = q.data;
  const rows = stack ? sourceRows(m, p, stack, page, one.agent) : [];
  const near = !!stack && isFull(stack, stack);
  return (
    <section className="st1" aria-busy={q.isFetching || undefined}>
      <div className="ph">
        <h2>
          What {firstOf(p)}'s agent {p.invited ? 'will start' : 'starts'} with
        </h2>
        <Seg says="How to see it" options={(Object.keys(SEES) as See[]).map((k) => ({ label: SEES[k], href: adminPersonHref(p.id, { ...one, see: k }), on: see === k }))} />
      </div>
      <Pickers p={p} page={page} one={one} />
      {q.error ? <p className="mut em">{q.error.message}</p> : null}
      {stack ? (
        <>
          <div className={near ? 'tot near' : 'tot'}>
            <span>
              <b>{n(stack.total)}</b> of {n(stack.budget)} characters
            </span>
            {near ? <span className="lf">{n(Math.max(0, stack.budget - stack.total))} left</span> : null}
            <Meter pieces={rows.flatMap((r) => (r.chars ? [{ hue: r.hue, name: r.name, chars: r.chars }] : []))} budget={stack.budget} />
          </div>
          {see === 'tools' ? <ByTool m={m} p={p} page={page} one={one} stack={stack} /> : see === 'words' ? <ByWords rows={rows} page={page} own={own} p={p} /> : <BySource m={m} rows={rows} p={p} page={page} one={one} own={own} />}
        </>
      ) : null}
    </section>
  );
}
