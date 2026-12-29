/**
 * How the work list is grouped and drawn (VAN-5073): the group menu, and
 * the display, which holds the order, how tall the rows are, and the
 * columns. Each choice is the reader's own, kept for the view it was made
 * in, until they put it back to how it came.
 */
import { COLUMN_WORD, COLUMNS, GROUP_WORD, GROUPS, keptOf, ROWS, ROW_WORD, SORTS, viewShape, type Column, type GroupBy } from '../../../../hub/src/web/worklist-model.ts';
import type { OrchestratePage } from '../../../../hub/src/web/orchestrate-page-model.ts';
import { send } from '../../lib/api.ts';
import { useOz } from '../orchestrate-kit.tsx';
import { Opt, Pills, useWorkList } from './kit.tsx';

/** A program tells rows apart only where the list holds several. */
const several = (p: OrchestratePage): boolean => p.lanes.filter((l) => l.program).length > 1;
const groupsOf = (p: OrchestratePage): readonly GroupBy[] => GROUPS.filter((g) => g !== 'program' || several(p));
const columnsOf = (p: OrchestratePage): readonly Column[] => COLUMNS.filter((c) => c !== 'program' || several(p));

/** Groups the list; the lineup is one order over everything, so a group takes its place. */
function useGroup(): (g: GroupBy) => void {
  const { v } = useOz();
  const { shape, draw } = useWorkList();
  return (group) => draw({ group, ...(shape.sort === 'lineup' ? viewShape(v.view) : {}) });
}

export function GroupMenu() {
  const { p } = useOz();
  const { shape, shut } = useWorkList();
  const group = useGroup();
  return groupsOf(p).map((g) => (
    <Opt
      key={g}
      text={GROUP_WORD[g]}
      tick="one"
      on={shape.sort !== 'lineup' && shape.group === g}
      onPick={() => {
        shut();
        group(g);
      }}
    />
  ));
}

export function Display() {
  const { p, v, run } = useOz();
  const { shape, draw, shut, phone } = useWorkList();
  const group = useGroup();
  const shared = p.of?.sharedApi;
  const toggle = (c: Column): void => draw({ cols: COLUMNS.filter((x) => (x === c ? !shape.cols.includes(c) : shape.cols.includes(x))) });
  return (
    <>
      {phone ? (
        <>
          <h4>Group by</h4>
          <Pills label="Group by" of={groupsOf(p)} on={(g) => shape.sort !== 'lineup' && shape.group === g} word={(g) => GROUP_WORD[g]} pick={group} />
        </>
      ) : null}
      <h4>Sort by</h4>
      {SORTS.filter((s) => s.by !== 'lineup' || p.steer !== undefined || p.lineup !== undefined).map((s) => (
        <Opt key={s.by} text={s.text} tick="one" on={shape.sort === s.by} {...(s.by === 'lineup' && p.steer !== undefined ? { end: 'drag to reorder' } : {})} onPick={() => draw({ sort: s.by, turned: false })} />
      ))}
      {phone ? null : (
        <>
          <hr />
          <h4>Row size</h4>
          <div className="wl-seg" role="group" aria-label="Row size">
            {ROWS.map((r) => (
              <button key={r} type="button" aria-pressed={shape.rows === r} onClick={() => draw({ rows: r })}>
                {ROW_WORD[r]}
              </button>
            ))}
          </div>
          <h4>Columns</h4>
          <Pills label="Columns" of={columnsOf(p)} on={(c) => shape.cols.includes(c)} word={(c) => COLUMN_WORD[c]} pick={toggle} />
        </>
      )}
      <hr />
      <Opt
        text="Back to how it came"
        onPick={() => {
          shut();
          draw(undefined);
        }}
      />
      {shared ? (
        <Opt
          text="Set this for everyone in the space"
          onPick={() => {
            shut();
            void run('Setting it for everyone', async () => {
              await send('PUT', `${shared}@${v.view}`, { view: 'list', display: keptOf(shape) });
              return `This is how ${p.of!.name} opens for everyone who has not chosen their own.`;
            });
          }}
        />
      ) : null}
    </>
  );
}
