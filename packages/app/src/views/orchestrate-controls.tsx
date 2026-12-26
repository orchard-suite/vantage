/**
 * The one control row of the map and the List (VAN-3180, VAN-5044 point
 * 4): how the work is grouped, what a tile and a row show, and the filter,
 * which opens as a line under it. Each look keeps its own grouping, for
 * this visit at once and for the next one as a choice. Under the row sit
 * the tiles hidden for now, a press on one brings it back, and the List's
 * way to show the picked rows alone. On a phone the choices are two menus
 * and the filter an icon.
 */
import { useState } from 'react';
import { GROUP_WORD, type WorkGroup } from '../../../hub/src/prefs/orchestrate.ts';
import { LENSES, type Lens } from '../../../hub/src/web/orchestrate-work-model.ts';
import type { OrchestrateHead } from '../../../hub/src/web/orchestrate-zoom.ts';
import { MenuButton } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { useListFilter } from '../frame/list-filter.ts';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { hiddenChip, LENS_WORD, type Field, type Place } from './orchestrate-field.ts';
import { hrefTo } from './orchestrate-model.ts';
import { visit, type Visit } from './orchestrate-visit.ts';
import { FilterBarView } from './work-bars.tsx';

/** Keeps a choice of this page for the next visit; the page already shows it. */
export function useKeep(): (name: 'orchestrate.look' | 'orchestrate.map' | 'orchestrate.list', value: string) => void {
  const { say } = useActs();
  return (name, value) => void send('PUT', '/api/v1/me/prefs', { [name]: value }).catch((e: unknown) => say(e instanceof Error ? e.message : 'That choice was not kept.'));
}

/** The groupings a place has, in the words it reads them by: a program groups by its epics, and an epic's items have no smaller part. */
function groupings(p: Place, yours: boolean): readonly (readonly [WorkGroup, string])[] {
  const program = ['program', p.zoom === 'program' ? 'Epic' : GROUP_WORD.program] as const;
  const rest = [
    ['state', GROUP_WORD.state],
    ['when', GROUP_WORD.when],
  ] as const;
  return p.zoom === 'epic' ? rest : yours ? [...rest, program] : [program, ...rest];
}

export function WorkControls({ m, f, p, look, by, v }: { readonly m: OrchestrateHead; readonly f: Field; readonly p: Place; readonly look: 'map' | 'list'; readonly by: WorkGroup; readonly v: Visit }) {
  const keep = useKeep();
  const [open, setOpen] = useState(false);
  // The palette's Tab narrows this work, whether or not the filter's line is open.
  useListFilter(m.filter);
  const yours = m.work.yours === true;
  const groups = groupings(p, yours);
  const group = (g: string): void => {
    const by = groups.find(([x]) => x === g)?.[0];
    if (!by) return;
    visit.group(look, by);
    keep(look === 'map' ? 'orchestrate.map' : 'orchestrate.list', by);
  };
  const lensHref = (lens: Lens): string => hrefTo(m, { ...(m.at ? { at: m.at } : {}), lens, ...(m.stopped ? { stop: m.stop } : {}) });
  const filtered = m.filter.query !== '' || m.filter.error !== undefined;
  const hidden = [...v.hidden].flatMap((id) => {
    const c = hiddenChip(f, id);
    return c ? [{ id, ...c }] : [];
  });
  const picked = look === 'list' ? v.picks.size : 0;
  return (
    <>
      <div className="om-ctl">
        <span className="g" role="group" aria-label="Group by">
          Group by
          <span className="oz-seg">
            {groups.map(([g, word]) => (
              <button key={g} type="button" aria-pressed={g === by} onClick={() => group(g)}>
                {word}
              </button>
            ))}
          </span>
        </span>
        {yours ? null : (
          <span className="g" role="group" aria-label="Show">
            Show
            <span className="oz-seg">
              {LENSES.map((l) => (
                <a key={l} href={lensHref(l)} {...(l === m.lens ? { 'aria-current': 'true' as const } : {})}>
                  {LENS_WORD[l]}
                </a>
              ))}
            </span>
          </span>
        )}
        <span className="ph">
          <MenuButton
            label="Group by"
            ariaLabel="Group by"
            align="left"
            current={
              <>
                Group <b>{groups.find(([g]) => g === by)?.[1]}</b>
              </>
            }
            items={groups.map(([value, label]) => ({ label, value, checked: value === by }))}
            onPick={group}
          />
          {yours ? null : (
            <MenuButton
              label="Show"
              ariaLabel="Show"
              align="left"
              current={
                <>
                  Show <b>{LENS_WORD[m.lens]}</b>
                </>
              }
              items={LENSES.map((l) => ({ label: LENS_WORD[l], value: l, checked: l === m.lens }))}
              onPick={(l) => navigate(lensHref(LENSES.find((x) => x === l) ?? 'everything'))}
            />
          )}
        </span>
        <span className="sp" />
        <button type="button" className={`om-fil${yours ? ' wide' : ''}`} aria-expanded={open || filtered} aria-label="Filter" onClick={() => setOpen(!open)}>
          <Icon name="filter" size={14} />
          <span>Filter</span>
        </button>
      </div>
      {open || filtered ? <FilterBarView key={m.filter.query} f={m.filter} focus={open && !filtered} /> : null}
      {hidden.length || picked ? (
        <div className="om-hid">
          {picked ? (
            <button type="button" className={v.only ? 'on' : undefined} aria-pressed={v.only} onClick={visit.only}>
              Only the {picked} picked
            </button>
          ) : null}
          {hidden.length ? <span>Hidden for now</span> : null}
          {hidden.map((c) => (
            <button key={c.id} type="button" title="Bring it back" onClick={() => visit.show(c.id)}>
              {c.name}, {c.open}
              {c.you ? (
                <i>
                  {' '}
                  {c.you} need{c.you === 1 ? 's' : ''} you
                </i>
              ) : null}{' '}
              <span aria-hidden="true">↩</span>
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}
