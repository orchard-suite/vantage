/** What a new page starts from (VAN-3046): a blank page, a template a space published to this one, or one Vantage ships. */
import { useEffect, useState } from 'react';
import type { OfferedTemplate } from '../../../hub/src/documents/page-templates.ts';
import { MenuButton } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { get } from '../lib/api.ts';

/** The templates a page of a space may start from; none until the hub answers, or for no space. */
export function useTemplates(space: string): readonly OfferedTemplate[] {
  const [held, setHeld] = useState<{ readonly space: string; readonly list: readonly OfferedTemplate[] }>();
  useEffect(() => {
    if (!space) return;
    let gone = false;
    get<{ templates: OfferedTemplate[] }>(`/api/v1/workspaces/${encodeURIComponent(space)}/page-templates`).then(
      (r) => gone || setHeld({ space, list: r.templates }),
      // A blank page can still be made.
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [space]);
  return held?.space === space ? held.list : [];
}

export function StartFrom({ templates, at, onPick }: { readonly templates: readonly OfferedTemplate[]; readonly at: OfferedTemplate | undefined; readonly onPick: (ref: string) => void }) {
  if (!templates.length) return null;
  return (
    <div className="who">
      <div className="who-h">
        <b>Start from</b>
        <MenuButton
          label="Template"
          ariaLabel="Start from"
          align="left"
          current={at?.title ?? 'A blank page'}
          items={[{ label: 'A blank page', value: '', checked: !at, icon: 'page' as const }, ...templates.map((t) => ({ label: t.from ? `${t.title}, from ${t.from.name}` : t.title, value: t.ref, checked: t === at, lead: <Icon name="page" size={14} /> }))]}
          onPick={onPick}
        />
      </div>
      <p className="f-hint">{at ? `${at.line}. It starts with ${at.sections.length} sections: ${at.sections.map((s) => s.heading).join(', ')}.` : 'A template gives the page its sections and says what goes in each.'}</p>
    </div>
  );
}
