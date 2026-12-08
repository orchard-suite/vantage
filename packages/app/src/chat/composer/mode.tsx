// upstream: t3code composer.mode@e970d685347be2ea6cf8ab5715f292b8d9cbd909
/**
 * How much Sprout does alone. Sprout never asks before a tool call: it
 * holds every act that changes something for the person's Send. So of
 * T3 Code's modes, only plan mode is Sprout's: Sprout plans first, and acts
 * once the person approves the plan.
 */
import type { ConversationMode } from '../../../../hub/src/sprout/contract.ts';
import { Button } from '../ui/button.tsx';
import { ActIcon, PlanIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';

export const conversationModeConfig: Readonly<Record<ConversationMode, { readonly label: string; readonly description: string; readonly icon: typeof PlanIcon }>> = {
  default: { label: 'Act', description: 'Sprout works on what you ask and holds each change for your Send.', icon: ActIcon },
  plan: { label: 'Plan', description: 'Sprout plans first and acts once you approve the plan.', icon: PlanIcon },
};

export const conversationModeOptions = Object.keys(conversationModeConfig) as ConversationMode[];

/** The mode a press of the toggle moves to. */
export function nextConversationMode(mode: ConversationMode): ConversationMode {
  return mode === 'plan' ? 'default' : 'plan';
}

/** The plan toggle in the box's footer: pressed while Sprout plans first. */
/** `shortcut` says whether it answers composer.mode: not while the overflow menu holds it. */
export function ConversationModeToggle({ mode, disabled, shortcut = true, onChange }: { readonly mode: ConversationMode; readonly disabled?: boolean; readonly shortcut?: boolean; readonly onChange: (mode: ConversationMode) => void }) {
  const plan = mode === 'plan';
  const { icon: Glyph } = conversationModeConfig.plan;
  return (
    <SharedTooltipTrigger
      render={<Button size="xs" variant={plan ? 'secondary' : 'ghost-muted'} aria-pressed={plan} disabled={disabled} data-composer-shortcut={shortcut ? 'composer.mode' : undefined} onClick={() => onChange(nextConversationMode(mode))} />}
      label={plan ? `${conversationModeConfig.plan.description} Click to act without a plan.` : `${conversationModeConfig.default.description} Click to plan first.`}
    >
      <Glyph />
      <span data-composer-control-label>{conversationModeConfig.plan.label}</span>
    </SharedTooltipTrigger>
  );
}
