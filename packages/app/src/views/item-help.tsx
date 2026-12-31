/**
 * The space's help pages under a request's reply box, for its team
 * (VAN-3155): the ones that fit what was asked first, each sent to the
 * asker in one press as a public note, and the rest behind a fold.
 */
import type { HelpPage } from '../../../hub/src/tracking/help-pages.ts';
import { WebLink } from '../kit/web-link.tsx';
import type { RequestSide } from '../../../hub/src/web/public-item.ts';
import { WriteError } from '../kit/controls.tsx';
import { useWrite, type Write } from '../lib/write.ts';

function Pages({ api, w, list }: { readonly api: string; readonly w: Write; readonly list: readonly HelpPage[] }) {
  return (
    <ul>
      {list.map((p) => (
        <li key={p.href}>
          <WebLink href={p.href} {...(p.line ? { title: p.line } : {})}>
            {p.title}
          </WebLink>
          <button type="button" className="btn sm" disabled={w.busy} aria-label={`Send ${p.title} to the asker`} onClick={() => void w.run('POST', `${api}/notes`, { text: `This page may answer it: [${p.title.replace(/[[\]]/g, '')}](${p.href})`, audience: 'public' })}>
            Send to the asker
          </button>
        </li>
      ))}
    </ul>
  );
}

export function SendHelp({ api, help }: { readonly api: string; readonly help: NonNullable<RequestSide['help']> }) {
  const w = useWrite();
  return (
    <div className="rp-help" role="group" aria-label="Answer with a help page">
      {help.fits.length ? (
        <>
          <b>A help page may answer it</b>
          <Pages api={api} w={w} list={help.fits} />
        </>
      ) : null}
      {help.rest.length ? (
        <details className="item-quiet">
          <summary>{help.fits.length ? 'Other help pages' : 'Answer with a help page'}</summary>
          <Pages api={api} w={w} list={help.rest} />
        </details>
      ) : null}
      <WriteError text={w.error} />
    </div>
  );
}
