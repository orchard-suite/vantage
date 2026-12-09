import { describe, expect, test } from 'bun:test';
import { landerCredential } from './sprout-eval.ts';

describe("the landing's Sprout evals", () => {
  test("take the lander's Claude token, else its API key, as a hub takes one, and nothing when it has neither", () => {
    expect(landerCredential({ CLAUDE_CODE_OAUTH_TOKEN: 'tok' }, '/nowhere')).toEqual({ AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'tok' });
    expect(landerCredential({ ANTHROPIC_API_KEY: 'key' }, '/nowhere')).toMatchObject({ AI_KEY_KIND: 'key', AI_API_KEY: 'key' });
    expect(landerCredential({}, '/nowhere')).toBeUndefined();
  });
});
