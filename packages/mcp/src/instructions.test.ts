import { describe, expect, test } from 'bun:test';
import { agentInstructions, INSTRUCTIONS_LEAD } from './instructions.ts';
import { BUDGET } from './budget.ts';

describe('the connect instructions', () => {
  test('stay inside their budget on a hub and on a laptop, and tell agents to name things only as links (VAN-0005)', () => {
    expect(INSTRUCTIONS_LEAD.length).toBeLessThanOrEqual(BUDGET.standing.instructionsLead);
    expect(agentInstructions().length).toBeLessThanOrEqual(BUDGET.standing.instructions);
    expect(agentInstructions({ laptop: true }).length).toBeLessThanOrEqual(BUDGET.standing.instructions);
    expect(agentInstructions()).toContain('name a thing only as [KEY (Title)](url) or [Name](url)');
    expect(agentInstructions()).toContain('never a key without its title');
    // VAN-3066: no blind rewrites, leases, and one worktree per session, for every agent.
    expect(agentInstructions()).toContain('merges from the version you last read whole');
    expect(agentInstructions()).toContain('vantage_lease');
    expect(agentInstructions()).toContain("Edit code only in your own session's worktree and land from it");
    // VAN-3182: asked what stands before an item, an agent reads its path, not a forecast date.
    expect(agentInstructions()).toContain('KEY#path');
  });
});
