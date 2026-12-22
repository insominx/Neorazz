import "@razzia/web/features/wall/looks/board.css"
import type {
  LookCard,
  LookContext,
  LookGroup,
  LookHandle,
  LookModule,
} from "@razzia/web/features/wall/looks/kit"

// Departure board, ported from the lab's v07 (task 0018): a split-flap board
// with one row per idea, like a station's departures: the idea, who sent it
// (when they said), its group and the time it came in. A new row flips its
// letters into place from left to right, each flap's top half falling over the
// bottom half. Past one board of ideas it turns to the next page every 12
// seconds. The board draws the prompt itself, in flaps, and its own closed
// sign.
//
// More physical than the lab's, as the presenter asked: flaps split by a
// hinge, rows on rails in a framed housing, and a flap that lands with a small
// bounce. An idea longer than the idea column carries on in the row below; a
// wide letter (Japanese, an emoji) takes two flaps.

// A flap's pitch, width, height and letter size, and the gap between lines.
interface FlapSize {
  pitch: number
  width: number
  height: number
  font: number
  gap: number
}

// A row's flaps, the title's, and the enlarged display's. A row keeps the
// lab's size, the room's smallest readable letters, so a 60-letter idea fits
// one row and 24 ideas one board; bigger flaps wrap ideas onto second rows and
// page sooner (task 0018's decision page, D6).
const ROW: FlapSize = { pitch: 20, width: 18, height: 34, font: 28, gap: 2 }
const TITLE: FlapSize = { pitch: 24, width: 22, height: 40, font: 32, gap: 6 }
const BIG: FlapSize = { pitch: 44, width: 41, height: 76, font: 64, gap: 8 }
const ROW_PITCH = ROW.height + ROW.gap
const X0 = 80
const X1 = 1840
const TITLE_Y = 36
const BOTTOM = 1046
const FROM_CELLS = 6
// The group column holds the longest label, from this up to what leaves every
// idea its row. Longer labels are cut there and printed whole, numbered, in a
// key over the rows.
const GROUP_CELLS = 8
const IDEA_CELLS = 60
// A group's label under an enlarged idea.
const FOOT_GROUP_CELLS = 30
const KEY_HEIGHT = 32
// A flap: half the time for its top half to fall, half for its back to land.
const FOLD = 120
const PAGE_MS = 12_000
// The enlarged display's letters per line.
const BIG_CELLS = 22
// Times that show how wide the room's clock can be.
const SAMPLE_TIMES = [
  "2026-01-01T00:00:00",
  "2026-01-01T11:59:00",
  "2026-01-01T12:00:00",
  "2026-01-01T23:59:00",
]
// The flap drum: a flap turns through the letters before its own, in order.
const DRUM =
  " ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;!?'’\"“”-–—()&$%/+#@"
// The second flap of a wide letter: covered by the letter before it.
const TAIL = "\u0000"
const WIDE =
  /[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6\u{20000}-\u{3FFFD}]|\p{Emoji_Presentation}|\uFE0F/u

const INK = "var(--board-ink)"
const DIM = "var(--board-dim)"
const NAME = "var(--rz-brand)"
const SIGN = "var(--rz-brand)"

// The flaps of a field take their size from the nearest of these.
const sizeFlaps = (el: HTMLElement, size: FlapSize) => {
  el.style.setProperty("--pitch", `${size.pitch}px`)
  el.style.setProperty("--flap-w", `${size.width}px`)
  el.style.setProperty("--flap-h", `${size.height}px`)
  el.style.setProperty("--flap-font", `${size.font}px`)
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })

/** A text as flaps: one letter each, a wide letter and its tail two. */
export const cellsOf = (text: string): string[] =>
  Array.from(
    segmenter.segment(text.replace(/\s/gu, " ")),
    ({ segment }) => segment,
  ).flatMap((glyph) => (WIDE.test(glyph) ? [glyph, TAIL] : [glyph]))

/**
 * Wraps flaps into lines at spaces, `widths` long (the last width for every
 * line after). A word longer than a line is cut, never inside a wide letter.
 */
export const wrapCells = (
  cells: readonly string[],
  widths: readonly number[],
): string[][] => {
  const words: string[][] = [[]]

  for (const cell of cells) {
    if (cell === " ") {
      words.push([])
    } else {
      words.at(-1)?.push(cell)
    }
  }

  const lines: string[][] = []
  let line: string[] = []
  const widthAt = () => widths.at(lines.length) ?? widths.at(-1) ?? 1

  for (const word of words.filter((entry) => entry.length)) {
    let rest = word

    while (rest.length > widthAt()) {
      if (line.length) {
        lines.push(line)
        line = []
      }

      const width = widthAt()
      const cut = rest[width] === TAIL ? width - 1 : width

      lines.push(rest.slice(0, cut))
      rest = rest.slice(cut)
    }

    if (!line.length) {
      line = [...rest]
    } else if (line.length + 1 + rest.length <= widthAt()) {
      line = [...line, " ", ...rest]
    } else {
      lines.push(line)
      line = [...rest]
    }
  }

  if (line.length) {
    lines.push(line)
  }

  return lines
}

// Cut to `size` flaps, a dot marking the cut.
const clip = (cells: readonly string[], size: number): string[] => {
  if (cells.length <= size) {
    return [...cells]
  }

  const cut = cells[size - 1] === TAIL ? size - 2 : size - 1

  return [...cells.slice(0, cut), "."]
}

const padEnd = (cells: readonly string[], size: number): string[] => [
  ...cells,
  ...Array.from({ length: Math.max(0, size - cells.length) }, () => " "),
]

const padStart = (cells: readonly string[], size: number): string[] => [
  ...Array.from({ length: Math.max(0, size - cells.length) }, () => " "),
  ...cells,
]

interface Tile {
  el: HTMLElement
  letter: HTMLElement
  ch: string
  color: string
  target: string
  targetColor: string
  seq: string[]
  next: number
  busy: boolean
  halves: HTMLElement[] | null
  perspective: number
}

interface Field {
  el: HTMLDivElement
  tiles: Tile[]
}

type FieldKind = "idea" | "from" | "group" | "time"

interface Column {
  kind: FieldKind
  cells: number
  label: string
  x: number
}

interface Item {
  card: LookCard
  lines: string[][]
}

interface Slot {
  el: HTMLDivElement
  tiles: Tile[]
  remove: HTMLButtonElement
  reader: HTMLSpanElement
  item: Item | null
  line: number
}

interface Focus {
  id: string
  scrim: HTMLDivElement
  big: HTMLDivElement
  tiles: Tile[]
}

// How a change turns: an arrival turns through more letters, slower across
// the row, than a shuffle; a sign or a count turns slowest.
type Mode = "instant" | "arrive" | "shift" | "sign" | "tick"

const MODES: Readonly<
  Record<
    Exclude<Mode, "instant">,
    { stagger: number; min: number; spread: number }
  >
> = {
  arrive: { stagger: 14, min: 3, spread: 4 },
  shift: { stagger: 5, min: 1, spread: 2 },
  sign: { stagger: 40, min: 2, spread: 3 },
  tick: { stagger: 45, min: 2, spread: 2 },
}

interface Target {
  cells: readonly string[]
  colors: string | readonly string[]
}

interface Turn {
  mode: Mode
  delay: number
  seed: string
}

interface PaintOptions {
  // The first row to change: the rows below it turn one after another.
  from?: number
  // A new idea, whose rows arrive.
  fresh?: Item | null
}

const HALVES = [
  "wall-board-h wall-board-hu",
  "wall-board-h wall-board-hd",
  "wall-board-h wall-board-fu",
  "wall-board-h wall-board-fd",
]

const mount = (ctx: LookContext): LookHandle => {
  const layer = ctx.el("div", "wall-board")
  const panel = ctx.el("div", "wall-board-panel")

  if (ctx.reduced) {
    layer.classList.add("wall-board-reduced")
  }

  sizeFlaps(layer, ROW)

  // The housing's four screws.
  for (const corner of ["tl", "tr", "bl", "br"]) {
    panel.append(ctx.el("i", `wall-board-screw wall-board-screw-${corner}`))
  }

  panel.setAttribute("aria-hidden", "true")
  layer.append(panel)
  ctx.root.append(layer)

  const upper = (text: string) => text.toLocaleUpperCase()

  // ---- The flap machine.
  const active: Tile[] = []
  let stopFrames: (() => void) | null = null

  const makeTile = (parent: HTMLElement): Tile => {
    const el = ctx.el("b", "wall-board-t")
    const letter = ctx.el("i", "wall-board-ch")

    el.append(letter)
    parent.append(el)

    return {
      el,
      letter,
      ch: " ",
      color: INK,
      target: " ",
      targetColor: INK,
      seq: [],
      next: 0,
      busy: false,
      halves: null,
      perspective: 160,
    }
  }

  const makeField = (
    parent: HTMLElement,
    count: number,
    look?: { className: string; size: FlapSize },
  ): Field => {
    const el = ctx.el("div", `wall-board-f ${look?.className ?? ""}`.trim())
    const tiles = Array.from({ length: count }, () => makeTile(el))

    if (look) {
      sizeFlaps(el, look.size)
    }

    el.setAttribute("aria-hidden", "true")
    parent.append(el)

    return { el, tiles }
  }

  const shows = (ch: string) => (ch === " " || ch === TAIL ? "" : ch)

  const paint = (tile: Tile) => {
    tile.letter.textContent = shows(tile.ch)
    tile.el.style.color = tile.color
    tile.el.classList.toggle("wall-board-wide", WIDE.test(tile.ch))
  }

  const dropHalves = (tile: Tile) => {
    for (const half of tile.halves ?? []) {
      half.remove()
    }

    tile.halves = null
    tile.letter.hidden = false
  }

  const setTile = (tile: Tile, ch: string, color: string) => {
    if (tile.busy) {
      tile.busy = false
      tile.seq = []
      dropHalves(tile)
    }

    tile.ch = ch
    tile.target = ch
    tile.color = color
    tile.targetColor = color
    paint(tile)
  }

  // One flap: the top half of this letter falls, showing the next letter's
  // top behind it, and lands as the next letter's bottom, with a small bounce.
  const fold = (tile: Tile) => {
    const to = tile.seq.shift() ?? tile.target
    const { ch: from, color: fromColor, targetColor: toColor } = tile

    if (!tile.halves) {
      tile.letter.hidden = true
      tile.halves = HALVES.map((className) => {
        const half = ctx.el("i", className)

        tile.el.append(half)

        return half
      })
    }

    const [behind, bottom, top, back] = tile.halves

    behind.textContent = shows(to)
    behind.style.color = toColor
    bottom.textContent = shows(from)
    bottom.style.color = fromColor
    top.textContent = shows(from)
    top.style.color = fromColor
    back.textContent = shows(to)
    back.style.color = toColor
    tile.el.classList.toggle("wall-board-wide", WIDE.test(to))

    const turn = `perspective(${tile.perspective}px) rotateX(`

    top.animate(
      [
        { transform: `${turn}0deg)`, filter: "brightness(1)" },
        { transform: `${turn}-90deg)`, filter: "brightness(.5)" },
      ],
      {
        duration: FOLD / 2,
        easing: "cubic-bezier(.5,0,1,.6)",
        fill: "forwards",
      },
    )
    back.animate(
      [
        { transform: `${turn}90deg)`, filter: "brightness(.55)" },
        {
          transform: `${turn}-7deg)`,
          filter: "brightness(1.05)",
          offset: 0.78,
        },
        { transform: `${turn}0deg)`, filter: "brightness(1)" },
      ],
      {
        duration: FOLD / 2 + 30,
        delay: FOLD / 2,
        easing: "cubic-bezier(0,.4,.5,1)",
        fill: "both",
      },
    )
    tile.ch = to
    tile.color = toColor
  }

  const tick = () => {
    const now = performance.now()

    for (let index = active.length - 1; index >= 0; index -= 1) {
      const tile = active[index]

      if (!tile.busy) {
        active.splice(index, 1)
      } else if (tile.next <= now && tile.seq.length) {
        fold(tile)
        tile.next = Math.max(tile.next + FOLD, now + FOLD * 0.6)
      } else if (tile.next <= now) {
        tile.busy = false
        dropHalves(tile)
        paint(tile)
        active.splice(index, 1)
      }
    }

    if (!active.length && stopFrames) {
      stopFrames()
      stopFrames = null
    }
  }

  // Turns a tile to `ch` through a few letters before it on the drum,
  // starting after `delay`.
  const flip = (
    tile: Tile,
    ch: string,
    timing: { delay: number; steps: number },
  ) => {
    const at = DRUM.indexOf(ch)
    const seq: string[] = []

    for (let step = timing.steps - 1; step >= 1; step -= 1) {
      const index =
        at >= 0
          ? (at - step + DRUM.length) % DRUM.length
          : (ctx.hash(ch) + step) % DRUM.length

      seq.push(DRUM.charAt(index))
    }

    seq.push(ch)

    // Already turning: it carries on to the new letter. A flap still falling
    // lands first.
    if (!tile.busy || !tile.seq.length) {
      tile.next = Math.max(
        tile.busy ? tile.next : 0,
        performance.now() + timing.delay,
      )
    }

    tile.seq = seq
    tile.target = ch

    if (!tile.busy) {
      tile.busy = true
      active.push(tile)
    }

    stopFrames ??= ctx.onFrame(tick)
  }

  const turn = (tiles: readonly Tile[], target: Target, how: Turn) => {
    let first = -1

    for (const [index, tile] of tiles.entries()) {
      const ch = target.cells.at(index) ?? " "
      const color =
        typeof target.colors === "string"
          ? target.colors
          : (target.colors.at(index) ?? INK)

      if (tile.target === ch && (tile.targetColor === color || ch === " ")) {
        continue
      }

      if (how.mode === "instant" || ctx.reduced) {
        setTile(tile, ch, color)

        continue
      }

      // The wave starts at the first flap that changes.
      if (first < 0) {
        first = index
      }

      const mode = MODES[how.mode]

      tile.targetColor = color
      flip(tile, ch, {
        delay: how.delay + (index - first) * mode.stagger,
        steps:
          mode.min + ((ctx.hash(`${how.seed}:${index}`) >>> 3) % mode.spread),
      })
    }
  }

  // ---- The board's fields, sized for the room's words. A wall without
  // groups has no group column, and its ideas get the room.
  const timeCells = Math.max(
    5,
    ...SAMPLE_TIMES.map((iso) => cellsOf(ctx.text.time(iso)).length),
  )
  const spare = ROW.pitch - ROW.width
  const places = Math.floor((X1 - X0 + spare) / ROW.pitch)
  const fieldAt = (place: number) => X0 + place * ROW.pitch
  const longest = Math.max(
    0,
    ...ctx.groups.map(({ label }) => cellsOf(upper(label)).length),
  )
  const groupRoom = places - IDEA_CELLS - FROM_CELLS - timeCells - 3
  const groupCells = Math.max(GROUP_CELLS, Math.min(longest, groupRoom))
  const keyed = longest > groupCells
  const groupLabel = ({ index, label }: LookGroup) =>
    clip(
      cellsOf(keyed ? `${index + 1} ${upper(label)}` : upper(label)),
      groupCells,
    )
  const others: Array<Omit<Column, "x">> = [
    { kind: "from", cells: FROM_CELLS, label: ctx.text.board.from },
    ...(ctx.groups.length
      ? [
          {
            kind: "group" as const,
            cells: groupCells,
            label: ctx.text.board.group,
          },
        ]
      : []),
    { kind: "time", cells: timeCells, label: ctx.text.board.time },
  ]
  const ideaCells =
    places - others.reduce((sum, field) => sum + field.cells + 1, 0)
  const fields: Column[] = []

  for (const field of [
    { kind: "idea" as const, cells: ideaCells, label: ctx.text.board.idea },
    ...others,
  ]) {
    const place = fields.reduce((sum, done) => sum + done.cells + 1, 0)

    fields.push({ ...field, x: fieldAt(place) })
  }

  const right = fieldAt(places) - spare

  // ---- The title: the prompt in big flaps, and the count and the closed
  // sign at the right of its first line.
  const countCells = Math.max(
    ...[1, 150].map(
      (count) => cellsOf(upper(ctx.text.board.count(count))).length,
    ),
  )
  const signCells = cellsOf(upper(ctx.text.board.closed)).length
  const countX = right - countCells * ROW.pitch + spare
  const signX = countX - (signCells + 1) * ROW.pitch
  const countY = TITLE_Y + (TITLE.height - ROW.height) / 2
  const titleSpare = TITLE.pitch - TITLE.width
  const titleLines = wrapCells(cellsOf(ctx.prompt), [
    Math.max(1, Math.floor((signX - ROW.pitch - X0) / TITLE.pitch)),
    Math.floor((right - X0 + titleSpare) / TITLE.pitch),
  ])
  let titleHeight = 0

  if (titleLines.length <= 2) {
    for (const [index, line] of titleLines.entries()) {
      const field = makeField(layer, line.length, {
        className: "wall-board-title",
        size: TITLE,
      })

      field.el.style.left = `${X0}px`
      field.el.style.top = `${TITLE_Y + index * (TITLE.height + TITLE.gap)}px`
      turn(
        field.tiles,
        { cells: line, colors: INK },
        { mode: "instant", delay: 0, seed: "title" },
      )
    }

    titleHeight = titleLines.length * (TITLE.height + TITLE.gap) - TITLE.gap
  } else {
    // A prompt too long for two lines of flaps is printed instead.
    const prompt = ctx.el("p", "wall-board-prompt", ctx.prompt)

    prompt.setAttribute("aria-hidden", "true")
    prompt.style.left = `${X0}px`
    prompt.style.top = `${TITLE_Y}px`
    prompt.style.width = `${signX - ROW.pitch - X0}px`
    layer.append(prompt)
    ctx.fit(prompt, { min: 24, max: 40 })
    titleHeight = 2 * TITLE.height + TITLE.gap
  }

  const signField = makeField(layer, signCells)
  const countField = makeField(layer, countCells)

  countField.el.style.left = `${countX}px`
  countField.el.style.top = `${countY}px`
  signField.el.style.left = `${signX}px`
  signField.el.style.top = `${countY}px`

  const keyY = TITLE_Y + titleHeight + 20
  const labelY = keyY + (keyed ? KEY_HEIGHT : 0)
  const rowsTop = labelY + 32
  const rowCount = Math.max(
    1,
    Math.floor((BOTTOM - rowsTop + ROW.gap) / ROW_PITCH),
  )

  for (const field of fields) {
    const label = ctx.el("p", "wall-board-label", field.label)

    label.style.left = `${field.x}px`
    label.style.top = `${labelY}px`
    layer.append(label)
  }

  if (keyed) {
    const key = ctx.el("p", "wall-board-label wall-board-key")

    for (const { index, label, color } of ctx.groups) {
      const entry = ctx.el("span", null, `${index + 1} ${label}`)

      entry.style.color = color
      key.append(entry)
    }

    key.style.left = `${X0}px`
    key.style.top = `${keyY}px`
    key.style.maxWidth = `${right - X0}px`
    layer.append(key)
  }

  // Which page shows, at the end of the idea column's label.
  const pager = ctx.el("p", "wall-board-label wall-board-pager")

  pager.style.right = `${ctx.W - (fields[0].x + ideaCells * ROW.pitch - spare)}px`
  pager.style.top = `${labelY}px`
  pager.hidden = true
  layer.append(pager)

  // ---- The rows.
  const items: Item[] = []
  let pages: Item[][] = [[]]
  let page = 0
  let focus: Focus | null = null

  const makeSlot = (row: number): Slot => {
    const el = ctx.el("div", "wall-board-row")
    const remove = ctx.el("button", "wall-board-remove", "×")
    const reader = ctx.el("span", "wall-board-reader")
    const slot: Slot = { el, tiles: [], remove, reader, item: null, line: 0 }

    el.style.left = `${X0 - 10}px`
    el.style.top = `${rowsTop + row * ROW_PITCH}px`
    el.style.width = `${right - X0 + 20}px`

    for (const field of fields) {
      const { el: box, tiles } = makeField(el, field.cells)

      box.style.left = `${field.x - X0 + 10}px`
      slot.tiles.push(...tiles)
    }

    remove.type = "button"
    remove.setAttribute("aria-label", ctx.text.remove)
    remove.addEventListener("click", (event) => {
      event.stopPropagation()

      if (slot.item) {
        ctx.requestRemove(slot.item.card.id)
      }
    })
    el.addEventListener("click", () => {
      if (slot.item) {
        ctx.requestPin(slot.item.card.id)
      }
    })
    el.append(reader, remove)
    layer.append(el)

    return slot
  }

  const slots = Array.from({ length: rowCount }, (_, row) => makeSlot(row))

  const blank = (size: number) => padEnd([], size)

  // A row's flaps and their colours: the idea's line, and on its first line
  // who sent it, its group and its time.
  const rowTarget = (item: Item | null, line: number): Target => {
    if (!item) {
      return { cells: blank(slots[0].tiles.length), colors: INK }
    }

    const first = line === 0
    const { card } = item
    const group = ctx.group(card.group)
    const name = first && card.name ? clip(cellsOf(card.name), FROM_CELLS) : []
    const label = first && group ? groupLabel(group) : []
    const time = first ? cellsOf(ctx.text.time(card.at)) : []
    const parts: Readonly<
      Record<FieldKind, { cells: string[]; color: string }>
    > = {
      idea: { cells: padEnd(item.lines.at(line) ?? [], ideaCells), color: INK },
      from: { cells: padEnd(name, FROM_CELLS), color: NAME },
      group: {
        cells: padEnd(label, groupCells),
        color: group?.color ?? INK,
      },
      time: {
        cells: padStart(clip(time, timeCells), timeCells),
        color: DIM,
      },
    }
    const shown = fields.map(({ kind }) => parts[kind])

    return {
      cells: shown.flatMap((part) => part.cells),
      colors: shown.flatMap((part) => part.cells.map(() => part.color)),
    }
  }

  const showRow = (
    slot: Slot,
    shown: { item: Item; line: number } | null,
    how: Turn,
  ) => {
    const item = shown?.item ?? null
    const line = shown?.line ?? 0
    const first = item !== null && line === 0

    slot.item = item
    slot.line = line
    slot.el.classList.toggle("wall-board-has", item !== null)
    slot.el.classList.toggle("wall-board-first", first)

    if (first) {
      slot.el.dataset.wallCard = item.card.id
      slot.remove.dataset.wallRemove = item.card.id
      slot.reader.textContent = item.card.text
    } else {
      delete slot.el.dataset.wallCard
      delete slot.remove.dataset.wallRemove
      slot.reader.textContent = ""
    }

    turn(slot.tiles, rowTarget(item, line), {
      ...how,
      seed: item ? `${item.card.id}:${line}` : `blank:${how.seed}`,
    })
  }

  const paginate = () => {
    pages = [[]]

    let used = 0

    for (const item of items) {
      const need = Math.min(item.lines.length, rowCount)
      const current = pages.at(-1) ?? []

      if (current.length && used + need > rowCount) {
        pages.push([item])
        used = need
      } else {
        current.push(item)
        used += need
      }
    }

    page = Math.max(0, Math.min(page, pages.length - 1))
  }

  const paintPager = () => {
    pager.hidden = pages.length < 2
    pager.textContent = `${page + 1} / ${pages.length}`
  }

  // Shows the page: every row turns to what it holds now, rows from `from`
  // down one after another; a new idea's rows arrive.
  const paintRows = (
    mode: Mode,
    { from = 0, fresh = null }: PaintOptions = {},
  ) => {
    const shown = (pages.at(page) ?? []).flatMap((item) =>
      item.lines.map((_, line) => ({ item, line })),
    )

    for (const [row, slot] of slots.entries()) {
      const target = shown.at(row) ?? null
      const arrival = target?.item === fresh ? target : null

      showRow(slot, target, {
        mode: arrival && mode !== "instant" ? "arrive" : mode,
        delay: arrival ? arrival.line * 120 : Math.max(0, row - from) * 60,
        seed: String(row),
      })
    }

    paintPager()
  }

  const paintCount = (mode: Mode) => {
    const cells = cellsOf(upper(ctx.text.board.count(items.length)))

    turn(
      countField.tiles,
      { cells: padStart(cells, countCells), colors: INK },
      { mode, delay: 0, seed: `count:${items.length}` },
    )
  }

  let closed = false

  const paintSign = (mode: Mode) => {
    turn(
      signField.tiles,
      {
        cells: closed ? cellsOf(upper(ctx.text.board.closed)) : [],
        colors: SIGN,
      },
      { mode, delay: 0, seed: "sign" },
    )
  }

  // ---- Pages: past one board, a new page every 12 seconds while nothing is
  // enlarged. A change starts the wait again.
  let pageRound = 0

  const schedulePaging = () => {
    pageRound += 1

    const round = pageRound

    if (pages.length < 2) {
      return
    }

    ctx.timeout(() => {
      if (round !== pageRound) {
        return
      }

      if (!focus) {
        page = (page + 1) % pages.length
        paintRows(ctx.reduced ? "instant" : "shift")
      }

      schedulePaging()
    }, PAGE_MS)
  }

  // ---- Enlarged: the idea on a big flap display over the dimmed board.
  const closeFocus = (now: boolean) => {
    if (!focus) {
      return
    }

    const gone = focus

    focus = null
    delete gone.big.dataset.wallPinned

    const done = () => {
      for (const tile of gone.tiles) {
        tile.busy = false
      }

      gone.scrim.remove()
      gone.big.remove()
    }

    if (now || ctx.reduced) {
      done()

      return
    }

    gone.scrim.classList.add("wall-board-gone")
    gone.big.classList.add("wall-board-gone")
    gone.scrim.style.pointerEvents = "none"
    gone.big.style.pointerEvents = "none"
    ctx.timeout(done, 300)
  }

  const openFocus = (id: string) => {
    closeFocus(true)

    const item = items.find((entry) => entry.card.id === id)

    if (!item) {
      return
    }

    const { card } = item
    const group = ctx.group(card.group)
    const lines = wrapCells(cellsOf(card.text), [BIG_CELLS])
    const footY = 48 + lines.length * (BIG.height + BIG.gap) - BIG.gap + 30
    const width = BIG_CELLS * BIG.pitch - (BIG.pitch - BIG.width) + 96
    const height = footY + ROW.height + 48
    const scrim = ctx.el("div", "wall-board-scrim")
    const big = ctx.el("div", "wall-board-big")
    const close = () => {
      ctx.requestPin(null)
    }
    const shown: Focus = { id, scrim, big, tiles: [] }
    const mode: Mode = ctx.reduced ? "instant" : "arrive"

    big.dataset.wallPinned = id
    big.style.left = `${(ctx.W - width) / 2}px`
    big.style.top = `${(ctx.H - height) / 2}px`
    big.style.width = `${width}px`
    big.style.height = `${height}px`
    scrim.addEventListener("click", close)
    big.addEventListener("click", close)

    for (const [index, line] of lines.entries()) {
      const field = makeField(big, BIG_CELLS, {
        className: "wall-board-big-line",
        size: BIG,
      })

      field.el.style.left = "48px"
      field.el.style.top = `${48 + index * (BIG.height + BIG.gap)}px`

      for (const tile of field.tiles) {
        tile.perspective = 320
      }

      shown.tiles.push(...field.tiles)
      turn(
        field.tiles,
        { cells: padEnd(line, BIG_CELLS), colors: INK },
        { mode, delay: index * 120, seed: `${id}:big:${index}` },
      )
    }

    // Under the idea, in board-size flaps: its group, its time and who sent
    // it.
    const foot: Array<{ cells: string[]; color: string }> = [
      {
        cells: group ? clip(cellsOf(upper(group.label)), FOOT_GROUP_CELLS) : [],
        color: group?.color ?? INK,
      },
      { cells: clip(cellsOf(ctx.text.time(card.at)), timeCells), color: DIM },
      {
        cells: card.name ? clip(cellsOf(card.name), FROM_CELLS) : [],
        color: NAME,
      },
    ]
    let footX = 48

    for (const [index, part] of foot.entries()) {
      if (!part.cells.length) {
        continue
      }

      const field = makeField(big, part.cells.length)

      field.el.style.left = `${footX}px`
      field.el.style.top = `${footY}px`
      footX += (part.cells.length + 1) * ROW.pitch
      shown.tiles.push(...field.tiles)
      turn(
        field.tiles,
        { cells: part.cells, colors: part.color },
        { mode, delay: 300 + index * 80, seed: `${id}:foot:${index}` },
      )
    }

    layer.append(scrim, big)
    focus = shown

    if (!ctx.reduced) {
      scrim.classList.add("wall-board-gone")
      big.classList.add("wall-board-gone")
      // Commits the hidden display so it fades in.
      void big.offsetWidth
      scrim.classList.remove("wall-board-gone")
      big.classList.remove("wall-board-gone")
    }
  }

  paintCount("instant")
  paintSign("instant")

  return {
    add: (card, { instant }) => {
      if (items.some((entry) => entry.card.id === card.id)) {
        return
      }

      const item: Item = {
        card,
        lines: wrapCells(cellsOf(card.text), [ideaCells]),
      }
      const still = instant || ctx.reduced

      items.push(item)

      const before = page

      paginate()

      // A new idea on another page: the board turns to it.
      const home = pages.findIndex((entry) => entry.includes(item))

      if (!instant) {
        page = home
      }

      if (page === home || page !== before) {
        paintRows(still ? "instant" : "shift", { fresh: item })
      } else {
        paintPager()
      }

      paintCount(still ? "instant" : "tick")
      schedulePaging()
    },
    // An idea's words rest in the idea field of the rows it takes, which
    // turn in place; it is on the board only while its page shows.
    place: (id) => {
      const rows = [...slots.entries()].filter(
        ([, slot]) => slot.item?.card.id === id,
      )
      const first = rows.at(0)

      if (!first) {
        return null
      }

      return {
        left: fields[0].x,
        top: rowsTop + first[0] * ROW_PITCH,
        width: ideaCells * ROW.pitch - spare,
        height: rows.length * ROW_PITCH - ROW.gap,
        font: ROW.font,
      }
    },
    remove: (id) => {
      const index = items.findIndex((entry) => entry.card.id === id)

      if (index < 0) {
        return
      }

      if (focus?.id === id) {
        closeFocus(true)
      }

      const row = slots.findIndex((slot) => slot.item?.card.id === id)

      items.splice(index, 1)
      paginate()
      // Every row from the removed one down turns to what comes after it.
      paintRows(ctx.reduced ? "instant" : "shift", {
        from: Math.max(0, row),
      })
      paintCount(ctx.reduced ? "instant" : "tick")
      schedulePaging()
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
      paintSign(ctx.reduced ? "instant" : "sign")
    },
    destroy: () => {
      stopFrames?.()
      stopFrames = null
      active.length = 0
    },
  }
}

export const boardLook: LookModule = {
  look: "board",
  heading: "none",
  ownClose: true,
  mount,
}
