// An agent's markdown, into the tree Markdown.svelte draws: what agents write most, and what the
// reader it replaced (a few regular expressions, line by line) drew wrong.
import { expect, test } from 'vitest';
import { blocksOf, plainOf, startOfBlocks, type Block, type Inline } from '../src/lib/markdown.ts';

const t = (text: string): Inline => ({ type: 'text', text });
const p = (...children: Inline[]): Block => ({ type: 'p', children });
const link = (href: string, text = href, auto = text === href): Inline => ({ type: 'link', href, text, auto, children: [t(text)] });
const msg = (src: string) => blocksOf(src, { breaks: true });

test('a table: its header, each column\'s alignment from its rule, and its rows, as wide as the header', () => {
  expect(msg('Before\n\n| Day | Owner | Hours |\n|---|:-:|--:|\n| Fri | **Bo** | 3 |\n| Sat | Cy |\n\nAfter')).toStrictEqual([
    p(t('Before')),
    { type: 'table', head: [[t('Day')], [t('Owner')], [t('Hours')]], align: [null, 'center', 'right'], rows: [[[t('Fri')], [{ type: 'strong', children: [t('Bo')] }], [t('3')]], [[t('Sat')], [t('Cy')], []]] },
    p(t('After')),
  ]);
  // A pipe written as \| stays in its cell.
  expect(msg('| a | b |\n|:--|---|\n| 1 \\| 2 | 3 |')).toStrictEqual([{ type: 'table', head: [[t('a')], [t('b')]], align: ['left', null], rows: [[[t('1 | 2')], [t('3')]]] }]);
});

test('a line of pipes with no rule under it is words', () => {
  expect(msg('a | b')).toStrictEqual([p(t('a | b'))]);
});

test('an underscore inside a word is a letter, and one around a word is emphasis', () => {
  expect(msg('call read_channel_messages or MAX_AGENT_STATE, _really_')).toStrictEqual([p(t('call read_channel_messages or MAX_AGENT_STATE, '), { type: 'em', children: [t('really')] })]);
});

test('an address written out is a link, without the full stop after it; so is a labelled one, its brackets read', () => {
  expect(msg('see https://github.com/x/y/pull/12. now')).toStrictEqual([p(t('see '), link('https://github.com/x/y/pull/12'), t('. now'))]);
  expect(msg('[t](https://en.wikipedia.org/wiki/A_(b))')).toStrictEqual([p(link('https://en.wikipedia.org/wiki/A_(b)', 't'))]);
  expect(msg('[PR \\[12\\]](https://a.example/12)')).toStrictEqual([p(link('https://a.example/12', 'PR [12]'))]);
});

test('only http and https are links: any other address, an email, a tag and an entity stay as written, and a picture is a link to it', () => {
  expect(msg('<b>x</b> &amp; git@github.com:a/b.git [x](javascript:alert(1)) [m](mailto:a@b.example)')).toStrictEqual([p(t('<b>x</b> &amp; git@github.com:a/b.git [x](javascript:alert(1)) [m](mailto:a@b.example)'))]);
  expect(msg('<script>alert(1)</script>')).toStrictEqual([p(t('<script>alert(1)</script>'))]);
  expect(msg('![chart](https://a.example/b.png)')).toStrictEqual([p(link('https://a.example/b.png', 'chart'))]);
  expect(msg('![x](data:image/png;base64,AAAA)')).toStrictEqual([p(t('![x](data:image/png;base64,AAAA)'))]);
});

test('emphasis nests: code and a link inside bold, and struck words', () => {
  expect(msg('**fixed `parse()` in [PR 12](https://a.example/12)** ~~old~~')).toStrictEqual([p(
    { type: 'strong', children: [t('fixed '), { type: 'code', text: 'parse()' }, t(' in '), link('https://a.example/12', 'PR 12')] },
    t(' '), { type: 'del', children: [t('old')] },
  )]);
  expect(msg('use `a < b` and ``c ` d``')).toStrictEqual([p(t('use '), { type: 'code', text: 'a < b' }, t(' and '), { type: 'code', text: 'c ` d' })]);
});

test('a line\'s end breaks the line in a message, and joins the lines of a document', () => {
  expect(msg('Status:\nbuild green\ntests red')).toStrictEqual([p(t('Status:'), { type: 'br' }, t('build green'), { type: 'br' }, t('tests red'))]);
  expect(blocksOf('Status:\nbuild green')).toStrictEqual([p(t('Status:\nbuild green'))]);
});

test('a list holds what is under each item: a wrapped line, a code block in a numbered step, a list inside a list', () => {
  expect(msg('- one that wraps\n  onto a second line\n- two')).toStrictEqual([{ type: 'list', ordered: false, start: 1, items: [
    { blocks: [p(t('one that wraps'), { type: 'br' }, t('onto a second line'))] },
    { blocks: [p(t('two'))] },
  ] }]);
  expect(msg('3. Run:\n   ```sh\n   npm test\n   ```\n4. Then push')).toStrictEqual([{ type: 'list', ordered: true, start: 3, items: [
    { blocks: [p(t('Run:')), { type: 'code', text: 'npm test', lang: 'sh' }] },
    { blocks: [p(t('Then push'))] },
  ] }]);
  expect(msg('- top\n  - under\n    1. deeper\n- back')).toStrictEqual([{ type: 'list', ordered: false, start: 1, items: [
    { blocks: [p(t('top')), { type: 'list', ordered: false, start: 1, items: [
      { blocks: [p(t('under')), { type: 'list', ordered: true, start: 1, items: [{ blocks: [p(t('deeper'))] }] }] },
    ] }] },
    { blocks: [p(t('back'))] },
  ] }]);
});

test('a task list: each item done or not', () => {
  expect(msg('- [x] done\n- [ ] todo\n- plain')).toStrictEqual([{ type: 'list', ordered: false, start: 1, items: [
    { checked: true, blocks: [p(t('done'))] },
    { checked: false, blocks: [p(t('todo'))] },
    { blocks: [p(t('plain'))] },
  ] }]);
});

test('code fenced with ``` or ~~~, its language the first word after the fence; headings, rules and a quote of several lines', () => {
  expect(msg('```ts title="a.ts"\nconst a = 1;\n```\n\n~~~\nx\n~~~')).toStrictEqual([{ type: 'code', text: 'const a = 1;', lang: 'ts' }, { type: 'code', text: 'x', lang: '' }]);
  expect(msg('## Plan\n\n---\n\n> line one\n> line two')).toStrictEqual([
    { type: 'h', level: 2, children: [t('Plan')] },
    { type: 'hr' },
    { type: 'quote', blocks: [p(t('line one'), { type: 'br' }, t('line two'))] },
  ]);
});

test('a link\'s definition is shown, and nothing is no blocks', () => {
  expect(msg('[1]: https://a.example/c')).toStrictEqual([p(t('[1]: '), link('https://a.example/c'))]);
  expect(msg('')).toStrictEqual([]);
  expect(msg('  \n ')).toStrictEqual([]);
});

test('a label in plain words', () => {
  expect(plainOf([t('a '), { type: 'strong', children: [t('b'), { type: 'code', text: 'c' }] }])).toBe('a bc');
});

test('the start of a message: nothing left out of one no longer than the lines asked for, and its blocks are those given', () => {
  const blocks = msg('# Report\n\nA line.\nAnother.\n\n- one\n- two\n\n```ts\nconst a = 1;\nconst b = 2;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |');
  const whole = startOfBlocks(blocks, 12);
  expect(whole.cut).toBe(false);
  expect(whole.blocks).toBe(blocks);
  expect(startOfBlocks([], 3)).toStrictEqual({ blocks: [], cut: false });
});

test('the start of a message: whole blocks while they fit, each as many lines as it shows, and nothing after the lines run out', () => {
  const blocks = msg(Array.from({ length: 10 }, (_, i) => `Paragraph ${i}`).join('\n\n'));
  expect(startOfBlocks(blocks, 4)).toStrictEqual({ blocks: blocks.slice(0, 4), cut: true });
  // A line's end inside a paragraph is a line more, and a paragraph wider than the column as many as it wraps to.
  expect(startOfBlocks(msg('one\ntwo\nthree\n\nlast'), 3)).toStrictEqual({ blocks: msg('one\ntwo\nthree'), cut: true });
  expect(startOfBlocks(msg(`${'word '.repeat(40)}\n\nlast`), 3)).toStrictEqual({ blocks: msg('word '.repeat(40)), cut: true });
  expect(startOfBlocks(msg(`${'word '.repeat(40)}\n\nlast`), 4).cut).toBe(false);
});

test('the start of a message: the block the lines run out in is cut, a paragraph at a word\'s character and never inside one', () => {
  expect(startOfBlocks(msg('x'.repeat(400)), 2)).toStrictEqual({ blocks: [p(t('x'.repeat(160)))], cut: true });
  expect(startOfBlocks(msg(`**${'x'.repeat(100)}** and \`${'y'.repeat(100)}\``), 2)).toStrictEqual({
    blocks: [p({ type: 'strong', children: [t('x'.repeat(100))] }, t(' and '), { type: 'code', text: 'y'.repeat(55) })], cut: true,
  });
  expect(startOfBlocks(msg(`${'x'.repeat(79)}😀${'x'.repeat(100)}`), 1)).toStrictEqual({ blocks: [p(t('x'.repeat(79)))], cut: true });
  // A list's later items, and a table's later rows.
  const list = startOfBlocks(msg(Array.from({ length: 10 }, (_, i) => `- item ${i}`).join('\n')), 3);
  expect(list).toStrictEqual({ blocks: msg('- item 0\n- item 1\n- item 2'), cut: true });
  const table = startOfBlocks(msg(`| a | b |\n|---|---|\n${Array.from({ length: 10 }, (_, i) => `| ${i} | ${i} |`).join('\n')}`), 4);
  expect(table).toStrictEqual({ blocks: msg('| a | b |\n|---|---|\n| 0 | 0 |\n| 1 | 1 |\n| 2 | 2 |'), cut: true });
  // Inside a quote, and a list's item, alike.
  expect(startOfBlocks(msg(Array.from({ length: 10 }, (_, i) => `> quoted ${i}`).join('\n>\n')), 2)).toStrictEqual({ blocks: msg('> quoted 0\n>\n> quoted 1'), cut: true });
});

test('the start of a message: a code block keeps all its text, for Copy, and says how many of its lines to draw', () => {
  const code = Array.from({ length: 30 }, (_, i) => `const v${i} = ${i};`).join('\n');
  const { blocks, cut } = startOfBlocks(msg(`Here:\n\n\`\`\`ts\n${code}\n\`\`\`\n\nAfter`), 6);
  expect(cut).toBe(true);
  expect(blocks).toStrictEqual([p(t('Here:')), { type: 'code', text: code, lang: 'ts', shown: 5 }]);
  // One that fits is as it was, with no count.
  expect(startOfBlocks(msg(`\`\`\`ts\n${code}\n\`\`\`\n\n${'After\n\n'.repeat(20)}`), 40).blocks[0]).toStrictEqual({ type: 'code', text: code, lang: 'ts' });
});
