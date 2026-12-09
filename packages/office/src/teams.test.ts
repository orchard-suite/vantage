/** The Teams app is written for one hub, and opens Sprout's tab as a personal app (VAN-5030 point 4). */
import { describe, expect, test } from 'bun:test';
import { addinId } from './manifest.ts';
import { teamsAppId, teamsManifest } from './teams.ts';

describe('the Teams manifest', () => {
  test("names the hub's tab, its domain, and an id of its own", () => {
    const m = teamsManifest('https://hub.example.com/somewhere', '5.83.0-rc.1', '#151514');
    expect(m.staticTabs).toEqual([{ entityId: 'sprout', name: 'Sprout', contentUrl: 'https://hub.example.com/teams/tab', websiteUrl: 'https://hub.example.com', scopes: ['personal'] }]);
    expect(m.validDomains).toEqual(['hub.example.com']);
    expect(m.version).toBe('5.83.0');
    expect(m.id).toBe(teamsAppId('https://hub.example.com'));
    expect(m.id).not.toBe(addinId('https://hub.example.com'));
    expect(m.description.short.length).toBeLessThanOrEqual(80);
    expect(m.name.full.length).toBeLessThanOrEqual(100);
  });
});
