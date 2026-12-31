/** A space's Activity: who did what in it, newest first. */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { toWho } from '../../../hub/src/auth/address.ts';
import { cols } from '../kit/admin.tsx';
import { PageHeader, PersonLine } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';

const COLS = cols('minmax(0,1fr) auto');

export function SpaceActivityView({ view: m }: { readonly view: ViewOf<'space-activity'> }) {
  return (
    <div className="sp-acts">
      <PageHeader tile={{ form: 'icon', icon: 'timeline' }} title="Activity" />
      {m.lines.length ? (
        <div className="st-tbl" style={COLS}>
          {m.lines.map((a, i) => (
            <div key={i} className="st-tr">
              <div className="st-td">
                <span>
                  <b>
                    <PersonLine who={toWho(a.who)} />
                  </b>{' '}
                  {a.verb}
                  {a.subject ? (
                    <>
                      {' '}
                      <b>{a.subject}</b>
                    </>
                  ) : null}
                </span>
              </div>
              <div className="st-td end">
                <Time at={a.at}>{a.when}</Time>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="none-here">Nothing has happened here yet.</p>
      )}
    </div>
  );
}
