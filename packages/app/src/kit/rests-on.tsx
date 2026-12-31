/**
 * What a claim rests on (VAN-3221), drawn one way wherever a claim is
 * shown: the reason that broke first, then what holds the claim up and
 * why, then each reason with its source. What a source rests on in turn
 * opens on a press.
 */
import type { Named } from '../../../hub/src/graph/names.ts';
import type { ClaimView, ShownLine } from '../../../hub/src/graph/why.ts';
import { Icon } from './icon.tsx';
import { KeyChip } from './marks.tsx';

/** A thing by its key and title, or by its name. */
export const NamedLink = ({ n }: { readonly n: Named }) =>
  n.key && n.url ? (
    <>
      <KeyChip k={n.key} href={n.url} card={{ title: n.name }} /> <a href={n.url}>{n.name}</a>
    </>
  ) : n.url ? (
    <a href={n.url}>{n.name}</a>
  ) : (
    <>{n.name}</>
  );

const Line = ({ l }: { readonly l: ShownLine }) => {
  const facts = [l.by, l.field, l.read ? `read ${l.read}` : undefined].filter(Boolean).join(', ');
  return (
    <li className={l.stale ? 'ro-line out' : 'ro-line'}>
      <span className="caps">
        {l.kind}
        {l.stale ? ', out of date' : ''}
      </span>
      {l.quote || l.says ? (
        <p>
          {l.quote ? <q>{l.quote}</q> : null}
          {l.quote && l.says ? ' ' : null}
          {l.says}
        </p>
      ) : null}
      {l.source ? (
        <p>
          <NamedLink n={l.source} />
        </p>
      ) : null}
      {facts ? <small>{facts}</small> : null}
      {l.rests ? (
        <details>
          <summary>What that rests on</summary>
          <Lines lines={l.rests} />
        </details>
      ) : null}
    </li>
  );
};

const Lines = ({ lines }: { readonly lines: readonly ShownLine[] }) => (
  <ul>
    {lines.map((l, i) => (
      <Line key={i} l={l} />
    ))}
  </ul>
);

export const RestsOn = ({ claim: c, href }: { readonly claim: ClaimView; /** The page with what breaks if it is false. */ readonly href?: string }) => (
  <div className="ro">
    {c.stale.map((s) => (
      <p key={s} className="ro-moved">
        <Icon name="warn" size={14} />
        <span>{`Out of date: ${s}.`}</span>
      </p>
    ))}
    <p className="ro-stands">{[c.stands, ...c.because, c.ends].filter(Boolean).join(' ')}</p>
    <Lines lines={c.lines} />
    {href ? (
      <p>
        <a href={href}>What breaks if it is false</a>
      </p>
    ) : null}
  </div>
);
