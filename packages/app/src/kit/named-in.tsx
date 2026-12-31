/** What names a thing (VANW-267): each page, item, record, and journal passage by its title, with what it is a part of and its space. */
import type { NamedList } from '../../../hub/src/identity/linked.ts';
import type { NamedIn as Named } from '../../../hub/src/identity/open-sources.ts';
import { Icon, type IconName } from './icon.tsx';

const KIND: Readonly<Record<Named['kind'], IconName>> = { page: 'page', diagram: 'diagram', record: 'record', item: 'check', day: 'book' };

export const NamedIn = ({ list }: { readonly list: NamedList }) => (
  <ul className="nm">
    {list.in.map((x) => (
      <li key={`${x.url} ${x.title}`}>
        <Icon name={KIND[x.kind]} size={14} />
        <div>
          <a href={x.url}>{x.title}</a>
          <span>{x.part ? `${x.part}, ${x.space}` : x.space}</span>
        </div>
      </li>
    ))}
    {list.more ? <li className="nm-more">And {list.more} more</li> : null}
  </ul>
);
