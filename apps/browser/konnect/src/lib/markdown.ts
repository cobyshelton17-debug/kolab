/**
 * Agents write markdown; this reads it into a tree that Markdown.svelte draws as elements. The
 * reading is marked's (its lexer alone, GitHub's flavor): paragraphs, headings, lists nested to any
 * depth with whatever they hold (a code block inside a numbered step, a wrapped line), task lists,
 * fenced and indented code, quotes, tables, rules, and inline **bold**, *italic*, ~~struck~~,
 * `code`, [links](https://…) and bare addresses. An underscore inside a word is a letter
 * (`read_channel_messages`), and emphasis nests (code or a link inside bold).
 *
 * Nothing in a message is read as HTML: marked's renderer is never used, a tag stays the words it
 * was written as, and a picture is a link to it (the app loads none from another site). Links are
 * `http` and `https` only; any other stays as written. The tree is konnect's own, so nothing but
 * this file knows the parser.
 */
import { Lexer, type Token, type Tokens } from 'marked';

export type Align = 'left' | 'center' | 'right' | null;

export type Inline =
  | { type: 'text'; text: string } | { type: 'code'; text: string } | { type: 'br' }
  | { type: 'strong' | 'em' | 'del'; children: Inline[] }
  /** `text`: its label in plain words; `auto`: a bare address, which gave it no label of its own. */
  | { type: 'link'; href: string; text: string; auto: boolean; children: Inline[] };

/** A list's item: `checked` only for a task (`- [ ]`, `- [x]`). */
export interface ListItem { checked?: boolean; blocks: Block[] }

export type Block =
  | { type: 'p'; children: Inline[] } | { type: 'h'; level: number; children: Inline[] }
  /** `shown`: how many of its lines to draw, where only a message's start shows (startOfBlocks); its text is whole either way, for Copy. */
  | { type: 'code'; text: string; lang: string; shown?: number }
  | { type: 'list'; ordered: boolean; start: number; items: ListItem[] } | { type: 'quote'; blocks: Block[] }
  | { type: 'hr' } | { type: 'table'; head: Inline[][]; align: Align[]; rows: Inline[][][] };

export interface MarkdownOptions {
  /** A line's end inside a paragraph breaks the line, as a chat message means it; without it, lines join (a document). */
  breaks?: boolean;
}

const LINK = /^https?:\/\//i;

/** Inline nodes in plain words: what a link's label says. */
export const plainOf = (nodes: Inline[]): string =>
  nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.text : n.type === 'br' ? ' ' : plainOf(n.children))).join('');

function inlinesOf(tokens: Token[] | undefined): Inline[] {
  const out: Inline[] = [];
  const push = (n: Inline) => {
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') last.text += n.text;
    else if (n.type !== 'text' || n.text) out.push(n);
  };
  const words = (text: string) => push({ type: 'text', text });
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'text': {
        const inner = (t as Tokens.Text).tokens;
        if (inner?.length) inlinesOf(inner).forEach(push); else words(t.text as string);
        break;
      }
      case 'escape': words(t.text as string); break;
      case 'codespan': push({ type: 'code', text: t.text as string }); break;
      case 'br': push({ type: 'br' }); break;
      case 'strong': case 'em': case 'del': push({ type: t.type, children: inlinesOf((t as Tokens.Strong).tokens) }); break;
      case 'link': {
        const link = t as Tokens.Link & { autolink?: boolean };
        if (!LINK.test(link.href)) { words(link.raw); break; }
        const children = inlinesOf(link.tokens);
        push({ type: 'link', href: link.href, text: plainOf(children) || link.href, auto: !!link.autolink, children });
        break;
      }
      case 'image': {
        const image = t as Tokens.Image;
        if (!LINK.test(image.href)) { words(image.raw); break; }
        const label = image.text || image.href;
        push({ type: 'link', href: image.href, text: label, auto: false, children: [{ type: 'text', text: label }] });
        break;
      }
      // A tag, or anything this doesn't know: the words it was written as.
      default: words(t.raw);
    }
  }
  return out;
}

function blocksFrom(tokens: Token[]): Block[] {
  const out: Block[] = [];
  const para = (children: Inline[]) => { if (children.length) out.push({ type: 'p', children }); };
  for (const t of tokens) {
    switch (t.type) {
      case 'space': case 'checkbox': break;
      case 'paragraph': case 'text': {
        const inner = (t as Tokens.Paragraph | Tokens.Text).tokens;
        para(inner ? inlinesOf(inner) : [{ type: 'text', text: (t as Tokens.Text).text }]);
        break;
      }
      case 'heading': out.push({ type: 'h', level: (t as Tokens.Heading).depth, children: inlinesOf((t as Tokens.Heading).tokens) }); break;
      case 'code': out.push({ type: 'code', text: (t as Tokens.Code).text, lang: ((t as Tokens.Code).lang ?? '').trim().split(/\s+/)[0] ?? '' }); break;
      case 'list': {
        const list = t as Tokens.List;
        out.push({
          type: 'list', ordered: list.ordered, start: typeof list.start === 'number' ? list.start : 1,
          items: list.items.map((i) => ({ ...(i.task ? { checked: !!i.checked } : {}), blocks: blocksFrom(i.tokens) })),
        });
        break;
      }
      case 'blockquote': out.push({ type: 'quote', blocks: blocksFrom((t as Tokens.Blockquote).tokens) }); break;
      case 'hr': out.push({ type: 'hr' }); break;
      case 'table': {
        const table = t as Tokens.Table;
        out.push({
          type: 'table', head: table.header.map((c) => inlinesOf(c.tokens)), align: table.align,
          rows: table.rows.map((r) => table.header.map((_, c) => inlinesOf(r[c]?.tokens))),
        });
        break;
      }
      // A link's definition (`[1]: https://…`) is shown, where markdown would hide it: in a chat it is usually the only place the address is.
      case 'def': {
        const def = t as Tokens.Def;
        para(LINK.test(def.href)
          ? [{ type: 'text', text: `[${def.tag}]: ` }, { type: 'link', href: def.href, text: def.href, auto: true, children: [{ type: 'text', text: def.href }] }]
          : [{ type: 'text', text: def.raw.trim() }]);
        break;
      }
      // A block of HTML, or anything this doesn't know: the words it was written as.
      default: para([{ type: 'text', text: t.raw.trim() }]);
    }
  }
  return out;
}

/** Markdown into blocks. Text marked can't read is one paragraph, as written. */
export function blocksOf(src: string, opts: MarkdownOptions = {}): Block[] {
  if (typeof src !== 'string' || !src.trim()) return [];
  try {
    return blocksFrom(Lexer.lex(src.replace(/\r\n?/g, '\n'), { gfm: true, breaks: !!opts.breaks }));
  } catch {
    return [{ type: 'p', children: [{ type: 'text', text: src }] }];
  }
}

/** The width of the column a message's lines are counted by, in characters (thread.ts's isLong counts by the same). */
const COLUMN = 80;

/** What is left to draw of a message's start, in characters of the column; `col`, how far along its line the paragraph being read is. */
interface Room { left: number; col: number; cut: boolean }

/** A paragraph's words, up to what the room has left: each costs its characters, and a line's end the rest of its line. */
function startOfInline(nodes: Inline[], room: Room): Inline[] {
  const out: Inline[] = [];
  for (const n of nodes) {
    if (room.left <= 0) { room.cut = true; break; }
    if (n.type === 'br') {
      room.left -= COLUMN - room.col;
      room.col = 0;
      out.push(n);
    } else if (n.type === 'text' || n.type === 'code') {
      if (n.text.length > room.left) {
        // Never between the two halves of one character.
        const high = n.text.charCodeAt(room.left - 1);
        out.push({ ...n, text: n.text.slice(0, high >= 0xd800 && high <= 0xdbff ? room.left - 1 : room.left) });
        room.left = 0;
        room.cut = true;
        break;
      }
      room.left -= n.text.length;
      room.col = (room.col + n.text.length) % COLUMN;
      out.push(n);
    } else out.push({ ...n, children: startOfInline(n.children, room) });
  }
  return out;
}

function startOfList(blocks: Block[], room: Room): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    if (room.left <= 0) { room.cut = true; break; }
    switch (b.type) {
      case 'p': case 'h': {
        room.col = 0;
        const before = room.left;
        const children = startOfInline(b.children, room);
        // Its last line is a whole one, and it is one line at least.
        if (room.col > 0 || room.left === before) room.left -= COLUMN - room.col;
        out.push({ ...b, children });
        break;
      }
      case 'code': {
        let lines = 1;
        for (let i = b.text.indexOf('\n'); i >= 0; i = b.text.indexOf('\n', i + 1)) lines++;
        const fit = Math.ceil(room.left / COLUMN);
        if (lines > fit) { out.push({ ...b, shown: fit }); room.cut = true; } else out.push(b);
        room.left -= lines * COLUMN;
        break;
      }
      case 'table': {
        // Its header's line, then a line a row.
        room.left -= COLUMN;
        const fit = Math.max(0, Math.ceil(room.left / COLUMN));
        if (b.rows.length > fit) { out.push({ ...b, rows: b.rows.slice(0, fit) }); room.cut = true; } else out.push(b);
        room.left -= b.rows.length * COLUMN;
        break;
      }
      case 'list': {
        const items: ListItem[] = [];
        for (const item of b.items) {
          if (room.left <= 0) { room.cut = true; break; }
          items.push({ ...item, blocks: startOfList(item.blocks, room) });
        }
        out.push({ ...b, items });
        break;
      }
      case 'quote': out.push({ ...b, blocks: startOfList(b.blocks, room) }); break;
      default: room.left -= COLUMN; out.push(b);
    }
  }
  return out;
}

/**
 * The start of a message's blocks: about its first `lines` lines, as an 80-character column would
 * wrap them, for where only its start shows (a folded message, a card of Activity's grid), so a
 * long report costs what is seen of it and not all it holds. A paragraph is its words' lines, a
 * code block its own, a table one for its header and one a row, a rule one. Where the lines run
 * out, the block they run out in is cut (a paragraph's later words, a table's later rows, a
 * list's later items) and the rest is left out. A code block alone keeps all its text and says
 * how many lines of it to draw (`shown`): Copy and Save as artifact take the whole of it.
 * `cut`: whether anything was left out; when nothing was, the blocks are those given.
 */
export function startOfBlocks(blocks: Block[], lines: number): { blocks: Block[]; cut: boolean } {
  const room: Room = { left: lines * COLUMN, col: 0, cut: false };
  const start = startOfList(blocks, room);
  return room.cut ? { blocks: start, cut: true } : { blocks, cut: false };
}
