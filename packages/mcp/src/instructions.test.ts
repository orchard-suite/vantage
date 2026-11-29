import { describe, expect, test } from 'bun:test';
import { agentInstructions, INSTRUCTIONS_LEAD } from './instructions.ts';
import { BUDGET } from './budget.ts';

describe('the connect instructions', () => {
  test('stay inside their budget on a hub and on a laptop, and tell agents to name things only as links (VAN-0005)', () => {
    expect(INSTRUCTIONS_LEAD.length).toBeLessThanOrEqual(BUDGET.standing.instructionsLead);
    expect(agentInstructions().length).toBeLessThanOrEqual(BUDGET.standing.instructions);
    expect(agentInstructions({ laptop: true }).length).toBeLessThanOrEqual(BUDGET.standing.instructions);
    expect(agentInstructions()).toContain('name a thing only as [KEY](url) or [Name](url)');
    expect(agentInstructions()).toContain('never a bare key');
  });
});
