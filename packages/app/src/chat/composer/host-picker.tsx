/**
 * Where a conversation runs (ORC-0077): as Sprout, the assistant every
 * person has, where the hub puts it; on a machine of the person's own, in
 * the agent that machine has and with their own sign-ins; or as an agent
 * template the person holds (point 13). The picker lists the templates
 * and machines, read from the hub once per page; with neither there is
 * nothing to pick, so it does not show. The box names a place only when
 * the person picked a machine of their own: Sprout's own place is never
 * named. A conversation keeps the place it began in: one on a machine
 * says which, and offers no other.
 */
import { useEffect, useState } from 'react';
import { SPROUT_HOSTS_API, type SproutHost, type SproutHosts, type SproutPlace, type SproutTemplate } from '../../../../hub/src/sprout/contract.ts';
import { HUB_PLACE, placeCan, SHARED_PLACE, type Ability } from '../../../../hub/src/sprout/abilities.ts';
import { get } from '../../lib/api.ts';
import { Button } from '../ui/button.tsx';
import { ChevronDownIcon } from '../ui/icons.tsx';
import { Menu, MenuGroup, MenuGroupLabel, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuRadioItemIndicator, MenuTrigger } from '../ui/menu.tsx';
import { useComposerMenuProps } from './event-scope.ts';

export type ReadHosts = () => Promise<SproutHosts>;

/** Reads the machines the person named. Each page reads again: a machine is here or asleep as of now. */
export const readHosts: ReadHosts = () => get<SproutHosts>(SPROUT_HOSTS_API);

/** The machines the person named, and the templates they hold; none until read, and when the hub did not answer. */
export function useSproutHosts(read: ReadHosts = readHosts): SproutHosts {
  const [hosts, setHosts] = useState<SproutHosts>({ hosts: [] });
  useEffect(() => {
    let live = true;
    read().then(
      // An answer without the list is no list, as when the hub is older than hosts.
      (l) => live && Array.isArray(l?.hosts) && setHosts({ hosts: l.hosts, ...(Array.isArray(l.templates) ? { templates: l.templates } : {}), ...(typeof l.says === 'string' ? { says: l.says } : {}), ...(Array.isArray(l.shared?.can) ? { shared: l.shared } : {}), ...(typeof l.default?.host === 'string' && l.default.host ? { default: l.default } : {}), ...(typeof l.background?.usd === 'number' && typeof l.background.steps === 'number' ? { background: l.background } : {}) }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [read]);
  return hosts;
}

export interface HostPickerProps {
  readonly hosts: readonly SproutHost[];
  /** The templates the person holds, which run on the shared host. */
  readonly templates?: readonly SproutTemplate[] | undefined;
  /** Why no template is listed, when the catalog did not answer. */
  readonly says?: string | undefined;
  /** What a conversation on the shared host can do, as it named it. */
  readonly shared?: { readonly can: readonly Ability[] } | undefined;
  /** The machine the conversation runs on, or the shared host; empty runs in the hub. */
  readonly host: string;
  /** Where a new chat runs when it names no place, when that is not the hub: the hub is then no place to pick. */
  readonly standing?: SproutPlace | undefined;
  /** The agent the conversation runs in, as its host named it: its template. */
  readonly agent?: string | undefined;
  /** Picks where the new chat runs; absent once the conversation began, which keeps its place. */
  readonly onHost?: ((place: SproutPlace) => void) | undefined;
}

/** What the conversation's place can do, as the place named it: with no picker, it runs in the hub. */
export const canHere = (picker: HostPickerProps | undefined): readonly Ability[] => (picker ? placeCan(picker, picker.host) : HUB_PLACE);

/** Sprout's own entry in the list, wherever the hub runs it. */
export const SPROUT = 'Sprout';

/** The shared host's name, as a conversation on it names its host. */
const SHARED_HOST = SHARED_PLACE;
/** A template's value in the list: no machine may take the shared host's name, so none reads as one. */
const TEMPLATE_AT = `${SHARED_HOST}/`;

/** The agents a host names, as a person reads them; one not listed reads as the host named it. */
const AGENTS: Readonly<Record<string, string>> = { 'claude-code': 'Claude Code', 't3-code': 'T3 Code' };

/** How a machine reads in the list and on the picker, with the agent it runs once known. */
export const hostLabel = (machine: string, agent?: string): string => (machine === SHARED_HOST ? SPROUT : `On ${machine}${agent ? `, in ${AGENTS[agent] ?? agent}` : ''}`);

/** How a template reads in the list and on the picker. */
const templateLabel = (t: SproutTemplate): string => t.title;

export function HostPicker({ hosts, templates = [], says, host, agent, standing, onHost, hidden }: HostPickerProps & { readonly hidden: boolean }) {
  const [open, setOpen] = useState(false);
  const layer = useComposerMenuProps();
  if (!onHost) {
    return host && host !== SHARED_HOST ? (
      <span className="min-w-0 max-w-64 truncate px-1.5 text-xs text-muted-foreground" data-chat-host={host}>
        {hostLabel(host, agent)}
      </span>
    ) : null;
  }
  if (hosts.length === 0 && templates.length === 0 && !says) return null;
  const picked = host === SHARED_HOST ? templates.find((t) => t.name === agent) : undefined;
  const shown = picked ? templateLabel(picked) : host ? hostLabel(host) : SPROUT;
  const value = host === SHARED_HOST ? `${TEMPLATE_AT}${agent ?? ''}` : host;
  const pick = (next: string): void => onHost(next.startsWith(TEMPLATE_AT) ? { host: SHARED_HOST, template: next.slice(TEMPLATE_AT.length) } : { host: next });
  return (
    <Menu open={open && !hidden} onOpenChange={setOpen}>
      <MenuTrigger render={<Button size="xs" variant="ghost-muted" aria-label={`Where it runs: ${shown}`} data-chat-host-picker />}>
        <span className="min-w-0 max-w-48 truncate" data-composer-control-label>
          {shown}
        </span>
        <ChevronDownIcon className="size-3" />
      </MenuTrigger>
      <MenuPopup align="start" side="top" {...layer}>
        <MenuGroup>
          <MenuGroupLabel>Where it runs</MenuGroupLabel>
          {says ? <p className="max-w-64 px-2 pb-1 text-xs text-muted-foreground">{says}</p> : null}
          <MenuRadioGroup value={value} onValueChange={(next: unknown) => typeof next === 'string' && next !== value && pick(next)}>
            {standing ? null : (
              <MenuRadioItem value="">
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{SPROUT}</span>
                  <MenuRadioItemIndicator />
                </span>
              </MenuRadioItem>
            )}
            {templates.map((t) => (
              <MenuRadioItem key={t.name} value={`${TEMPLATE_AT}${t.name}`}>
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{templateLabel(t)}</span>
                  <MenuRadioItemIndicator />
                </span>
              </MenuRadioItem>
            ))}
            {hosts.map((h) => (
              <MenuRadioItem key={h.machine} value={h.machine}>
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">
                    {hostLabel(h.machine, h.agent)}
                    {h.here ? '' : ' (asleep or offline)'}
                  </span>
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
