/** What a person asked for beside what they got, on their request's card once its work shipped (VAN-3211). */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { Pair, Shown } from './screen-pair.tsx';

export function Got({ g }: { readonly g: NonNullable<ItemModel['got']> }) {
  return (
    <div className="ra">
      <div className="rq-c">
        <div className="rq-say">
          <b>What you asked for</b>
        </div>
        <div className="rq-q rec-body" dangerouslySetInnerHTML={{ __html: g.words }} />
      </div>
      <div className="rq-c">
        <div className="rq-say">
          <b>What you got</b>
          <span className="rq-why">
            Shipped {g.shipped}
            {g.plan ? `, in ${g.plan}` : ''}
          </span>
        </div>
        {g.got.map((w) => (
          <div key={w.by.key} className="ra-w">
            {w.says ? <p>{w.says}</p> : null}
            {w.screens.map((s) => (
              <Pair key={s.after.file} alone={!s.before}>
                {(tall) => (
                  <>
                    {s.before ? <Shown label="Before" p={s.before} /> : null}
                    <Shown label="After" p={s.after} tall={tall} />
                  </>
                )}
              </Pair>
            ))}
            <span className="rq-why">
              Done by <a href={w.by.url}>{w.by.title}</a>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
