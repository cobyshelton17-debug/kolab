// Whether a message is long enough to show folded (src/lib/thread.ts's isLong), and its start, where only that shows (startOf).
import { expect, test } from 'vitest';
import { LONG_LINES, isLong, startOf, wordEnd } from '../src/lib/thread.ts';

test('a message is long by its lines, as an 80-character column would wrap them', () => {
  expect(isLong('a short one')).toBe(false);
  expect(isLong(Array.from({ length: LONG_LINES }, (_, i) => `line ${i}`).join('\n'))).toBe(false);
  expect(isLong(Array.from({ length: LONG_LINES + 1 }, (_, i) => `line ${i}`).join('\n'))).toBe(true);
  // Blank lines take room too.
  expect(isLong('\n'.repeat(LONG_LINES + 1))).toBe(true);
  // One unbroken paragraph, wrapped.
  expect(isLong('word '.repeat(16 * LONG_LINES))).toBe(false);
  expect(isLong('word '.repeat(16 * LONG_LINES + 20))).toBe(true);
  // A few long lines among short ones: each of 170 characters is three lines.
  expect(isLong([...Array.from({ length: Math.ceil(LONG_LINES / 3) }, () => 'x'.repeat(170)), 'end'].join('\n'))).toBe(true);
  expect(isLong([...Array.from({ length: Math.floor(LONG_LINES / 3) - 1 }, () => 'x'.repeat(170)), 'end'].join('\n'))).toBe(false);
});

test('the start of a message is its first lines, as an 80-character column would wrap them, blank ones not counted', () => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i}`);
  // No longer than that: the message itself.
  expect(startOf('a short one', 3)).toBe('a short one');
  expect(startOf(lines(3).join('\n'), 3)).toBe(lines(3).join('\n'));
  expect(startOf('', 3)).toBe('');
  // Longer: cut after the last line kept.
  expect(startOf(lines(5).join('\n'), 3)).toBe(lines(3).join('\n'));
  // Blank lines take none of the room, and none are kept after the last line that did.
  expect(startOf(lines(5).join('\n\n'), 3)).toBe(lines(3).join('\n\n'));
  expect(startOf(`${lines(3).join('\n')}\n\n  \n`, 3)).toBe(`${lines(3).join('\n')}\n\n  \n`);
  // A line wider than the column is as many lines as it wraps to: one of 170 characters is three.
  expect(startOf(['x'.repeat(170), 'y'.repeat(170), 'end'].join('\n'), 6)).toBe(['x'.repeat(170), 'y'.repeat(170)].join('\n'));
  // One that doesn't fit whole is cut where the room ends.
  expect(startOf('x'.repeat(1000), 3)).toBe('x'.repeat(240));
  expect(startOf(['one', 'x'.repeat(1000)].join('\n'), 3)).toBe(['one', 'x'.repeat(160)].join('\n'));
  // Never between the two halves of one character.
  expect(startOf(`${'x'.repeat(79)}😀${'x'.repeat(100)}`, 1)).toBe('x'.repeat(79));
});

test('every message long enough to fold has more than its start to show, unless it is mostly blank lines', () => {
  const long = Array.from({ length: LONG_LINES + 1 }, (_, i) => `line ${i}`).join('\n');
  expect(isLong(long)).toBe(true);
  expect(startOf(long, LONG_LINES)).not.toBe(long);
  const blank = '\n'.repeat(LONG_LINES + 1);
  expect(startOf(blank, LONG_LINES)).toBe(blank);
});

test('a cut is made at the end of a word when one ends near it, so no name is read as a shorter one', () => {
  const text = `${'word '.repeat(20)}#deploy-production and more`;
  // The cut would fall inside the channel's name: it is made before it.
  expect(text.slice(0, wordEnd(text, 108))).toBe('word '.repeat(20).trimEnd());
  expect(startOf(`${'word '.repeat(15)}#deploy-production ${'word '.repeat(40)}`, 1)).toBe('word '.repeat(15).trimEnd());
  // No word ends near: where it falls, and never past where the line began.
  expect(wordEnd('x'.repeat(200), 80)).toBe(80);
  expect(wordEnd(`one ${'x'.repeat(200)}`, 104, 4)).toBe(104);
});
