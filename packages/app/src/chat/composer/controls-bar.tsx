// upstream: t3code composer.controls@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
// upstream: t3code apps/web/src/components/chat/ComposerControlsBar.tsx@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * The controls under the box: where the conversation runs, once its
 * person picked a machine of their own (ORC-0077), then the model picker,
 * with how hard it thinks, then the persona picker, then the card that sends
 * the next message to the background, each where its place named it takes
 * it (abilities.ts). The same row shows in the open box's footer
 * and, on a phone, under the folded box. Sprout has no plan mode
 * (VAN-5092), so T3's mode block and the menu that held it have no match.
 */
import { ModelPicker, type ModelPickerProps } from '../model/model-picker.tsx';
import { PersonaPicker, type PersonaPickerProps } from './persona-picker.tsx';
import { canHere, HostPicker, type HostPickerProps } from './host-picker.tsx';
import { BackgroundCard, type BackgroundCardProps } from './background-card.tsx';

export function ComposerControlsBar({ modelPicker, personaPicker, hostPicker, backgroundCard, pickerOpen, onPickerOpenChange, hidden }: {
  readonly modelPicker: ModelPickerProps | undefined;
  /** The persona the conversation follows, beside the model (VAN-5046). */
  readonly personaPicker?: PersonaPickerProps | undefined;
  /** Where the conversation runs (ORC-0077). A place shows only the picks it named: a machine's agent keeps its own model and persona, so its runner names neither. */
  readonly hostPicker?: HostPickerProps | undefined;
  /** The card that sends the next message to the background (ORC-0071 point 6), where the hub allows one. */
  readonly backgroundCard?: BackgroundCardProps | undefined;
  readonly pickerOpen: boolean;
  readonly onPickerOpenChange: (open: boolean) => void;
  /** The row is out of sight, so its menus close. */
  readonly hidden: boolean;
}) {
  const can = canHere(hostPicker);
  return (
    <>
      {hostPicker ? <HostPicker {...hostPicker} hidden={hidden} /> : null}
      {modelPicker && can.includes('model') ? <ModelPicker {...modelPicker} open={pickerOpen && !hidden} onOpenChange={onPickerOpenChange} /> : null}
      {personaPicker && can.includes('persona') ? <PersonaPicker {...personaPicker} hidden={hidden} /> : null}
      {backgroundCard && can.includes('background') ? <BackgroundCard {...backgroundCard} hidden={hidden} /> : null}
    </>
  );
}
