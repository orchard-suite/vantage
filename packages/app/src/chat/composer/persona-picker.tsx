/**
 * The persona a conversation follows, picked beside the model (VAN-5046
 * point 7). It lists the personas open to the person, read from the hub
 * once per page. A conversation that names none follows the person's
 * default, else the organization's, and the picker shows that one. With
 * only one persona open there is nothing to pick, so it shows that one
 * alone. Once the conversation's first message went, it keeps its persona,
 * which shows, locked.
 */
import { useEffect, useState } from 'react';
import { SPROUT_PERSONAS_API, type SproutPersonas } from '../../../../hub/src/sprout/contract.ts';
import { get } from '../../lib/api.ts';
import { Button } from '../ui/button.tsx';
import { ChevronDownIcon } from '../ui/icons.tsx';
import { Menu, MenuGroup, MenuGroupLabel, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuRadioItemIndicator, MenuTrigger } from '../ui/menu.tsx';
import { useComposerMenuProps } from './event-scope.ts';
import { SetChip } from './set-chip.tsx';

export type ReadPersonas = () => Promise<SproutPersonas>;

let reading: Promise<SproutPersonas> | undefined;

/** Reads the list, or the one read already under way; a read that fails is tried again by the next page that asks. */
export const readPersonas: ReadPersonas = () => {
  if (!reading) {
    const read = get<SproutPersonas>(SPROUT_PERSONAS_API).catch((error: unknown) => {
      if (reading === read) reading = undefined;
      throw error;
    });
    reading = read;
  }
  return reading;
};

/** The personas open to the person; undefined until read and when the hub did not answer. */
export function useSproutPersonas(read: ReadPersonas = readPersonas): SproutPersonas | undefined {
  const [list, setList] = useState<SproutPersonas>();
  useEffect(() => {
    let live = true;
    read().then(
      // An answer without the list is no list, as when the hub is older than personas.
      (l) => live && Array.isArray(l?.personas) && setList(l),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [read]);
  return list;
}

export interface PersonaPickerProps {
  readonly list: SproutPersonas | undefined;
  /** The persona the conversation names; empty when it names none. */
  readonly persona: string;
  readonly onPersona: (persona: string) => void;
  /** The conversation began following it, and keeps it: it shows, and nothing opens. */
  readonly locked?: boolean;
}

/** The persona shown: the one the conversation names, else the one a new conversation follows. */
export const shownPersona = (list: SproutPersonas | undefined, persona: string): string => persona || list?.follows || '';

export function PersonaPicker({ list, persona, onPersona, locked = false, hidden }: PersonaPickerProps & { readonly hidden: boolean }) {
  const [open, setOpen] = useState(false);
  const layer = useComposerMenuProps();
  const shown = shownPersona(list, persona);
  // A conversation that began on a persona says which; with one persona open there is nothing to pick, so it shows alone.
  if (locked && shown) return <SetChip what="Persona" label={shown} locked />;
  if (!list || list.personas.length === 0 || locked) return null;
  if (list.personas.length === 1) return <SetChip what="Persona" label={shown || list.personas[0]!} locked={false} />;
  return (
    <Menu open={open && !hidden} onOpenChange={setOpen}>
      <MenuTrigger render={<Button size="xs" variant="ghost-muted" aria-label={`Persona: ${shown || 'none'}`} data-chat-persona-picker />}>
        <span className="min-w-0 max-w-40 truncate" data-composer-control-label>
          {shown || 'No persona'}
        </span>
        <ChevronDownIcon className="size-3" />
      </MenuTrigger>
      <MenuPopup align="start" side="top" {...layer}>
        <MenuGroup>
          <MenuGroupLabel>Persona</MenuGroupLabel>
          <MenuRadioGroup value={shown} onValueChange={(next: unknown) => typeof next === 'string' && next !== shown && onPersona(next)}>
            {list.personas.map((name) => (
              <MenuRadioItem key={name} value={name}>
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <MenuRadioItemIndicator />
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}
