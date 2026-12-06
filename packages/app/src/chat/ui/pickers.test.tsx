import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { page, settle } from '../testing/page.ts';
import { Combobox, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxPopup } from './combobox.tsx';
import { Dialog } from './dialog.tsx';
import { WizardFooter, WizardHeader, WizardPanel, WizardPopup, WizardSteps } from './wizard.tsx';

withDom();

const MODELS = ['Harbor Large', 'Harbor Small', 'Quay Fast'];

function ModelPicker({ onPick }: { onPick: (model: string | null) => void }) {
  return (
    <Combobox items={MODELS} onValueChange={onPick}>
      <ComboboxInput aria-label="Model" placeholder="Pick a model" />
      <ComboboxPopup>
        <ComboboxEmpty>No model matches.</ComboboxEmpty>
        <ComboboxList>
          {(model: string) => (
            <ComboboxItem key={model} value={model}>
              {model}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}

const rows = (): string[] => page().queryAllByRole('option').map((row) => row.textContent ?? '');

/** Presses a field the way a mouse does, then types into it as a keyboard would. */
const press = (field: HTMLElement): void => {
  fireEvent.mouseDown(field);
  fireEvent.click(field);
};
const type = (field: HTMLElement, text: string): void => {
  fireEvent.input(field, { target: { value: text }, inputType: 'insertText' });
};

describe('a combobox', () => {
  test('typing filters the rows, and a click picks one', async () => {
    const picked: (string | null)[] = [];
    render(<ModelPicker onPick={(model) => picked.push(model)} />);
    const field = page().getByRole('combobox', { name: 'Model' });
    press(field);
    await settle();
    expect(rows()).toEqual(MODELS);

    type(field, 'harbor');
    await settle();
    expect(rows()).toEqual(['Harbor Large', 'Harbor Small']);

    fireEvent.click(page().getByRole('option', { name: 'Harbor Small' }));
    await settle();
    expect(picked).toEqual(['Harbor Small']);
    expect((field as HTMLInputElement).value).toBe('Harbor Small');
  });

  test('a filter no row passes says so', async () => {
    render(<ModelPicker onPick={() => {}} />);
    const field = page().getByRole('combobox', { name: 'Model' });
    press(field);
    type(field, 'zzz');
    await settle();
    expect(rows()).toEqual([]);
    expect(page().queryByText('No model matches.')).not.toBeNull();
  });
});

function Setup() {
  const [step, setStep] = useState(1);
  return (
    <Dialog open>
      <WizardPopup>
        <WizardHeader title="Link a machine" description="Three steps." />
        <WizardSteps steps={['Name', 'Sign in', 'Confirm']} currentStep={step} summaries={['quay-01', null, null]} isStepDisabled={(index) => index > step} onStepChange={setStep} />
        <WizardPanel>{step === 0 ? 'Name it' : 'Sign in to it'}</WizardPanel>
        <WizardFooter>
          <button type="button">Next</button>
        </WizardFooter>
      </WizardPopup>
    </Dialog>
  );
}

describe('a wizard', () => {
  test('says where a person is, what an earlier step settled, and lets them go back but not ahead', async () => {
    render(<Setup />);
    await settle();
    const steps = page().getByRole('list', { name: 'Setup progress' });
    const [name, signIn, confirm] = [...steps.querySelectorAll('button')] as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
    expect(name.getAttribute('aria-label')).toBe('Name, step 1, quay-01');
    expect(signIn.getAttribute('aria-current')).toBe('step');
    expect(confirm.disabled).toBe(true);
    expect(page().queryByText('Sign in to it')).not.toBeNull();

    fireEvent.click(name);
    await settle();
    expect(name.getAttribute('aria-current')).toBe('step');
    expect(page().queryByText('Name it')).not.toBeNull();
  });
});
