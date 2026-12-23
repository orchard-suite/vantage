// upstream: t3code composer.controls@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
// upstream: t3code apps/web/src/components/chat/ComposerControlsBar.tsx@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * The controls under the box: where the conversation runs, once its
 * person picked a machine of their own (ORC-0077), then the model picker,
 * with how hard it thinks, then the persona picker, each where its place
 * takes it (place-picks.ts). The same row shows in the open box's footer
 * and, on a phone, under the folded box. Sprout has no plan mode
 * (VAN-5092), so T3's mode block and the menu that held it have no match.
 */
import { placePicks } from '../../../../hub/src/sprout/place-picks.ts';
import { ModelPicker, type ModelPickerProps } from '../model/model-picker.tsx';
import { PersonaPicker, type PersonaPickerProps } from './persona-picker.tsx';
import { HostPicker, type HostPickerProps } from './host-picker.tsx';

export function ComposerControlsBar({ modelPicker, personaPicker, hostPicker, pickerOpen, onPickerOpenChange, hidden }: {
  readonly modelPicker: ModelPickerProps | undefined;
  /** The persona the conversation follows, beside the model (VAN-5046). */
  readonly personaPicker?: PersonaPickerProps | undefined;
  /** Where the conversation runs (ORC-0077). A place shows only the picks it takes: on a machine of the person's own, the model and the persona are that machine's agent's, so neither shows. */
  readonly hostPicker?: HostPickerProps | undefined;
  readonly pickerOpen: boolean;
  readonly onPickerOpenChange: (open: boolean) => void;
  /** The row is out of sight, so its menus close. */
  readonly hidden: boolean;
}) {
  const takes = placePicks(hostPicker?.host);
  return (
    <>
      {hostPicker ? <HostPicker {...hostPicker} hidden={hidden} /> : null}
      {modelPicker && takes.model ? <ModelPicker {...modelPicker} open={pickerOpen && !hidden} onOpenChange={onPickerOpenChange} /> : null}
      {personaPicker && takes.persona ? <PersonaPicker {...personaPicker} hidden={hidden} /> : null}
    </>
  );
}
