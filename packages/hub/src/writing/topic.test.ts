import { describe, expect, test } from 'bun:test';
import { guidePart, guideText } from '@vantage/mcp';
import { DEFAULT_TOPIC, guideWith, writingTopic } from './topic.ts';
import { DEFAULT_WRITING, WritingSchema } from './settings.ts';

describe('the writing topic is drawn from the rules (VAN-3150)', () => {
  test('the guide on disk holds the topic as the defaults draw it', () => {
    expect(guidePart('writing-an-item', 'direct')?.trimEnd()).toBe(DEFAULT_TOPIC);
  });

  test("a hub answers the guide with the organization's own rules, and the rest of it as it stands", () => {
    const w = WritingSchema.parse({ limits: { title: 50 }, sections: { agent: 'Details' }, rules: ['Say what the store sees.'], examples: [] });
    const guide = guideWith(guideText(), w);
    const topic = guide.slice(guide.indexOf('### Writing an item'));
    expect(topic.startsWith(writingTopic(w))).toBe(true);
    expect(topic).toContain('- A title is at most 50 characters,');
    expect(topic).toContain('## Details');
    expect(topic).not.toContain('**Examples.**');
    expect(guide.replace(writingTopic(w), DEFAULT_TOPIC)).toBe(guideText());
  });

  test('the defaults leave the guide as it is', () => {
    expect(guideWith(guideText(), DEFAULT_WRITING)).toBe(guideText());
  });
});
