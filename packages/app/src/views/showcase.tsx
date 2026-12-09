/**
 * One showcase, read inside Vantage (VAN-3143): what it is about above
 * it, and the page itself in a frame below. The page is one HTML file
 * served under the bundle policy, so nothing in it runs; it declares a
 * light page and paints no color of its own, so its frame is white in
 * every theme. Its file downloads from here, or opens alone in a tab.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { KeyChip, PageHeader } from '../kit/marks.tsx';

export function ShowcaseView({ view: m }: { readonly view: ViewOf<'showcase'> }) {
  const sub = [<KeyChip key="k" k={m.key} href={m.item} />, `Done ${m.day}`, ...(m.release ? [m.release] : []), `Edition ${m.edition}, made by ${m.by === 'job' ? 'the showcase job' : 'a person'}`];
  const actions = (
    <span className="scv-acts">
      <a className="btn sm" href={m.file} download>
        Download
      </a>
      <a className="btn sm" href={m.frame} target="_blank" rel="noopener">
        Open alone
      </a>
    </span>
  );
  return (
    <div className="st-body wide scv">
      <PageHeader tile={{ form: 'icon', icon: 'book' }} title={m.title} sub={sub} actions={actions} />
      {m.due ? <p className="scv-due pill warn">New edition due</p> : null}
      <iframe className="scv-frame" title={m.title} src={m.frame} sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" />
      <p className="sc-more">
        <a className="link" href={m.list}>
          Every showcase in this space
        </a>
      </p>
    </div>
  );
}
