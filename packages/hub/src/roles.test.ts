import { describe, expect, test } from 'bun:test';
import { can, changesPerson, grants, opensHub, overrides, ROOMS, type Room, type SystemRole } from './roles.ts';

const as = (system?: SystemRole) => (system ? { system } : {});
const ACTS_ONLY_PLATFORM: readonly Room[] = ['sprout', 'keys'];

describe('the roles table (VAN-2034)', () => {
  test('a System reader reads every room and acts in none', () => {
    for (const room of ROOMS) expect([room, can(as('reader'), room, 'read'), can(as('reader'), room, 'act')]).toEqual([room, true, false]);
  });

  test('a System admin acts in every room but Sprout and Keys, which it reads', () => {
    for (const room of ROOMS) expect([room, can(as('admin'), room, 'read'), can(as('admin'), room, 'act')]).toEqual([room, true, !ACTS_ONLY_PLATFORM.includes(room)]);
  });

  test('a Platform admin acts in every room, and only it overrides content', () => {
    for (const room of ROOMS) expect([room, can(as('platform'), room, 'act')]).toEqual([room, true]);
    expect([overrides(as('platform')), overrides(as('admin')), overrides(as('reader')), overrides(as())]).toEqual([true, false, false, false]);
  });

  test('no system role opens no room, and an org reader holds none', () => {
    for (const room of ROOMS) expect(can({}, room, 'read')).toBe(false);
    expect([opensHub(as()), opensHub(as('reader'))]).toEqual([false, true]);
  });

  test('a Platform admin viewing as someone reads and never acts', () => {
    expect([can({ system: 'platform', viewAs: { by: 'u1' } }, 'people', 'read'), can({ system: 'platform', viewAs: { by: 'u1' } }, 'people', 'act')]).toEqual([true, false]);
  });

  test('each role grants only the roles below its own; a System admin never changes one at or above it', () => {
    expect(grants(as('platform'))).toEqual({ system: ['reader', 'admin', 'platform'], reader: true });
    expect(grants(as('admin'))).toEqual({ system: ['reader'], reader: false });
    expect(grants(as('reader'))).toEqual({ system: [], reader: false });
    expect([changesPerson(as('admin'), null), changesPerson(as('admin'), 'reader'), changesPerson(as('admin'), 'admin'), changesPerson(as('admin'), 'platform')]).toEqual([true, true, false, false]);
    expect([changesPerson(as('platform'), 'platform'), changesPerson(as('reader'), null)]).toEqual([true, false]);
  });
});
