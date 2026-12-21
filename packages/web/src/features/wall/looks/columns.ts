import "@razzia/web/features/wall/looks/columns.css"
import type {
  LookCard,
  LookContext,
  LookGroup,
  LookHandle,
  LookModule,
} from "@razzia/web/features/wall/looks/kit"

// Columns by group, ported from the lab's v06 ("What stopped you", task 0018):
// one column per group. Each new idea drops into its column from the top and
// lands on the stack with a small bounce, and the column's count goes up; the
// stacks grow from the floor, so the tallest column is the group most ideas
// went to. A narrow lane holds the ideas sent without a group, while there are
// some.
//
// Every idea on screen is whole (the lab squeezed a full column until only
// first lines showed). A column holds as many ideas as fit, the newest on top.
// When a new idea comes to a full column, the oldest ones there sink through
// the floor to make room; a column with more ideas than fit turns its pages
// every 12 seconds, the page on show falling through the floor and the next
// older one dropping in, and its count still says how many it holds.

// The lanes' span, the gap between lanes, and the narrow lane's width.
const X0 = 96
const X1 = 1824
const CGAP = 30
const NONE_W = 330
// The column heads, the coloured rule under each (the mouth of the column),
// the stack's top (a card above it is hidden, so cards drop in from there) and
// the floor the stacks stand on, under the lab's heading. A taller heading
// moves all but the floor down.
const HEAD_Y = 184
const RULE_Y = 235
const STACK_Y = 240
const FLOOR = 1000
const HEADING_BOTTOM = 172
// Kept clear under the mouth, and between cards.
const ROOM = 4
const GAP = 8
const FONT = 28
// Pixels a second squared: a 1080 px wall about two metres tall. A landing
// card keeps this much of its speed as it bounces back up.
const GRAVITY = 5200
const KEEP = 0.2
// How much a card grows when it is lifted out, at most.
const BIG = 2.5
const PAGE_MS = 12_000
// A page dropping in falls one card after another, from the bottom.
const DROP_STAGGER = 140
const NONE_KEY = "none"
const NONE_COLOR = "var(--rz-text-muted)"

interface Item {
  card: LookCard
  lane: Lane
  node: HTMLDivElement
  y: number
  vy: number
  ty: number
  h: number
  moving: boolean
  // Dropping in as a new idea: the count goes up when it lands.
  arriving: boolean
  // On the page its column shows.
  shown: boolean
  // Falling through the floor, off the page.
  leaving: boolean
}

interface Lane {
  key: string
  group: LookGroup | null
  col: HTMLDivElement
  name: HTMLSpanElement
  countBox: HTMLSpanElement
  num: HTMLSpanElement
  pager: HTMLSpanElement
  stack: HTMLDivElement
  // Oldest first.
  items: Item[]
  count: number
  x: number
  w: number
  // The pages, the newest first, each one oldest first (from the floor up).
  pages: Item[][]
  page: number
}

interface Focus {
  item: Item
  big: HTMLDivElement
  scrim: HTMLDivElement
  frames: Keyframe[]
  done: () => void
}

// The column's pages: as many ideas as fit on each, the newest page first.
const paginate = (items: readonly Item[], room: number): Item[][] => {
  const pages: Item[][] = []
  let page: Item[] = []
  let used = 0

  for (const item of [...items].reverse()) {
    const need = page.length ? used + GAP + item.h : item.h

    if (page.length && need > room) {
      pages.push(page.reverse())
      page = [item]
      used = item.h
    } else {
      page.push(item)
      used = need
    }
  }

  if (page.length) {
    pages.push(page.reverse())
  }

  return pages
}

const mount = (ctx: LookContext): LookHandle => {
  const shift = Math.max(0, Math.round(ctx.top - HEADING_BOTTOM))
  const stackY = STACK_Y + shift
  const floor = FLOOR - stackY
  const room = floor - ROOM
  const layer = ctx.el("div", "wall-cols wall-cols-still")

  layer.style.setProperty("--head-y", `${HEAD_Y + shift}px`)
  layer.style.setProperty("--rule-y", `${RULE_Y + shift}px`)
  layer.style.setProperty("--stack-y", `${stackY}px`)

  if (ctx.reduced) {
    layer.classList.add("wall-cols-reduced")
  }

  ctx.root.append(layer)

  const fillText = (box: HTMLElement, card: LookCard) => {
    box.textContent = card.text

    if (card.name) {
      box.append(" ", ctx.el("span", "wall-cols-by", `— ${card.name}`))
    }
  }

  // Hidden copies to measure in, so each card's place and each head's size
  // are known before anything moves.
  const measure = ctx.el("div", "wall-cols-card wall-cols-measure")
  const measureIn = ctx.el("div", "wall-cols-in")
  const measureText = ctx.el("p", "wall-cols-text")
  const nameMeasure = ctx.el(
    "span",
    "wall-cols-name wall-cols-name-measure wall-cols-measure",
  )

  measure.setAttribute("aria-hidden", "true")
  nameMeasure.setAttribute("aria-hidden", "true")
  measureIn.append(measureText)
  measure.append(measureIn)
  layer.append(measure, nameMeasure)

  const heights = new Map<string, number>()

  const heightOf = (card: LookCard, width: number) => {
    const key = `${card.id}:${Math.round(width)}`
    const known = heights.get(key)

    if (known !== undefined) {
      return known
    }

    measure.style.width = `${width}px`
    fillText(measureText, card)

    const height = measure.offsetHeight

    heights.set(key, height)

    return height
  }

  // ---- Lanes: the groups in their order, then the lane for no group.
  const lanes = new Map<string, Lane>()

  const makeLane = (key: string, group: LookGroup | null): Lane => {
    const col = ctx.el("div", "wall-cols-col")
    const head = ctx.el("div", "wall-cols-head")
    const name = ctx.el(
      "span",
      "wall-cols-name",
      group ? group.label : ctx.text.ungrouped,
    )
    const countBox = ctx.el("span", "wall-cols-count")
    const num = ctx.el("span", null, "0")
    const stack = ctx.el("div", "wall-cols-stack")
    const pager = ctx.el("span", "wall-cols-pager")

    col.style.setProperty("--c", group ? group.color : NONE_COLOR)
    col.dataset.wallColumn = key
    countBox.append(num)
    head.append(name, countBox)
    col.append(
      head,
      ctx.el("div", "wall-cols-rule"),
      stack,
      ctx.el("div", "wall-cols-floor"),
      pager,
    )
    layer.append(col)

    return {
      key,
      group,
      col,
      name,
      countBox,
      num,
      pager,
      stack,
      items: [],
      count: 0,
      x: 0,
      w: 0,
      pages: [],
      page: 0,
    }
  }

  for (const group of ctx.groups) {
    lanes.set(String(group.index), makeLane(String(group.index), group))
  }

  // The head's name at the largest size that fits beside its count.
  const fitName = (lane: Lane) => {
    nameMeasure.textContent = lane.name.textContent
    nameMeasure.style.width = `${Math.max(80, Math.round(lane.w - 96))}px`
    lane.name.style.fontSize = `${ctx.fit(nameMeasure, { min: 24, max: 40 })}px`
  }

  // ---- The physics: gravity down, a damped bounce on landing, a spring when
  // a card must rise.
  let stopFrames: (() => void) | null = null
  let last = 0

  const apply = (item: Item) => {
    item.node.style.transform = `translateY(${item.y.toFixed(2)}px)`
  }

  const snap = (item: Item) => {
    item.y = item.ty
    item.vy = 0
    item.moving = false
    apply(item)
  }

  const landed = (lane: Lane) =>
    lane.items.filter((item) => !item.arriving).length

  const setCount = (lane: Lane, animate: boolean) => {
    const count = landed(lane)

    if (count === lane.count) {
      return
    }

    const up = count > lane.count

    lane.count = count

    if (!animate || ctx.reduced) {
      lane.num.textContent = String(count)

      return
    }

    // The old number rolls away and the new one rolls in.
    const old = lane.num
    const next = ctx.el("span", null, String(count))
    const way = up ? 1 : -1
    const easing = "cubic-bezier(.3,0,.2,1)"

    lane.countBox.append(next)
    lane.num = next
    old.animate(
      [
        { translate: "0 0", opacity: 1 },
        { translate: `0 ${-way * 0.9}em`, opacity: 0 },
      ],
      { duration: 340, easing, fill: "forwards" },
    )
    next.animate(
      [
        { translate: `0 ${way * 0.9}em`, opacity: 0 },
        { translate: "0 0", opacity: 1 },
      ],
      { duration: 340, easing },
    )
    ctx.timeout(() => {
      old.remove()
    }, 360)
  }

  // First touch: the column counts it.
  const land = (item: Item) => {
    item.arriving = false
    setCount(item.lane, true)
  }

  // Off the page. A new idea pushed off before it landed still counts.
  const hide = (item: Item) => {
    if (item.arriving) {
      land(item)
    }

    item.shown = false
    item.leaving = false
    item.moving = false
    item.node.classList.add("wall-cols-off")
  }

  const step = (item: Item, dt: number) => {
    if (item.y <= item.ty + 0.01) {
      // At or above its place: it falls.
      item.vy += GRAVITY * dt
      item.y += item.vy * dt

      if (item.y < item.ty) {
        return
      }

      item.y = item.ty

      if (item.leaving) {
        hide(item)

        return
      }

      if (item.vy > 150) {
        item.vy = -item.vy * KEEP
      } else {
        item.vy = 0
        item.moving = false
      }

      if (item.arriving) {
        land(item)
      }

      return
    }

    // Below its place (the stack loosened): a spring lifts it without
    // overshoot.
    const stiffness = 240
    const damping = 2 * Math.sqrt(stiffness)

    item.vy += (-stiffness * (item.y - item.ty) - damping * item.vy) * dt
    item.y += item.vy * dt

    if (Math.abs(item.y - item.ty) < 0.3 && Math.abs(item.vy) < 6) {
      snap(item)
    }
  }

  const tick = (now: number) => {
    const dt = last ? Math.min(0.034, (now - last) / 1000) : 1 / 60
    let busy = false

    last = now

    for (const lane of lanes.values()) {
      for (const item of lane.items) {
        if (item.moving) {
          step(item, dt)
          apply(item)
          busy ||= item.moving
        }
      }
    }

    if (!busy && stopFrames) {
      stopFrames()
      stopFrames = null
    }
  }

  const wake = () => {
    if (stopFrames || ctx.reduced) {
      return
    }

    last = 0
    stopFrames = ctx.onFrame(tick)
  }

  const paintPager = (lane: Lane) => {
    const count = lane.pages.length

    lane.pager.hidden = count < 2
    lane.pager.textContent = count < 2 ? "" : `${lane.page + 1} / ${count}`
  }

  // Puts a column's page in place: the cards on it rest from the floor up,
  // cards that left it fall through the floor, and cards that joined it drop
  // in from the mouth, the lowest first.
  const settle = (lane: Lane, instant: boolean) => {
    lane.pages = paginate(lane.items, room)
    lane.page = Math.max(0, Math.min(lane.page, lane.pages.length - 1))

    const page = new Set(lane.pages.at(lane.page) ?? [])
    let bottom = floor
    let rank = 0

    for (const [index, item] of [...page].entries()) {
      item.ty = bottom - item.h
      bottom = item.ty - GAP
      // The lower card is in front.
      item.node.style.zIndex = String(500 - index)
    }

    for (const item of lane.items) {
      if (!page.has(item)) {
        if (item.shown && instant) {
          hide(item)
        } else if (item.shown) {
          item.leaving = true
          item.ty = floor + 8
          item.moving = true
        }

        continue
      }

      item.leaving = false

      if (!item.shown) {
        item.shown = true
        item.node.classList.remove("wall-cols-off")

        if (instant) {
          snap(item)
        } else {
          item.y = -item.h - 4 - rank * DROP_STAGGER
          item.vy = 380
          item.moving = true
          rank += 1
          apply(item)
        }
      } else if (instant) {
        snap(item)
      } else if (!item.arriving && Math.abs(item.y - item.ty) > 0.25) {
        item.moving = true
      }
    }

    paintPager(lane)

    if (!instant) {
      wake()
    }
  }

  // Places every lane; with the lane for no group the others narrow. Says
  // whether the lanes changed.
  let laneSignature = ""

  const arrange = (instant: boolean, fresh: Lane | null) => {
    const signature = [...lanes.keys()].join()

    if (signature === laneSignature) {
      return false
    }

    laneSignature = signature

    const groupLanes = ctx.groups.length
    const none = lanes.has(NONE_KEY)
    const span = X1 - X0
    const width = none
      ? (span - NONE_W - groupLanes * CGAP) / groupLanes
      : (span - (groupLanes - 1) * CGAP) / groupLanes
    let index = 0

    for (const lane of lanes.values()) {
      if (lane.key !== NONE_KEY) {
        lane.x = X0 + index * (width + CGAP)
        lane.w = width
        index += 1
      } else if (groupLanes) {
        lane.x = X1 - NONE_W
        lane.w = NONE_W
      } else {
        lane.x = X0
        lane.w = span
      }

      if (lane === fresh) {
        lane.col.classList.add("wall-cols-hold")
        lane.col.style.opacity = "0"
      }

      lane.col.style.left = `${lane.x}px`
      lane.col.style.width = `${lane.w}px`
      fitName(lane)
    }

    if (fresh) {
      // Commits its place before it fades in.
      void fresh.col.offsetWidth
      fresh.col.classList.remove("wall-cols-hold")
      fresh.col.style.opacity = ""
    }

    for (const lane of lanes.values()) {
      for (const item of lane.items) {
        item.h = heightOf(item.card, lane.w)
      }

      settle(lane, instant)
    }

    return true
  }

  // ---- Pages: every full column turns together, while nothing is lifted
  // out. An arrival or a removal starts the wait again.
  let pageRound = 0
  let focus: Focus | null = null
  let closing: Focus | null = null

  const schedulePaging = () => {
    pageRound += 1

    const round = pageRound

    if (![...lanes.values()].some((lane) => lane.pages.length > 1)) {
      return
    }

    ctx.timeout(() => {
      if (round !== pageRound) {
        return
      }

      if (!focus) {
        for (const lane of lanes.values()) {
          if (lane.pages.length > 1) {
            lane.page = (lane.page + 1) % lane.pages.length
            settle(lane, ctx.reduced)
          }
        }
      }

      schedulePaging()
    }, PAGE_MS)
  }

  // ---- Cards.
  const byId = new Map<string, Item>()

  const build = (card: LookCard, lane: Lane): Item => {
    const node = ctx.el("div", "wall-cols-card wall-cols-off")
    const inner = ctx.el("div", "wall-cols-in")
    const text = ctx.el("p", "wall-cols-text")
    const remove = ctx.el("button", "wall-cols-remove", "×")

    node.dataset.wallCard = card.id
    fillText(text, card)
    inner.append(text)
    remove.type = "button"
    remove.dataset.wallRemove = card.id
    remove.setAttribute("aria-label", ctx.text.remove)
    remove.addEventListener("click", (event) => {
      event.stopPropagation()
      ctx.requestRemove(card.id)
    })
    node.append(inner, remove)
    node.addEventListener("click", () => {
      ctx.requestPin(card.id)
    })

    return {
      card,
      lane,
      node,
      y: 0,
      vy: 0,
      ty: 0,
      h: 0,
      moving: false,
      arriving: false,
      shown: false,
      leaving: false,
    }
  }

  // ---- Lifted out: a big copy in front of a dimmed wall.
  const openFocus = (id: string) => {
    closeFocus(true)

    const item = byId.get(id)

    if (!item) {
      return
    }

    const { lane } = item
    const scale = Math.min(BIG, 1560 / lane.w, 700 / Math.max(1, item.h))
    const width = lane.w * scale
    const left = (ctx.W - width) / 2
    const top = (ctx.H - item.h * scale) / 2 + 30
    const scrim = ctx.el("div", "wall-cols-scrim")
    const big = ctx.el("div", "wall-cols-card wall-cols-big")
    const inner = ctx.el("div", "wall-cols-in")
    const text = ctx.el("p", "wall-cols-text")
    const label = ctx.el(
      "span",
      "wall-cols-big-label",
      lane.group ? lane.group.label : ctx.text.ungrouped,
    )
    const close = () => {
      ctx.requestPin(null)
    }

    big.dataset.wallPinned = id
    big.style.setProperty("--c", lane.group ? lane.group.color : NONE_COLOR)
    big.style.setProperty("--k", String(scale))
    big.style.left = `${left}px`
    big.style.top = `${top}px`
    big.style.width = `${width}px`
    fillText(text, item.card)
    text.style.fontSize = `${FONT * scale}px`
    inner.append(text)
    big.append(inner, label)
    scrim.addEventListener("click", close)
    big.addEventListener("click", close)
    layer.append(scrim, big)

    const dx = lane.x - left
    const dy = stackY + (item.shown ? item.y : 0) - top
    const frames: Keyframe[] = [
      {
        transform: `translate(${dx}px,${dy}px) scale(${1 / scale})`,
        offset: 0,
        easing: "cubic-bezier(.3,0,.3,1)",
      },
      {
        transform: `translate(${dx}px,${dy - 34}px) scale(${(1 / scale) * 1.04})`,
        offset: 0.28,
        easing: "cubic-bezier(.3,.1,.2,1)",
      },
      { transform: "translate(0px,0px) scale(1)", offset: 1 },
    ]

    item.node.style.visibility = "hidden"

    if (!ctx.reduced) {
      big.animate(frames, { duration: 820 })
      scrim.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 460,
        easing: "ease-out",
      })
      label.animate(
        [
          { opacity: 0, translate: "0 10px" },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: 320, delay: 640, easing: "ease-out", fill: "backwards" },
      )
    }

    focus = {
      item,
      big,
      scrim,
      frames,
      done: () => {
        // Replaced as it closes.
      },
    }
  }

  function closeFocus(now: boolean) {
    if (!focus) {
      return
    }

    const gone = focus

    focus = null
    delete gone.big.dataset.wallPinned
    gone.done = () => {
      gone.big.remove()
      gone.scrim.remove()
      gone.item.node.style.visibility = ""

      if (closing === gone) {
        closing = null
      }
    }

    if (now || ctx.reduced || !gone.item.node.isConnected) {
      gone.done()

      return
    }

    closing = gone
    gone.scrim.style.pointerEvents = "none"
    gone.big.animate(gone.frames, {
      duration: 680,
      direction: "reverse",
      fill: "forwards",
    })
    gone.scrim.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 500,
      easing: "ease-in",
      fill: "forwards",
    })
    ctx.timeout(gone.done, 680)
  }

  // ---- Closed: the column most ideas went to is lit.
  let closed = false

  const paintLead = () => {
    const counts = [...lanes.values()]
      .filter((lane) => lane.group !== null)
      .map((lane) => lane.items.length)
    const most = Math.max(0, ...counts)

    for (const lane of lanes.values()) {
      lane.col.classList.toggle(
        "wall-cols-lead",
        closed && most > 0 && lane.group !== null && lane.items.length === most,
      )
    }
  }

  arrange(true, null)

  if (!ctx.reduced) {
    ctx.timeout(() => {
      layer.classList.remove("wall-cols-still")
    }, 50)
  }

  return {
    add: (card, { instant }) => {
      if (byId.has(card.id)) {
        return
      }

      const quiet = instant || ctx.reduced
      const group = ctx.group(card.group)
      const key = group ? String(group.index) : NONE_KEY
      const known = lanes.get(key)
      const lane = known ?? makeLane(key, null)

      if (!known) {
        lanes.set(key, lane)
      }

      const item = build(card, lane)

      byId.set(card.id, item)
      lane.items.push(item)
      lane.stack.append(item.node)

      if (!arrange(quiet, known ? null : lane)) {
        item.h = heightOf(card, lane.w)
      }

      // A new idea brings its column back to the newest page.
      lane.page = 0
      item.arriving = !quiet
      settle(lane, quiet)

      if (quiet) {
        setCount(lane, false)
      }

      if (closed) {
        paintLead()
      }

      schedulePaging()
    },
    // A new idea falls into its place: the place, not where it is falling.
    place: (id) => {
      const item = byId.get(id)

      if (!item?.shown || item.leaving) {
        return null
      }

      return {
        left: item.lane.x,
        top: stackY + item.ty,
        width: item.lane.w,
        height: item.h,
        font: FONT,
      }
    },
    remove: (id) => {
      const item = byId.get(id)

      if (!item) {
        return
      }

      byId.delete(id)

      if (focus?.item === item) {
        closeFocus(true)
      }

      if (closing?.item === item) {
        closing.done()
      }

      const { lane } = item

      lane.items.splice(lane.items.indexOf(item), 1)
      item.moving = false
      setCount(lane, true)

      const after = () => {
        if (
          lane.key === NONE_KEY &&
          !lane.items.length &&
          lanes.get(NONE_KEY) === lane
        ) {
          lanes.delete(NONE_KEY)

          if (ctx.reduced) {
            lane.col.remove()
          } else {
            lane.col.style.opacity = "0"
            ctx.timeout(() => {
              lane.col.remove()
            }, 420)
          }

          arrange(ctx.reduced, null)
        } else {
          settle(lane, ctx.reduced)
        }

        if (closed) {
          paintLead()
        }

        schedulePaging()
      }

      if (ctx.reduced || !item.shown) {
        item.node.remove()
        after()

        return
      }

      // It slides out sideways; the cards above drop into the gap.
      item.node.style.pointerEvents = "none"
      item.node.animate(
        [
          { translate: "0 0", opacity: 1 },
          { translate: `${Math.round(lane.w * 0.5)}px 0`, opacity: 0 },
        ],
        {
          duration: 400,
          easing: "cubic-bezier(.4,0,.7,.4)",
          fill: "forwards",
        },
      )
      ctx.timeout(() => {
        item.node.remove()
      }, 420)
      ctx.timeout(after, 160)
    },
    pin: (id) => {
      if (id) {
        openFocus(id)
      } else {
        closeFocus(false)
      }
    },
    setClosed: (on) => {
      closed = on
      paintLead()
    },
    destroy: () => {
      stopFrames?.()
      stopFrames = null
    },
  }
}

export const columnsLook: LookModule = {
  look: "columns",
  heading: "compact",
  ownClose: false,
  mount,
}
