/**
 * The voice a draft is in and why, over what will go (VAN-5097), with
 * Change: a menu of the other voices. A pick places the reader who settled
 * it and asks Sprout to write the draft again, so the card it is on closes.
 */
import { useState } from 'react';
import type { VoiceLine as Line } from '../../../../hub/src/sprout/contract.ts';
import { SproutFace } from '../../frame/sprout-face.tsx';
import { Button } from '../ui/button.tsx';
import { Menu, MenuGroup, MenuGroupLabel, MenuItem, MenuPopup, MenuTrigger } from '../ui/menu.tsx';
import { useAgentName } from '../state/agent-name.ts';

export function VoiceLine({ line, onChange }: { readonly line: Line; readonly onChange?: ((to: string) => Promise<unknown>) | undefined }) {
  const agent = useAgentName();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const pick = (to: string): void => {
    if (!onChange) return;
    setBusy(true);
    setRefused(null);
    onChange(to)
      .catch((e: unknown) => setRefused(e instanceof Error && e.message ? e.message : 'That did not work.'))
      .finally(() => setBusy(false));
  };
  return (
    <div className="mt-2 grid gap-1.5">
      <div className="flex items-center gap-2 rounded-m bg-ok-bg px-2.5 py-1.75 text-ok-ink text-s">
        <SproutFace state="resting" size={16} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <b className="font-semibold">{line.kind === 'team' ? `${line.name}'s voice.` : `${line.name} voice.`}</b> {line.why}
        </span>
        {onChange && line.others.length ? (
          <Menu>
            <MenuTrigger render={<Button size="sm" variant="outline" disabled={busy} />}>{busy ? 'Changing' : 'Change'}</MenuTrigger>
            <MenuPopup align="end">
              <MenuGroup>
                <MenuGroupLabel>Write it again in</MenuGroupLabel>
                {line.others.map((o) => (
                  <MenuItem key={o.id} onClick={() => pick(o.id)}>
                    {line.kind === 'team' ? `${o.name}'s voice` : `${o.name} voice`}
                  </MenuItem>
                ))}
              </MenuGroup>
            </MenuPopup>
          </Menu>
        ) : null}
      </div>
      {line.kind === 'person' && line.who && onChange ? <p className="m-0 px-0.5 text-muted text-xs">A change teaches {agent} where {line.who} belongs.</p> : null}
      {refused !== null ? (
        <p className="m-0 text-bad-ink text-s" role="alert">
          {refused}
        </p>
      ) : null}
    </div>
  );
}
