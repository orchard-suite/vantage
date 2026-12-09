/** The add-in's manifest is written for one hub, and opens Sprout's pane in Word and PowerPoint (VAN-5030 point 4). */
import { describe, expect, test } from 'bun:test';
import { addinId, officeManifest } from './manifest.ts';

describe('the Office manifest', () => {
  test("names the hub's pane, its domain, Word and PowerPoint, and an id of its own", () => {
    const m = officeManifest('https://hub.example.com/somewhere', '5.83.0');
    expect(m).toContain('<SourceLocation DefaultValue="https://hub.example.com/office/pane"/>');
    expect(m).toContain('<AppDomain>https://hub.example.com</AppDomain>');
    expect(m).toContain('<Host Name="Document"/>');
    expect(m).toContain('<Host Name="Presentation"/>');
    expect(m).toContain('<Version>5.83.0.0</Version>');
    expect(m).toContain(`<Id>${addinId('https://hub.example.com')}</Id>`);
  });

  test('one hub keeps its id, and two hubs never share one', () => {
    const id = addinId('https://hub.example.com');
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(addinId('https://hub.example.com/x')).toBe(id);
    expect(addinId('https://other.example.com')).not.toBe(id);
  });
});
