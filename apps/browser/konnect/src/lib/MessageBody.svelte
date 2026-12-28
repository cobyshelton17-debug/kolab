<!--
  A message's words and what it carries, as a conversation shows it (MessageList) and an Activity
  card does (MessageCard): each reference on a line of its own a card, every other a chip inside its
  sentence; an agent's words as Markdown, a person's as they wrote them; then its attachments.
  Read from the registry of references (@konjir/browser-items) the page provides. The measure of a
  line is `--msg-measure` (80ch unless the place it is in says otherwise). An agent's line ends break
  its lines, as a chat message means them (Markdown's `breaks`).

  `fold`, given by MessageList for a long message (thread.ts's isLong): its words show folded, about
  twenty-five lines fading out, with Show more and Show less; its attachments show either way.

  Where only the message's start shows, only its first lines are drawn, more of them than can be
  seen there, so a long report costs what is seen of it: a folded message's, and with `clip` a card
  of Activity's grid's (markdown.ts's startOfBlocks for an agent's words, thread.ts's startOf for a
  person's). A code block cut so still copies whole. `onclip` hears whether anything was left out,
  for a place whose own measure of the message decides if it offers the rest (a card's Show all).
-->
<script lang="ts">
  import { ItemRef, RefText, itemsContext } from '@konjir/browser-items';
  import Markdown from './Markdown.svelte';
  import { blocksOf, startOfBlocks } from './markdown.ts';
  import { LONG_LINES, startOf, type ShownMsg } from './thread.ts';

  interface Props {
    m: ShownMsg;
    /** Whether an agent sent it: its words are Markdown. */
    agent: boolean;
    /** Saves a code block of an agent's message as an artifact. */
    onSaveCode?: (code: string, language: string) => void;
    /** A long message's fold: whether it is folded now, and what Show more or Show less does. */
    fold?: { folded: boolean; toggle: () => void };
    /** Draws only this many of its first lines (each stretch of words between its references' cards, at most three). */
    clip?: number;
    /** Hears whether `clip` left any of it out. */
    onclip?: (cut: boolean) => void;
  }
  let { m, agent, onSaveCode, fold, clip, onclip }: Props = $props();
  const items = itemsContext();
  const parts = $derived(items.message(m.message, { messageId: m.id, ownPending: m.pending ? (m.uploads ?? []) : [] }));
  // A folded message draws what its fold can show and more: every line counted is a line or more on screen, and the fold shows about twenty-five.
  const lines = $derived(clip ?? (fold?.folded ? LONG_LINES : undefined));
  // What is drawn: its references' cards, and its words between them; an agent's as markdown's
  // blocks (`md`), a person's as written. With `lines`, the start of each.
  const drawn = $derived.by(() => {
    let cut = false;
    const blocks = items.references.layout(parts.words).map((b) => {
      if (b.type !== 'text') return b;
      if (agent) {
        const md = blocksOf(b.text, { breaks: true });
        if (!lines) return { ...b, md };
        const start = startOfBlocks(md, lines);
        cut ||= start.cut;
        return { ...b, md: start.blocks };
      }
      const text = lines ? startOf(b.text, lines) : b.text;
      cut ||= text !== b.text;
      return { ...b, text, md: undefined };
    });
    return { blocks, cut };
  });
  const blocks = $derived(drawn.blocks);
  $effect(() => { onclip?.(drawn.cut); });
</script>

<div class="mb">
<div class="words" class:folded={fold?.folded} data-testid={fold ? 'long-message' : undefined} data-folded={fold ? fold.folded : undefined}>
{#each blocks as b, bi (bi)}
  {#if b.type === 'card'}<div class="ref-card"><ItemRef ref={b.ref} card /></div>
  {:else if b.md}<Markdown source={b.md} refs={items.references} {onSaveCode} />
  {:else}<p class="body"><RefText text={b.text} /></p>{/if}
{/each}
</div>
{#if fold}
  <button type="button" class="fold" aria-expanded={!fold.folded} onclick={fold.toggle} data-testid="fold">{fold.folded ? 'Show more' : 'Show less'}</button>
{/if}
{#each parts.attachments as a, ai (ai)}
  {@const Attached = a.view.attachments!.component}
  <Attached refs={a.refs} messageId={m.id} ownPending={m.pending ? (m.uploads ?? []) : []} />
{/each}
</div>

<style>
  .mb { display: contents; }
  .words { display: block; }
  /* A long message, folded: about twenty-five lines, fading out at the fold. */
  .words.folded { max-height: 36em; overflow: hidden; mask-image: linear-gradient(#000 calc(100% - 4em), transparent); }
  .fold { display: inline-flex; align-self: flex-start; align-items: center; min-height: 28px; margin-top: 2px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: var(--r-full); background: var(--surface-raised); color: var(--accent); font-size: var(--fs-sm); font-weight: 600; cursor: pointer; }
  .fold:hover { background: var(--accent-soft); }
  .body { margin: 0; max-width: var(--msg-measure, 80ch); white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--fs-md); line-height: 1.45; }
  .ref-card + :global(.md), .ref-card + .body { margin-top: 6px; }
  .ref-card { display: flex; flex-direction: column; align-items: flex-start; max-width: min(460px, 100%); }
  .mb :global(.md) { max-width: var(--msg-measure, 80ch); font-size: var(--fs-md); line-height: 1.45; }
</style>
