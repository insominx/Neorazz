import "@razzia/web/features/wall/looks/feed.css"
import type {
  LookCard,
  LookContext,
  LookHandle,
  LookModule,
} from "@razzia/web/features/wall/looks/kit"

// Live feed, ported from the lab's v09 (task 0018), the motion the presenter
// judged: the room typing together. Each idea is one large line; the newest
// types itself in at the bottom with a cursor while the older lines move up,
// shrink a little and dim with age. When the wall closes, every idea rolls
// past like film credits, from the first, on a loop. With the host's controls
// up the credits take clicks, and hold still under the pointer. A screen that
// asks for reduced motion gets them a page at a time instead.

// The newest line at 44 px; older lines at 0.8 of it (scaled, so they never
// re-wrap).
const FONT_SIZE = 44
const LINE_HEIGHT = 1.18
const OLD = 0.8
const BOTTOM = 1004
const GAP = 14
const GAP_NEW = 26
// A line wholly above this has faded out under the heading.
const TOP_HIDE = 200
// The credits: where the first idea starts, and pixels a second.
const ROLL_START = 330
const ROLL_SPEED = 38
// Without motion: a page of credits ends here, where the roll's fade starts,
// and the next one takes its place this often.
const PAGE_BOTTOM = 920
const PAGE_MS = 12_000
// Where the lab's heading ended. A longer prompt moves the fades down.
const HEADING_BOTTOM = 172
const PUNCTUATION = /[.,:;!?]/u

// Letters as a reader sees them: an emoji with its skin tone or a family
// joined by zero-width joiners types in as one.
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })

const graphemes = (text: string): string[] =>
  Array.from(segmenter.segment(text), ({ segment }) => segment)

interface Line {
  card: LookCard
  node: HTMLDivElement
  side: HTMLDivElement
  body: HTMLDivElement
  text: HTMLSpanElement
  name: HTMLSpanElement | null
  height: number
  sideHeight: number
  y: number
  scale: number
  age: number
  leaving: boolean
}

interface Typing {
  key: string
  chars: HTMLSpanElement[]
  cursor: HTMLSpanElement
  times: number[]
  index: number
  start: number
  delay: number
  done: (_typing: Typing, _now: boolean) => void
}

interface TypingRequest {
  key: string
  target: HTMLElement
  host: HTMLElement
  text: string
  fast: boolean
  done: Typing["done"]
}

interface Credits {
  box: HTMLDivElement
  roll: HTMLDivElement
  y: number
  last: number | null
  copyHeight: number
  stop: (() => void) | null
  // The pointer rests on the roll.
  hovered: boolean
  // Without motion: the ideas on each page, and the page that shows.
  pages: HTMLElement[][]
  page: number
}

const mount = (ctx: LookContext): LookHandle => {
  const shift = Math.max(0, Math.round(ctx.top - HEADING_BOTTOM))
  const topHide = TOP_HIDE + shift
  const rollStart = ROLL_START + shift
  let dead = false

  const layer = ctx.el("div", "wall-feed")

  layer.style.setProperty("--feed-shift", `${shift}px`)

  if (ctx.reduced) {
    layer.classList.add("wall-feed-reduced")
  }

  ctx.root.append(layer)

  const feed = ctx.el("div", "wall-feed-lines")
  const focusMeasure = ctx.el("div", "wall-feed-focus-body wall-feed-measure")

  focusMeasure.setAttribute("aria-hidden", "true")
  layer.append(feed, focusMeasure)

  // In arrival order.
  const lines: Line[] = []
  // The newest line's cursor, blinking a few times after it has typed.
  let blinking: HTMLSpanElement | null = null

  const live = () => lines.filter((line) => !line.leaving)
  const find = (id: string) =>
    lines.find((line) => line.card.id === id && !line.leaving) ?? null

  // The name and the group under a pinned idea or a credit.
  const meta = (card: LookCard, className: string) => {
    const group = ctx.group(card.group)

    if (!card.name && !group) {
      return null
    }

    const node = ctx.el("p", className)

    if (card.name) {
      node.append(ctx.el("span", "name", card.name))
    }

    if (card.name && group) {
      node.append(" · ")
    }

    if (group) {
      const label = ctx.el("span", "group", group.label)

      label.style.setProperty("--group", group.color)
      node.append(label)
    }

    return node
  }

  const build = (card: LookCard): Line => {
    const node = ctx.el("div", "wall-feed-line wall-feed-fresh")
    const side = ctx.el("div", "wall-feed-side")
    const remove = ctx.el("button", "wall-feed-remove", "×")

    node.dataset.wallCard = card.id
    remove.type = "button"
    remove.dataset.wallRemove = card.id
    remove.setAttribute("aria-label", ctx.text.remove)
    remove.addEventListener("click", (event) => {
      event.stopPropagation()
      ctx.requestRemove(card.id)
    })
    side.append(remove)

    const group = ctx.group(card.group)

    if (group) {
      const label = ctx.el("span", "wall-feed-group", group.label)

      label.style.setProperty("--group", group.color)
      side.append(label)
    }

    node.append(side)

    const body = ctx.el("div", "wall-feed-body")
    const text = ctx.el("span", "wall-feed-text", card.text)

    // Where the spotlight hands the idea's words over.
    text.dataset.wallText = ""
    const name = card.name ? ctx.el("span", "wall-feed-name", card.name) : null

    body.append(text)

    if (name) {
      body.append(name)
    }

    body.addEventListener("click", () => {
      ctx.requestPin(card.id)
    })
    node.append(body)
    feed.append(node)

    const line: Line = {
      card,
      node,
      side,
      body,
      text,
      name,
      // Laid out at the newest size; older lines only scale it.
      height: body.offsetHeight,
      sideHeight: side.offsetHeight,
      y: 0,
      scale: 1,
      age: 0,
      leaving: false,
    }

    lines.push(line)

    return line
  }

  // ---- Typing: one shared frame loop reveals letters on every line that types.
  const typing: Typing[] = []
  let stopFrames: (() => void) | null = null

  const plan = (chars: readonly string[], seed: number, fast: boolean) => {
    const random = ctx.rng(seed)
    let at = 0

    return chars.map((char) => {
      const when = at

      at += fast ? 11 + random() * 9 : 26 + random() * 22

      if (!fast && char === " ") {
        at += random() * 36
      }

      if (!fast && PUNCTUATION.test(char)) {
        at += 140
      }

      return when
    })
  }

  const placeCursor = (job: Typing) => {
    const char = job.chars.at(Math.max(0, job.index - 1))

    if (!char) {
      return
    }

    const left = job.index
      ? char.offsetLeft + char.offsetWidth
      : char.offsetLeft

    job.cursor.style.transform = `translate(${left}px,${char.offsetTop}px)`
  }

  const tick = (now: number) => {
    for (let index = typing.length - 1; index >= 0; index -= 1) {
      const job = typing[index]

      if (!job.start) {
        job.start = now + job.delay
      }

      const elapsed = now - job.start
      let moved = false

      while (job.index < job.chars.length && elapsed >= job.times[job.index]) {
        job.chars[job.index].classList.add("on")
        job.index += 1
        moved = true
      }

      if (moved) {
        placeCursor(job)
      }

      if (job.index >= job.chars.length) {
        typing.splice(index, 1)
        job.done(job, false)
      }
    }

    if (!typing.length && stopFrames) {
      stopFrames()
      stopFrames = null
    }
  }

  // Every letter is in place (unseen) from the start, so the line never
  // re-wraps while it types.
  const startTyping = ({
    key,
    target,
    host,
    text,
    fast,
    done,
  }: TypingRequest) => {
    const letters = graphemes(text)
    const chars = letters.map((letter) =>
      ctx.el("span", "wall-feed-char", letter),
    )
    const cursor = ctx.el("span", "wall-feed-cursor")

    target.replaceChildren(...chars)
    cursor.setAttribute("aria-hidden", "true")
    host.append(cursor)

    const job: Typing = {
      key,
      chars,
      cursor,
      times: plan(letters, ctx.hash(key + text), fast),
      index: 0,
      start: 0,
      delay: fast ? 120 : 260,
      done,
    }

    placeCursor(job)
    typing.push(job)
    stopFrames ??= ctx.onFrame(tick)
  }

  const stopTyping = (key: string | null, finish: boolean) => {
    for (let index = typing.length - 1; index >= 0; index -= 1) {
      const job = typing[index]

      if (key === null || job.key === key) {
        typing.splice(index, 1)

        if (finish) {
          job.done(job, true)
        } else {
          job.cursor.remove()
        }
      }
    }
  }

  const typeLine = (line: Line) => {
    line.name?.classList.add("wait")
    startTyping({
      key: line.card.id,
      target: line.text,
      host: line.body,
      text: line.card.text,
      fast: false,
      done: (job, now) => {
        // One text node again, laid out exactly as before.
        line.text.textContent = line.card.text
        line.name?.classList.remove("wait")

        const newest = live().at(-1)

        if (!now && !ctx.reduced && newest === line) {
          job.cursor.classList.add("blink")
          blinking = job.cursor
          ctx.timeout(() => {
            job.cursor.remove()

            if (blinking === job.cursor) {
              blinking = null
            }
          }, 2800)
        } else {
          job.cursor.remove()
        }
      },
    })
  }

  // ---- Layout: the newest at the bottom, each older line above the next.
  const layout = (instant: boolean) => {
    const shown = live()
    let y = BOTTOM

    for (let index = shown.length - 1, age = 0; index >= 0; index -= 1) {
      const line = shown[index]
      const scale = age === 0 ? 1 : OLD

      y -= line.height * scale
      line.y = Math.round(y)
      line.scale = scale
      line.age = age
      y -= age === 0 ? GAP_NEW : GAP
      age += 1
    }

    if (instant) {
      feed.classList.add("wall-feed-still")
    }

    const fresh: HTMLDivElement[] = []

    for (const line of shown) {
      const lineHeight = FONT_SIZE * LINE_HEIGHT * line.scale

      line.node.style.transform = `translateY(${line.y}px)`
      line.body.style.transform =
        line.scale === 1 ? "none" : `scale(${line.scale})`
      line.side.style.transform = `translateY(${Math.round((lineHeight - line.sideHeight) / 2)}px)`
      line.node.style.opacity =
        line.age === 0 ? "1" : Math.max(0.5, 0.9 - 0.045 * line.age).toFixed(3)
      line.node.classList.toggle(
        "off",
        line.y + line.height * line.scale < topHide,
      )

      if (line.node.classList.contains("wall-feed-fresh")) {
        fresh.push(line.node)
      }
    }

    // Commits the positions before the transitions come back.
    void feed.offsetWidth

    for (const node of fresh) {
      node.classList.remove("wall-feed-fresh")
    }

    if (instant) {
      feed.classList.remove("wall-feed-still")
    }
  }

  // Cards added together at rest lay out once.
  let pending = false
  let pendingInstant = true

  const schedule = (instant: boolean) => {
    pendingInstant &&= instant

    if (pending) {
      return
    }

    pending = true
    queueMicrotask(() => {
      const still = pendingInstant

      pending = false
      pendingInstant = true

      if (!dead) {
        layout(still)
      }
    })
  }

  // ---- Pinned: the idea types itself again, large, over a darkened feed.
  let focus: { id: string; overlay: HTMLDivElement } | null = null

  const closeFocus = (now: boolean) => {
    if (!focus) {
      return
    }

    const { overlay } = focus

    focus = null
    stopTyping("focus", false)

    if (now || ctx.reduced) {
      overlay.remove()

      return
    }

    overlay.classList.remove("on")
    ctx.timeout(() => {
      overlay.remove()
    }, 420)
  }

  const openFocus = (id: string) => {
    closeFocus(true)

    const line = find(id)

    if (!line) {
      return
    }

    const { card } = line
    const overlay = ctx.el("div", "wall-feed-focus")
    const body = ctx.el("div", "wall-feed-focus-body")

    overlay.dataset.wallPinned = card.id
    focusMeasure.textContent = card.text
    body.style.fontSize = `${ctx.fit(focusMeasure, { min: 56, max: 96 })}px`

    const text = ctx.el("span", null, card.text)

    body.append(text)
    overlay.append(body)

    const about = meta(card, "wall-feed-focus-meta")

    if (about) {
      overlay.append(about)
    }

    overlay.addEventListener("click", () => {
      ctx.requestPin(null)
    })
    layer.append(overlay)
    focus = { id, overlay }

    // Commits the hidden overlay so it fades in.
    void overlay.offsetWidth
    overlay.classList.add("on")

    if (!ctx.reduced) {
      startTyping({
        key: "focus",
        target: text,
        host: body,
        text: card.text,
        fast: true,
        done: (job) => {
          text.textContent = card.text
          job.cursor.remove()
        },
      })
    }
  }

  // ---- Closed: the credits roll, every idea from the first, looping.
  let credits: Credits | null = null

  // `again` marks a repeat below the first copy: seen and clicked like it, but
  // read out and tabbed to only once.
  const creditCopy = (again: boolean) => {
    const copy = ctx.el("div", "wall-feed-copy")

    if (again) {
      copy.setAttribute("aria-hidden", "true")
    }

    for (const line of live()) {
      const { id } = line.card
      const credit = ctx.el("div", "wall-feed-credit")
      const remove = ctx.el("button", "wall-feed-remove", "×")
      const text = ctx.el("p", "wall-feed-credit-text", line.card.text)

      remove.type = "button"
      remove.dataset.wallRemove = id
      remove.setAttribute("aria-label", ctx.text.remove)
      remove.addEventListener("click", () => {
        ctx.requestRemove(id)
      })
      text.addEventListener("click", () => {
        ctx.requestPin(id)
      })

      if (again) {
        remove.tabIndex = -1
      }

      credit.append(remove, text)

      const about = meta(line.card, "wall-feed-credit-meta")

      if (about) {
        credit.append(about)
      }

      copy.append(credit)
    }

    return copy
  }

  // Shows one page of the credits, whole ideas only, from the roll's start.
  const showPage = (roll: Credits) => {
    roll.page = Math.max(0, Math.min(roll.page, roll.pages.length - 1))

    for (const [index, page] of roll.pages.entries()) {
      for (const credit of page) {
        credit.classList.toggle("off", index !== roll.page)
      }
    }

    roll.y = rollStart - (roll.pages.at(roll.page)?.at(0)?.offsetTop ?? 0)
    roll.roll.style.transform = `translateY(${roll.y}px)`
  }

  const fillPages = (roll: Credits, copy: HTMLElement) => {
    roll.pages = []

    for (const credit of copy.querySelectorAll<HTMLElement>(
      ".wall-feed-credit",
    )) {
      const page = roll.pages.at(-1)
      const top = page?.at(0)?.offsetTop ?? 0

      if (
        page &&
        credit.offsetTop + credit.offsetHeight - top <= PAGE_BOTTOM - rollStart
      ) {
        page.push(credit)
      } else {
        roll.pages.push([credit])
      }
    }

    showPage(roll)
  }

  // The presenter is about to click an idea, or has tabbed to one: it waits.
  const held = (roll: Credits) =>
    ctx.presenter &&
    (roll.hovered || roll.roll.contains(document.activeElement))

  const turnPages = (roll: Credits) => {
    ctx.timeout(() => {
      if (credits !== roll) {
        return
      }

      if (roll.pages.length > 1 && !held(roll)) {
        roll.page = (roll.page + 1) % roll.pages.length
        showPage(roll)
      }

      turnPages(roll)
    }, PAGE_MS)
  }

  const fillRoll = (roll: Credits) => {
    const first = creditCopy(false)

    roll.roll.replaceChildren(first)

    if (ctx.reduced) {
      fillPages(roll, first)

      return
    }

    roll.copyHeight = first.offsetHeight

    // Enough repeats below the first that the loop never shows a gap.
    for (
      let height = roll.copyHeight;
      height > 0 && height < 2 * ctx.H;
      height += roll.copyHeight
    ) {
      roll.roll.append(creditCopy(true))
    }

    if (roll.copyHeight > 0) {
      while (roll.y <= rollStart - roll.copyHeight) {
        roll.y += roll.copyHeight
      }
    }

    roll.roll.style.transform = `translateY(${roll.y.toFixed(1)}px)`
  }

  const rollTick = (now: number) => {
    const roll = credits

    if (!roll) {
      return
    }

    const step = Math.min(64, now - (roll.last ?? now))

    roll.last = now

    if (held(roll)) {
      return
    }

    roll.y -= (ROLL_SPEED * step) / 1000

    if (roll.copyHeight > 0 && roll.y <= rollStart - roll.copyHeight) {
      roll.y += roll.copyHeight
    }

    roll.roll.style.transform = `translateY(${roll.y.toFixed(1)}px)`
  }

  // Brings an idea of the first copy to where the roll starts, unless all of it
  // already shows.
  const reveal = (roll: Credits, credit: HTMLElement) => {
    const top = roll.y + credit.offsetTop

    if (top >= rollStart && top + credit.offsetHeight <= PAGE_BOTTOM) {
      return
    }

    roll.y = rollStart - credit.offsetTop
    roll.roll.style.transform = `translateY(${roll.y.toFixed(1)}px)`
  }

  const closeCredits = (now: boolean) => {
    if (!credits) {
      return
    }

    const { box, stop } = credits

    credits = null
    stop?.()
    feed.classList.remove("away")

    if (now || ctx.reduced) {
      box.remove()

      return
    }

    box.classList.remove("on")
    ctx.timeout(() => {
      box.remove()
    }, 820)
  }

  const openCredits = () => {
    closeCredits(true)

    if (!live().length) {
      return
    }

    const box = ctx.el("div", "wall-feed-credits")
    const roll = ctx.el("div", "wall-feed-roll")

    box.dataset.wallCredits = ""
    box.append(roll)
    layer.append(box)

    const shown: Credits = {
      box,
      roll,
      y: rollStart,
      last: null,
      copyHeight: 0,
      stop: null,
      hovered: false,
      pages: [],
      page: 0,
    }

    roll.addEventListener("pointerenter", () => {
      shown.hovered = true
    })
    roll.addEventListener("pointerleave", () => {
      shown.hovered = false
    })
    // A press never takes the focus: it would hold the roll after the pointer
    // has gone.
    roll.addEventListener("mousedown", (event) => {
      event.preventDefault()
    })
    // Tabbed to an idea that is off the slide: the roll goes to it.
    roll.addEventListener("focusin", ({ target }) => {
      const credit =
        target instanceof HTMLElement
          ? target.closest<HTMLElement>(".wall-feed-credit")
          : null

      if (credit && !ctx.reduced) {
        reveal(shown, credit)
      }
    })
    credits = shown
    fillRoll(shown)
    feed.classList.add("away")

    // Commits the hidden credits so they fade in.
    void box.offsetWidth
    box.classList.add("on")

    if (ctx.reduced) {
      turnPages(shown)
    } else {
      shown.stop = ctx.onFrame(rollTick)
    }
  }

  return {
    add: (card, { instant }) => {
      if (blinking) {
        blinking.remove()
        blinking = null
      }

      const line = build(card)

      if (instant || ctx.reduced) {
        schedule(true)

        return
      }

      typeLine(line)
      // The older lines move up while the new one types.
      layout(false)
    },
    remove: (id) => {
      const line = find(id)

      if (!line) {
        return
      }

      line.leaving = true
      stopTyping(id, false)

      if (focus?.id === id) {
        closeFocus(true)
      }

      line.node.classList.add("wall-feed-gone")
      ctx.timeout(() => {
        line.node.remove()

        const index = lines.indexOf(line)

        if (index >= 0) {
          lines.splice(index, 1)
        }
      }, 420)
      ctx.timeout(
        () => {
          layout(false)
        },
        ctx.reduced ? 0 : 200,
      )

      if (credits) {
        if (live().length) {
          fillRoll(credits)
        } else {
          closeCredits(false)
        }
      }
    },
    pin: (id) => {
      if (id) {
        openFocus(id)
      } else {
        closeFocus(false)
      }
    },
    setClosed: (on) => {
      if (on) {
        stopTyping(null, true)
        openCredits()
      } else {
        closeCredits(false)
      }
    },
    destroy: () => {
      dead = true
    },
  }
}

export const feedLook: LookModule = {
  look: "feed",
  heading: "compact",
  ownClose: false,
  mount,
}
