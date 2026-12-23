// upstream: t3code composer.controls@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
// upstream: t3code apps/web/src/components/chat/ComposerControlsBar.tsx@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * The controls under the box: where the conversation runs, once its
 * person picked a machine of their own (ORC-0077), then the model picker,
 * with how hard it thinks, then the persona picker, each where its place
 * takes it (place-picks.ts), then the plan mode block, then a menu that holds the block once the row is too narrow for
 * it. The same row shows in the open box's footer and, on a phone, under
 * the folded box. Sprout's one mode is plan mode, so its block always
 * shows; T3's permissions chip, which hides at the default, has no match.
 */
import type { ConversationMode } from '../../../../hub/src/sprout/contract.ts';
import { placePicks } from '../../../../hub/src/sprout/place-picks.ts';
import { ModelPicker, type ModelPickerProps } from '../model/model-picker.tsx';
import { PersonaPicker, type PersonaPickerProps } from './persona-picker.tsx';
import { HostPicker, type HostPickerProps } from './host-picker.tsx';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { EllipsisIcon } from '../ui/icons.tsx';
import { Menu, MenuCheckboxItem, MenuPopup, MenuTrigger } from '../ui/menu.tsx';
import { resolveComposerControlsOwnership } from './controls-ownership.ts';
import { useComposerMenuProps } from './event-scope.ts';
import { ConversationModeToggle, conversationModeConfig, nextConversationMode } from './mode.tsx';
import { useComposerMenuState } from './use-menu-state.ts';

/** The overflow menu: the plan mode block, once the row moved it here. */
function CompactComposerControlsMenu({ mode, hidden, onMode }: { readonly mode: ConversationMode; readonly hidden: boolean; readonly onMode: (mode: ConversationMode) => void }) {
  const [open, setOpen] = useComposerMenuState(hidden);
  const layer = useComposerMenuProps();
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger render={<Button size="icon-xs" variant="ghost-muted" aria-label="More composer controls" data-composer-shortcut={hidden ? undefined : 'composer.mode'} />}>
        <EllipsisIcon />
      </MenuTrigger>
      <MenuPopup align="start" {...layer}>
        <MenuCheckboxItem checked={mode === 'plan'} onCheckedChange={() => onMode(nextConversationMode(mode))}>
          {conversationModeConfig.plan.label}
        </MenuCheckboxItem>
      </MenuPopup>
    </Menu>
  );
}

export function ComposerControlsBar({ modelPicker, personaPicker, hostPicker, pickerOpen, onPickerOpenChange, mode, onMode, collapsed, hidden, measuredHiddenBlockCount, iconOnlyBlockCount }: {
  readonly modelPicker: ModelPickerProps | undefined;
  /** The persona the conversation follows, beside the model (VAN-5046). */
  readonly personaPicker?: PersonaPickerProps | undefined;
  /** Where the conversation runs (ORC-0077). A place shows only the picks it takes: on a machine of the person's own, the model, the persona, and the mode are that machine's agent's, so none shows. */
  readonly hostPicker?: HostPickerProps | undefined;
  readonly pickerOpen: boolean;
  readonly onPickerOpenChange: (open: boolean) => void;
  readonly mode: ConversationMode;
  readonly onMode: (mode: ConversationMode) => void;
  /** The row under the folded box on a phone. */
  readonly collapsed: boolean;
  /** The row is out of sight, so its menus close. */
  readonly hidden: boolean;
  readonly measuredHiddenBlockCount: number;
  readonly iconOnlyBlockCount: number;
}) {
  const { hiddenBlockCount, hiddenBlockIds, overflowShowsPermissions } = resolveComposerControlsOwnership({ matchesDefault: false, collapsed, measuredHiddenBlockCount });
  const takes = placePicks(hostPicker?.host);
  // Plan mode is the hub's own: a host runs none.
  const hosted = !!hostPicker?.host;
  const blocks = hosted ? [] : [{ id: 'mode', content: <ConversationModeToggle mode={mode} onChange={onMode} shortcut={!overflowShowsPermissions} /> }];
  return (
    <>
      {hostPicker ? <HostPicker {...hostPicker} hidden={hidden} /> : null}
      {modelPicker && takes.model ? <ModelPicker {...modelPicker} open={pickerOpen && !hidden} onOpenChange={onPickerOpenChange} /> : null}
      {personaPicker && takes.persona ? <PersonaPicker {...personaPicker} hidden={hidden} /> : null}
      {blocks.map((block, index) => {
        const blockHidden = index >= blocks.length - hiddenBlockCount;
        const iconOnly = index >= blocks.length - iconOnlyBlockCount;
        return (
          <div
            key={block.id}
            data-resting-block={block.id}
            data-composer-block-icon-only={iconOnly ? 'true' : 'false'}
            aria-hidden={blockHidden || undefined}
            inert={blockHidden || undefined}
            className={cn(
              'flex w-max min-w-max shrink-0 items-center gap-1',
              blockHidden && 'pointer-events-none invisible absolute',
              iconOnly && '[&_[data-composer-control-label]]:pointer-events-none [&_[data-composer-control-label]]:invisible [&_[data-composer-control-label]]:absolute [&_[data-composer-control-label]]:w-max',
            )}
          >
            {block.content}
          </div>
        );
      })}
      <div data-resting-controls-overflow aria-hidden={hosted || hiddenBlockIds.length === 0 || undefined} inert={hosted || hiddenBlockIds.length === 0 || undefined} className={cn('min-w-0 shrink-0', (hosted || hiddenBlockIds.length === 0) && 'pointer-events-none invisible absolute')}>
        <CompactComposerControlsMenu mode={mode} hidden={hidden || hosted || hiddenBlockIds.length === 0} onMode={onMode} />
      </div>
    </>
  );
}
