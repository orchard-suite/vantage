/**
 * Where a conversation runs (ORC-0077): in the hub, as Sprout, or on a
 * machine of the person's own, in the agent that machine has and with
 * their own sign-ins, or, where the hub runs one, on the shared host, in a
 * sandbox of its own. The picker lists the machines the person named, read
 * from the hub once per page; with none named there is nothing to pick, so
 * it does not show. A conversation keeps the place it began in: one that
 * runs on a machine says which, and offers no other.
 */
import { useEffect, useState } from 'react';
import { SPROUT_HOSTS_API, type SproutHost, type SproutHosts } from '../../../../hub/src/sprout/contract.ts';
import { get } from '../../lib/api.ts';
import { Button } from '../ui/button.tsx';
import { ChevronDownIcon } from '../ui/icons.tsx';
import { Menu, MenuGroup, MenuGroupLabel, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuRadioItemIndicator, MenuTrigger } from '../ui/menu.tsx';
import { useComposerMenuProps } from './event-scope.ts';

export type ReadHosts = () => Promise<SproutHosts>;

/** Reads the machines the person named. Each page reads again: a machine is here or asleep as of now. */
export const readHosts: ReadHosts = () => get<SproutHosts>(SPROUT_HOSTS_API);

/** The machines the person named, and whether a new chat runs on the shared host; none until read, and when the hub did not answer. */
export function useSproutHosts(read: ReadHosts = readHosts): SproutHosts {
  const [hosts, setHosts] = useState<SproutHosts>({ hosts: [] });
  useEffect(() => {
    let live = true;
    read().then(
      // An answer without the list is no list, as when the hub is older than hosts.
      (l) => live && Array.isArray(l?.hosts) && setHosts({ hosts: l.hosts, ...(l.shared ? { shared: true } : {}) }),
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
  /** A new chat that names no machine runs on the shared host, not in the hub. */
  readonly shared?: boolean | undefined;
  /** The machine the conversation runs on; empty runs in the hub, or on the shared host where `shared` says so. */
  readonly host: string;
  /** The agent the conversation runs in, as its host named it: its template. */
  readonly agent?: string | undefined;
  /** Picks where the new chat runs; absent once the conversation began, which keeps its place. */
  readonly onHost?: ((host: string) => void) | undefined;
}

/** The hub's own name in the list. */
export const IN_THE_HUB = 'Sprout, in Vantage';

/** The shared host's name, as a conversation on it names its host, and as a person reads it. */
const SHARED_HOST = 'sandbox';
const IN_A_SANDBOX = 'In a sandbox of its own';

/** The agents a host names, as a person reads them; one not listed reads as the host named it. */
const AGENTS: Readonly<Record<string, string>> = { 'claude-code': 'Claude Code', 't3-code': 'T3 Code' };

/** How a machine reads in the list and on the picker, with the agent it runs once known. */
export const hostLabel = (machine: string, agent?: string): string => `${machine === SHARED_HOST ? IN_A_SANDBOX : `On ${machine}`}${agent ? `, in ${AGENTS[agent] ?? agent}` : ''}`;

export function HostPicker({ hosts, shared, host, agent, onHost, hidden }: HostPickerProps & { readonly hidden: boolean }) {
  const unnamed = shared ? IN_A_SANDBOX : IN_THE_HUB;
  const [open, setOpen] = useState(false);
  const layer = useComposerMenuProps();
  if (!onHost) {
    return host ? (
      <span className="min-w-0 max-w-64 truncate px-1.5 text-xs text-muted-foreground" data-chat-host={host}>
        {hostLabel(host, agent)}
      </span>
    ) : null;
  }
  if (hosts.length === 0) return null;
  return (
    <Menu open={open && !hidden} onOpenChange={setOpen}>
      <MenuTrigger render={<Button size="xs" variant="ghost-muted" aria-label={`Where it runs: ${host ? hostLabel(host) : unnamed}`} data-chat-host-picker />}>
        <span className="min-w-0 max-w-48 truncate" data-composer-control-label>
          {host ? hostLabel(host) : unnamed}
        </span>
        <ChevronDownIcon className="size-3" />
      </MenuTrigger>
      <MenuPopup align="start" side="top" {...layer}>
        <MenuGroup>
          <MenuGroupLabel>Where it runs</MenuGroupLabel>
          <MenuRadioGroup value={host} onValueChange={(next: unknown) => typeof next === 'string' && next !== host && onHost(next)}>
            <MenuRadioItem value="">
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{unnamed}</span>
                <MenuRadioItemIndicator />
              </span>
            </MenuRadioItem>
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
