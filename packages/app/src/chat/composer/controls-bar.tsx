// upstream: t3code composer.controls@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
// upstream: t3code apps/web/src/components/chat/ComposerControlsBar.tsx@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * The controls in the box: the persona picker, then the model picker, with
 * how hard it thinks, last, beside the send button. Each shows where its
 * place named it takes it (abilities.ts). Where the conversation runs is on
 * the line under the box (runs-on.tsx). The same row shows in the open box's
 * footer and, on a phone, under the folded box. Sprout has no plan mode
 * (VAN-5092), so T3's mode block and the menu that held it have no match.
 */
import { ModelPicker, type ModelPickerProps } from '../model/model-picker.tsx';
import { PersonaPicker, type PersonaPickerProps } from './persona-picker.tsx';
import { canHere, modelLocked, type RunsOnProps } from './runs-on.tsx';

export function ComposerControlsBar({ modelPicker, personaPicker, runsOn, pickerOpen, onPickerOpenChange, hidden }: {
  readonly modelPicker: ModelPickerProps | undefined;
  /** The persona the conversation follows, beside the model (VAN-5046). */
  readonly personaPicker?: PersonaPickerProps | undefined;
  /** Where the conversation runs (ORC-0077). A place shows only the picks it named: a machine's agent keeps its own persona, so its runner names none. */
  readonly runsOn?: RunsOnProps | undefined;
  readonly pickerOpen: boolean;
  readonly onPickerOpenChange: (open: boolean) => void;
  /** The row is out of sight, so its menus close. */
  readonly hidden: boolean;
}) {
  const can = canHere(runsOn);
  return (
    <>
      {personaPicker && can.includes('persona') ? <PersonaPicker {...personaPicker} hidden={hidden} /> : null}
      {modelPicker && can.includes('model') ? <ModelPicker {...modelPicker} locked={modelLocked(runsOn, modelPicker.locked)} open={pickerOpen && !hidden} onOpenChange={onPickerOpenChange} /> : null}
    </>
  );
}
