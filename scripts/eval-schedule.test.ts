/** The eval run's schedule asks each hour whether a run of main is due (VAN-5061). */
import { describe, expect, test } from 'bun:test';
import { EVERY_SECONDS, LABEL, plist } from './eval-schedule.ts';

describe('the eval schedule', () => {
  const text = plist('/src/a & b', '/opt/bun', '/opt/bin:/usr/bin', '/home/x/.cache/vantage/eval-run');

  test('asks for a run of main from the checkout, each hour', () => {
    expect(text).toContain(`<key>Label</key><string>${LABEL}</string>`);
    expect(text).toContain('<array><string>/opt/bun</string><string>/src/a &amp; b/scripts/eval-run.ts</string><string>--main</string></array>');
    expect(text).toContain('<key>WorkingDirectory</key><string>/src/a &amp; b</string>');
    expect(text).toContain(`<key>StartInterval</key><integer>${EVERY_SECONDS}</integer>`);
  });

  test('lets the run outlive the job, with the tools the installing shell found', () => {
    expect(text).toContain('<key>AbandonProcessGroup</key><true/>');
    expect(text).toContain('<key>PATH</key><string>/opt/bin:/usr/bin</string>');
    expect(text).toContain('<string>/home/x/.cache/vantage/eval-run/logs/schedule.log</string>');
  });
});
