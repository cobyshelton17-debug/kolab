<!--
  One row of Activity's grid (docs/plans/konnect-activity-grid.md): a moment the person was
  addressed, as a header that stays put and its conversation's messages as cards that scroll
  sideways, newest on the right. It opens with the mention's card about a third in from the right
  (the newer card peeking in there; on a phone, both neighbours), scroll-snapped to cards
  (`scroll-snap-type: x proximity`, the snap points a card at that same inset), with
  `overscroll-behavior-x: contain` so a swipe past an end never goes back a page.

  Its cards are of its conversation's stretch around the mention, shared with every row of that
  conversation (activity-store.svelte.ts): it opens with the mention and six cards either side
  (three on a phone), however long the stretch is. Scrolled within two cards of either end, it shows more: what the
  stretch holds, else the conversation's next page that way, at most its cap of cards at once, fewer
  on a phone (activity-grid.ts's ROW_LIMITS).
  Whatever comes in at either end (a page, or a live message) leaves what is on screen where it is;
  at the newest end, the row scrolls along to show a live message. Where it is scrolled to is kept by the store, so
  it is where it was when its DOM comes back, or the person comes back from a conversation.

  Back to mention shows once it is scrolled away from the mention; Open opens the conversation at
  the mention. `register` gives the grid what it moves the keyboard's focus with. Each card has Reply
  when the row is given `onReply`, but in a conversation with a deleted account.

  Search draws one too, for a result's Show context (a `match`, activity-grid.ts's GridRow): its
  header names the sender ("bo wrote this"), its button reads Back to match, and it may come with
  its matched message alone, its stretch read after (the store's seed), when it is placed again at
  the match. Its cards are answered as Activity's are, from the dock under Search. One of the
  person's agents' conversations (`as`) opens as its owner reads it, on the agent's own screen of
  it; nothing is answered there. A message's replies draw one too, for a reply's Show context (an
  `answer`), as Search does.

  A card whose message has replies has Replies, which shows them (`onReplies`).
-->
<script lang="ts" module>
  /** What the grid asks of a row for the keyboard. */
  export interface RowApi {
    /** The card at the row's inset (where a snap puts one), or its anchor. */
    current(): string;
    /** The cards shown, newest first. */
    ids(): string[];
    /** Puts a card at the inset (bringing a stretch's far part back if let go) and focuses it. */
    focus(id: string): Promise<void>;
    /** Back to the mention, focused if `focus`. */
    back(focus?: boolean): Promise<void>;
    /** Answers a card's message, if it can be. */
    reply(id: string): void;
  }
</script>

<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { Avatar, Icon } from '@konjir/browser-ui';
  import { toMsg, type Msg } from '@konjir/konnect-client';
  import { type Member } from '@konjir/types';
  import { ROW_LIMITS, SAYS, agoLong, agoShort, answerable, gapLabel, insetFor, rowSpan, type GridRow, type RowLimits } from './activity-grid.ts';
  import type { ActivityStore } from './activity-store.svelte.ts';
  import MessageCard from './MessageCard.svelte';
  import { displayName, isGone, senderName } from './names.ts';
  import { conversationHref } from './routes.ts';
  import { conversationTitle } from './search.ts';

  interface Props {
    team: string;
    row: GridRow;
    store: ActivityStore;
    members: readonly Member[] | undefined;
    me: string | undefined;
    /** Where it is in the grid's feed, and how many rows there are (-1 while more may come): none out of a feed (Search). */
    index?: number;
    setsize?: number;
    /** The card that takes Tab, when it is this row's. */
    tabStop: string | undefined;
    /** The id of another loaded row that marks this message, if any. */
    rowOf: (message: string) => string | undefined;
    onCardFocus: (row: string, card: string) => void;
    onToRow: (row: string) => void;
    /** Answers a message of the row from here. */
    onReply?: (row: GridRow, m: Msg) => void;
    /** Shows the replies to a message of the row. */
    onReplies: (row: GridRow, m: Msg) => void;
    /** The id of the message being answered from this row. */
    answering?: string;
    register: (row: string, api: RowApi | undefined) => void;
    /** The width it will have, where what draws it knows (the grid's own): it sizes its cards by that until it has measured itself. */
    gridWidth?: number;
  }
  let { team, row, store, members, me, index, setsize, tabStop, rowOf, onCardFocus, onToRow, onReply, onReplies, answering, register, gridWidth }: Props = $props();

  // Sizes: on a desk, cards 300px wide and 176px tall; on a phone (a row under 600px), 82% of the row, and a row about 45% of the screen.
  let scroller = $state<HTMLElement>();
  // Its width: as measured, and until then the grid's (`gridWidth`), so it is drawn once, at its size.
  let measured = $state(0);
  const width = $derived(measured || gridWidth || 0);
  let screenH = $state(typeof window === 'undefined' ? 800 : window.innerHeight);
  const phone = $derived(width > 0 && width < 600);
  // How many cards it opens with, shows at once, and shows more of at an end: fewer on a phone. Those
  // of the size it was placed at (`kept`): a window made narrower afterwards takes no card from under the person.
  let kept = $state.raw<RowLimits>();
  const limits = $derived(kept ?? (phone ? ROW_LIMITS.phone : ROW_LIMITS.desk));

  const stretch = $derived(store.stretchOf(row));
  const view = $derived(store.views.get(row.id));
  const span = $derived(stretch ? rowSpan(stretch.ids, row.anchor, view, limits) : [0, 0]);
  const shownIds = $derived(stretch ? stretch.ids.slice(span[0], span[1] + 1) : [row.anchor]);
  // As drawn: oldest first, so newest at the right.
  const cards = $derived(shownIds.toReversed().map((id) => store.messages.get(id) ?? (id === row.anchor ? ('read_at' in row.message || 'channel' in row.message ? toMsg(row.message) : row.message) : undefined)).filter((m) => m !== undefined));
  const marked = $derived(new Set(row.marked));
  const open = $derived(new Set(view?.open ?? []));
  const hasNewer = $derived(!!stretch && (span[0] > 0 || stretch.newer !== null));
  const hasOlder = $derived(!!stretch && (span[1] < stretch.ids.length - 1 || stretch.older !== null));

  const c = $derived(row.conversation);
  const match = $derived(row.kind === 'match' ? 'match' : row.kind === 'answer' ? 'reply' : undefined);
  const where = $derived(c.kind === 'channel' ? `#${c.name}` : c.as ? conversationTitle({ kind: 'dm', name: c.with, as: c.as }, members) : displayName(c.with, members));
  const partner = $derived(c.kind === 'dm' ? members?.find((x) => x.actor === c.with) : undefined);
  const gone = $derived(c.kind === 'dm' && isGone(c.with, row.message.from === c.with ? row.message.from_deleted : 'to_deleted' in row.message && row.message.to_deleted));
  const by = $derived(senderName(row.message, members));
  // No one to answer in a conversation with a deleted account, nor in one of the person's agents'.
  const canReply = $derived(!!onReply && answerable(c, row.message));
  const href = (message: string) => (gone ? undefined
    : c.kind === 'channel' ? conversationHref(team, 'channel', c.name, { message })
    : conversationHref(team, 'dm', c.with, { message, as: c.as }));
  const label = $derived(`${where}, ${by} ${SAYS[row.kind]}${row.marked.length > 1 ? ` ${row.marked.length} times` : ''}, ${agoLong(row.at)}`);

  const cardW = $derived(phone ? Math.round(width * 0.82) : 300);
  const cardH = $derived(phone ? Math.max(150, Math.round(screenH * 0.45) - 70) : 176);
  const inset = $derived(width ? width - cardW - insetFor(width, cardW) : 0);
  const pitch = $derived(cardW + 10);

  /** A card's left edge in the strip's scrolled content (the strip is its cards' scroller, not their offset parent). */
  const xOf = (el: HTMLElement) => (scroller ? el.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft : 0);
  const cardEl = (id: string) => scroller?.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`) ?? undefined;
  /** The card at the left edge of what is seen. */
  /** The card at the left edge of what is seen; of those that stay, when the row is about to show `staying` alone. */
  const leftCard = (staying?: readonly string[]) => [...(scroller?.querySelectorAll<HTMLElement>('[data-card]') ?? [])]
    .find((c) => xOf(c) + c.offsetWidth > scroller!.scrollLeft + 1 && (!staying || staying.includes(c.dataset.card!)));
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scrollTo = (left: number, smooth: boolean) => scroller?.scrollTo({ left: Math.max(0, left), behavior: smooth && !reduced() ? 'smooth' : 'instant' });

  /** Whether it is scrolled to its newest end, the right. */
  const atEnd = (el: HTMLElement) => el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;

  // The ends the strip held, and the card to keep where it was as cards come and go at them (below).
  let prevNewest: string | undefined;
  let prevOldest: string | undefined;
  let keep: { id: string; left: number } | undefined;
  // At its conversation's newest end, or on its way there: it stays there as messages come in and as
  // the row is resized, until it is scrolled back from the furthest it had come (`furthest`). A move
  // back that comes with a change of size (`size`) is the browser's own, not the person's.
  let pinned = $state(false);
  let furthest = 0;
  let size = '';
  const sizeOf = (el: HTMLElement) => `${el.clientWidth}/${el.scrollWidth}`;
  const mark = (el: HTMLElement) => { furthest = el.scrollLeft; size = sizeOf(el); };
  // The card a smooth scroll is bringing to the inset, until it is there or the person scrolls.
  let heading: string | undefined;
  // Placed once its cards are there: where it was, else at its mention. Placed with its mention alone
  // (a match whose stretch is still being read), it is placed again at the mention once the stretch is there.
  let placedOn = $state<'alone' | 'stretch'>();
  const placed = $derived(placedOn !== undefined);
  $effect(() => {
    const has = stretch ? 'stretch' : 'alone';
    if (placedOn === 'stretch' || placedOn === has || !scroller || !width || !cards.length) return;
    const el = scroller;
    const pos = untrack(() => store.positions.get(row.id));
    const at = placedOn === undefined && pos && cardEl(pos.id);
    if (at) el.scrollLeft = xOf(at) + pos!.dx;
    else { const a = cardEl(row.anchor); if (a) el.scrollLeft = Math.max(0, xOf(a) - inset); }
    // What came in is placed here, not kept where the mention alone was.
    keep = undefined;
    prevNewest = shownIds[0];
    prevOldest = shownIds.at(-1);
    // Placed at its mention, not at its end, until check says it is there too.
    pinned = false;
    mark(el);
    placedOn = has;
    kept ??= untrack(() => limits);
    check();
  });

  // Away from the mention: Back to mention shows.
  let away = $state(false);
  let frame = 0;
  // On a phone, more is shown only once a swipe has come to rest. Cards added at the older end move
  // what is scrolled (below), which a finger or a fling still moving it fights; and a phone's row
  // shows more every few cards. `touching`: a finger is down; `moving`: it scrolled within REST_MS.
  const REST_MS = 120;
  let touching = false;
  let moving = false;
  let rest: ReturnType<typeof setTimeout> | undefined;
  const atRest = () => !phone || (!touching && !moving);
  function onScroll() {
    if (phone) {
      moving = true;
      clearTimeout(rest);
      rest = setTimeout(() => { moving = false; check(); }, REST_MS);
    }
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; check(); });
  }
  function check() {
    const el = scroller;
    if (!el || !placed) return;
    const left = leftCard();
    if (left) store.positions.set(row.id, { id: left.dataset.card!, dx: el.scrollLeft - xOf(left) });
    const a = cardEl(row.anchor);
    const home = a ? Math.min(Math.max(0, xOf(a) - inset), el.scrollWidth - el.clientWidth) : 0;
    away = !a || Math.abs(el.scrollLeft - home) > pitch / 2;
    // An end with more past it is only a page's end: not pinned there. Once pinned, a live message still to be read doesn't undo it.
    if (atEnd(el)) { pinned ||= !!stretch && !hasNewer; mark(el); }
    else if (pinned && el.scrollLeft < furthest - 1) {
      if (size === sizeOf(el)) pinned = false;
      else { scrollTo(el.scrollWidth, false); mark(el); }
    } else { furthest = Math.max(furthest, el.scrollLeft); size = sizeOf(el); }
    const to = heading && cardEl(heading);
    if (to && Math.abs(el.scrollLeft - Math.min(Math.max(0, xOf(to) - inset), el.scrollWidth - el.clientWidth)) < 8) heading = undefined;
    // Within two cards of an end: more that way (on a phone, once it has come to rest there).
    if (!atRest()) return;
    if (hasOlder && el.scrollLeft < pitch * 2) void store.more(row, 'older', limits);
    if (hasNewer && (pinned || el.scrollLeft + el.clientWidth > el.scrollWidth - pitch * 2)) void store.more(row, 'newer', limits);
  }
  // What the person sent from this row comes in at its newest end: the row shows on to there, however
  // far back it was, its older end as it was; unless that is more than a row shows (its cap), when
  // it stays where it is, with what was answered.
  $effect(() => {
    const id = store.sentFrom.get(row.id);
    if (!id || !stretch?.ids.includes(id)) return;
    untrack(() => {
      store.sentFrom.delete(row.id);
      const to = shownIds.at(-1);
      if (shownIds.includes(id) || !to || stretch.ids.indexOf(to) >= limits.cap) return;
      store.views.set(row.id, { ...view, from: undefined, to, grown: true });
    });
  });
  // What it shows changed (more loaded, a live message): look again once it is drawn.
  $effect(() => { void shownIds; void stretch?.newer; void stretch?.older; untrack(() => { if (placed) requestAnimationFrame(check); }); });

  // Cards added or let go at either end (a page, live messages) leave what is seen where it was; then
  // the row goes on to its newest end, if it is pinned there, or to the card it was scrolling to.
  $effect.pre(() => {
    const ids = shownIds;
    untrack(() => {
      if (!scroller || !placed || (ids[0] === prevNewest && ids.at(-1) === prevOldest)) return;
      // A card that stays: one let go at the older end (past the row's cap) can't say where the rest were.
      const left = leftCard(ids);
      keep = left ? { id: left.dataset.card!, left: xOf(left) - scroller.scrollLeft } : undefined;
    });
  });
  $effect(() => {
    const ids = shownIds;
    untrack(() => {
      if (ids[0] === prevNewest && ids.at(-1) === prevOldest) return;
      prevNewest = ids[0];
      prevOldest = ids.at(-1);
      const k = keep;
      keep = undefined;
      if (!scroller) return;
      const el = k && cardEl(k.id);
      const left = el ? xOf(el) - k!.left : scroller.scrollLeft;
      if (Math.abs(scroller.scrollLeft - left) > 0.5) scroller.scrollLeft = left;
      mark(scroller);
      if (pinned) { if (!atEnd(scroller)) scrollTo(scroller.scrollWidth, true); }
      else if (heading) goTo(heading);
    });
  });
  // Resized: a row at its newest end is there still.
  $effect(() => {
    void width; void cardW;
    untrack(() => {
      if (!scroller || !placed || !pinned) return;
      scrollTo(scroller.scrollWidth, false);
      mark(scroller);
    });
  });
  /** Scrolls a card to the inset, on to it again if cards come in on the way. */
  function goTo(id: string) {
    const el = cardEl(id);
    if (!el || !scroller) return;
    heading = id;
    pinned = false;
    const left = Math.min(Math.max(0, xOf(el) - inset), scroller.scrollWidth - scroller.clientWidth);
    // There already: nothing will scroll, so look now.
    if (Math.abs(scroller.scrollLeft - left) < 2) check();
    else scrollTo(left, true);
  }

  const api: RowApi = {
    current() {
      const el = scroller;
      if (!el) return store.positions.get(row.id)?.id ?? row.anchor;
      const target = el.scrollLeft + inset;
      let best: HTMLElement | undefined;
      for (const c of el.querySelectorAll<HTMLElement>('[data-card]')) if (!best || Math.abs(xOf(c) - target) < Math.abs(xOf(best) - target)) best = c;
      return best?.dataset.card ?? row.anchor;
    },
    ids: () => shownIds,
    async focus(id) {
      if (!shownIds.includes(id) && stretch?.ids.includes(id)) {
        const i = stretch.ids.indexOf(id);
        const half = limits.cap / 2;
        store.views.set(row.id, { ...view, from: i <= half ? undefined : stretch.ids[i - half], to: stretch.ids[Math.min(stretch.ids.length - 1, i + half - 1)], grown: true });
        await tick();
      }
      // One the row has only now been told to show is drawn a moment later.
      let el = cardEl(id);
      if (!el && shownIds.includes(id)) { await tick(); el = cardEl(id); }
      if (!el) return;
      goTo(id);
      el.focus({ preventScroll: true });
    },
    async back(focus = false) {
      if (focus) await api.focus(row.anchor);
      else {
        if (!shownIds.includes(row.anchor)) await api.focus(row.anchor);
        goTo(row.anchor);
      }
    },
    reply(id) {
      const m = canReply ? cards.find((x) => x.id === id) : undefined;
      if (m) onReply?.(row, m);
    },
  };
  $effect(() => {
    const id = row.id;
    register(id, api);
    return () => register(id, undefined);
  });

  const resize = (el: HTMLElement) => {
    const ro = new ResizeObserver(() => { measured = el.clientWidth; screenH = window.innerHeight; });
    ro.observe(el);
    // The person's own scroll ends the row's.
    const own = () => { heading = undefined; };
    const kinds = ['wheel', 'pointerdown', 'touchstart'] as const;
    for (const k of kinds) el.addEventListener(k, own, { passive: true });
    // A finger down, and lifted: what it left near an end shows more then, if no fling carries on.
    const down = () => { touching = true; };
    const up = (e: TouchEvent) => {
      // Lifted, when no finger is left on this row: one on another row is that row's.
      if ([...e.touches].some((t) => t.target instanceof Node && el.contains(t.target))) return;
      touching = false;
      if (!moving) check();
    };
    el.addEventListener('touchstart', down, { passive: true });
    const ends = ['touchend', 'touchcancel'] as const;
    for (const k of ends) el.addEventListener(k, up, { passive: true });
    return () => {
      ro.disconnect();
      clearTimeout(rest);
      for (const k of kinds) el.removeEventListener(k, own);
      el.removeEventListener('touchstart', down);
      for (const k of ends) el.removeEventListener(k, up);
    };
  };
</script>

<article class="arow" aria-labelledby="row-{row.id}-title" aria-describedby="row-{row.id}-says" aria-posinset={index === undefined ? undefined : index + 1} aria-setsize={setsize}
  data-row-id={row.id} data-testid="activity-row" data-kind={row.kind} data-away={away}
  style:--card-w="{cardW}px" style:--card-h="{cardH}px" style:--inset="{inset}px">
  <header class="rh">
    <span class="glyph" aria-hidden="true">
      {#if c.kind === 'channel'}<Icon name="channel" size={16} weight={2.2} />
      {:else}<Avatar name={gone ? '?' : partner?.kind === 'agent' ? (partner.owner ?? c.with) : c.with} agent={partner?.kind === 'agent'} size={22} />{/if}
    </span>
    <h2 class="where" id="row-{row.id}-title">{where}</h2>
    <p class="says" id="row-{row.id}-says">
      {#if c.kind === 'channel' || match}<span class="by">{by}</span>{' '}{/if}{SAYS[row.kind]}{#if row.marked.length > 1}<span class="count">{` · ${row.marked.length} messages`}</span>{/if}{' · '}<time datetime={row.at} title={new Date(row.at).toLocaleString()}>{agoShort(row.at)}</time>
    </p>
    <span class="tools">
      {#if away}
        <button type="button" class="tool" onclick={() => void api.back()} data-testid="back-to-mention" title="Back to the {match ?? 'mention'}">
          <Icon name="history" size={16} weight={2} /><span class="tool-label">Back to {match ?? 'mention'}</span>
        </button>
      {/if}
      {#if href(row.anchor)}
        <a class="tool" href={href(row.anchor)} data-testid="open" title="Open {where} at this {match ? 'message' : 'mention'}"><Icon name="open" size={16} weight={2} /><span class="tool-label">Open</span></a>
      {/if}
    </span>
  </header>
  <div class="strip" bind:this={scroller} {@attach resize} onscroll={onScroll} data-testid="row-scroller" data-placed={placed}>
    <ul class="cards" aria-label="{where}, oldest first">
      {#each cards as m, i (m.id)}
        {@const gap = i > 0 ? gapLabel(m.sent_at, cards[i - 1]!.sent_at) : undefined}
        {@const other = marked.has(m.id) ? undefined : rowOf(m.id)}
        {@const faint = !marked.has(m.id) && (other !== undefined || (!!me && (m.mentions?.includes(me) ?? false)))}
        <li class:arrive={pinned && store.arrived.has(m.id)} class:gapped={!!gap} data-id={m.id}>
          {#if gap}<span class="gap" aria-hidden="true"><span>{gap}</span></span>{/if}
          <MessageCard {m} {members} parent={m.reply_to ? store.messages.get(m.reply_to) : undefined} parentHref={m.reply_to ? href(m.reply_to) : undefined}
            mark={marked.has(m.id) ? 'mention' : faint ? 'faint' : undefined} {match}
            toRow={other ? () => onToRow(other) : undefined}
            onReplies={store.replied.has(m.id) ? () => onReplies(row, m) : undefined}
            onReply={canReply ? () => onReply?.(row, m) : undefined} answering={answering === m.id}
            open={open.has(m.id)} onToggle={() => store.toggleOpen(row.id, m.id)}
            tabindex={tabStop === m.id ? 0 : -1} rowId={row.id} onfocus={() => onCardFocus(row.id, m.id)} />
        </li>
      {/each}
    </ul>
  </div>
  {#if store.isLoading(row, 'older')}<p class="loading older" role="status">Loading older…</p>{/if}
  {#if store.isLoading(row, 'newer')}<p class="loading newer" role="status">Loading newer…</p>{/if}
</article>

<style>
  .arow { position: relative; box-sizing: border-box; padding: 10px 0 12px; border-bottom: 1px solid var(--line); scroll-snap-align: start; }
  .rh { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: var(--tap); padding: 0 16px; }
  .glyph { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; color: var(--ink-muted); }
  .where { flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-md); font-weight: 700; }
  .says { flex: 1; min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--ink-muted); }
  .by { color: var(--ink); font-weight: 600; }
  .tools { flex: none; display: inline-flex; gap: 4px; margin-left: auto; }
  .tool { display: inline-flex; align-items: center; gap: 6px; min-height: var(--tap); padding: 0 10px; border: 1px solid transparent; border-radius: var(--r-full); background: none; color: var(--ink-muted); font-size: var(--fs-sm); font-weight: 600; text-decoration: none; cursor: pointer; }
  .tool:hover { background: var(--accent-soft); color: var(--ink); }
  .tool:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  .tool[data-testid='back-to-mention'] { border-color: var(--line-strong); color: var(--accent); }
  .strip {
    position: relative; overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: contain;
    scroll-snap-type: x proximity; scroll-padding-inline-start: var(--inset); scrollbar-width: thin;
    padding: 6px 0 8px;
  }
  .cards { display: flex; align-items: flex-start; gap: 10px; width: max-content; margin: 0; padding: 0 16px; list-style: none; }
  .cards li { position: relative; display: flex; flex: none; }
  /* A gap of over an hour: a slim divider between the two cards, saying how long. */
  .cards li.gapped { margin-left: 18px; }
  .gap { position: absolute; top: 6px; bottom: 6px; left: -28px; width: 28px; display: flex; justify-content: center; pointer-events: none; }
  .gap::before { content: ''; width: 1px; height: 100%; background: var(--line-strong); }
  .gap span { position: absolute; top: 50%; transform: translateY(-50%); padding: 2px 4px; border-radius: var(--r-sm); background: var(--surface); color: var(--ink-muted); font-size: var(--fs-xs); font-weight: 600; white-space: nowrap; }
  /* Over the strip, not in it: what it holds stays where it is while more is read. */
  .loading { position: absolute; bottom: 16px; margin: 0; padding: 2px 10px; border: 1px solid var(--line); border-radius: var(--r-full); background: var(--surface-raised); color: var(--ink-muted); font-size: var(--fs-xs); white-space: nowrap; }
  .loading.older { left: 16px; }
  .loading.newer { right: 16px; }
  @media (max-width: 599px) { .tool-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; } .tool { padding: 0; width: var(--tap); justify-content: center; } }
  @media (prefers-reduced-motion: no-preference) {
    .arrive { animation: k-arrive 320ms var(--ease); }
  }
  @keyframes k-arrive { from { opacity: 0; } }
</style>
