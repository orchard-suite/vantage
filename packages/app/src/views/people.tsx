/**
 * The People page (VAN-5102): the people of a space, by who runs it and who
 * works in it, or everyone in the organization, by team. A row says what
 * someone answers for, what to ask them, and their first badges; their name
 * opens their own page. The box narrows the list as the reader types, by
 * all of it but the badges.
 */
import { useDeferredValue, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { BadgeButton } from '../kit/badge-parts.tsx';
import { Icon } from '../kit/icon.tsx';
import { PageTitle, PersonFace, whose } from '../kit/marks.tsx';

type Group = ViewOf<'people'>['groups'][number];
type Person = Group['people'][number];

const FIND = 'Name, role, or what they know';

/** The people each group keeps when every word typed is in their name, role, team, or topics; a group with none is left out. */
export function matching(groups: readonly Group[], typed: string): Group[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...groups];
  const fits = (x: Person): boolean => {
    const all = [x.name, x.role, x.team, ...x.ask].filter(Boolean).join('\n').toLowerCase();
    return words.every((w) => all.includes(w));
  };
  return groups.map((g) => ({ ...g, people: g.people.filter(fits) })).filter((g) => g.people.length);
}

function Row({ x }: { readonly x: Person }) {
  return (
    <li>
      <div className="ppl-w">
        <PersonFace who={x.who} size="lg" />
        <div>
          <a href={x.href} {...whose(x.who)}>
            {x.name}
          </a>
          {x.role ? <span>{x.role}</span> : null}
        </div>
      </div>
      {x.line ? <p className="ppl-does">{x.line}</p> : null}
      {x.ask.length ? (
        <ul className="ppl-ask" aria-label={`Ask ${x.name} about`}>
          {x.ask.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : null}
      {x.badges.length ? (
        <div className="ppl-b" data-badges={`of=${encodeURIComponent(x.id)}`}>
          {x.badges.map((b) => (
            <BadgeButton key={b.id} art={b} size={35} mark={b.mark} rare={b.rare} />
          ))}
        </div>
      ) : null}
    </li>
  );
}

export function PeopleView({ view: m }: { readonly view: ViewOf<'people'> }) {
  const [typed, setTyped] = useState('');
  const groups = matching(m.groups, useDeferredValue(typed));
  return (
    <div className="ppl">
      <header>
        <PageTitle>People</PageTitle>
        <label className="ppl-find">
          <Icon name="search" size={14} />
          <input type="search" placeholder={FIND} aria-label="Find someone" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
      </header>
      {groups.map((g) => (
        <section key={g.title ?? ''}>
          {g.title ? (
            <h2>
              {g.title} <span>{g.people.length}</span>
            </h2>
          ) : null}
          <ul className="ppl-rows">
            {g.people.map((x) => (
              <Row key={x.id} x={x} />
            ))}
          </ul>
        </section>
      ))}
      {groups.length ? null : <p className="ppl-none">{m.groups.length ? 'No one here matches that.' : 'No one runs this space or finished work in it in the last 90 days.'}</p>}
    </div>
  );
}
