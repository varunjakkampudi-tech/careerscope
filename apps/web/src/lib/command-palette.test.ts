import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { filterCommands, isPaletteShortcut, nextPaletteIndex } from './command-palette';

const commands = [
  { href: '/dashboard', label: 'Dashboard', keywords: 'home overview' },
  { href: '/jobs', label: 'Jobs', keywords: 'search roles' },
  { href: '/saved', label: 'Saved', keywords: 'bookmark jobs' },
];
describe('command palette', () => {
  it('ranks label prefix before keyword matches', () => {
    assert.deepEqual(
      filterCommands(commands, 'job').map((c) => c.href),
      ['/jobs', '/saved'],
    );
    assert.equal(filterCommands(commands, '').length, 3);
    assert.equal(filterCommands(commands, 'zzz').length, 0);
  });
  it('wraps arrow navigation', () => {
    assert.equal(nextPaletteIndex(2, 1, 3), 0);
    assert.equal(nextPaletteIndex(0, -1, 3), 2);
    assert.equal(nextPaletteIndex(0, 1, 0), 0);
  });
  it('recognises Ctrl/Cmd+K only', () => {
    assert.equal(
      isPaletteShortcut({ key: 'k', ctrlKey: true, metaKey: false, altKey: false }),
      true,
    );
    assert.equal(
      isPaletteShortcut({ key: 'K', ctrlKey: false, metaKey: true, altKey: false }),
      true,
    );
    assert.equal(
      isPaletteShortcut({ key: 'k', ctrlKey: false, metaKey: false, altKey: false }),
      false,
    );
  });
});
