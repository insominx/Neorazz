import type {
  WallCard,
  WallDone,
  WallHostView,
  WallLook,
  WallMine,
  WallOutcome,
  WallPhase,
  WallPhoneView,
  WallRecord,
  WallRecordWall,
  WallSendOutcome,
} from "@razzia/common/types/wall"
import {
  WALL_LIMITS,
  type CleanWallDefinition,
  cleanWallText,
  isWallLook,
  isWallNonce,
  wallGroupOf,
  wallLookFits,
  wallMinuteOf,
} from "@razzia/common/validators/wall"
import { nanoid } from "nanoid"

// Who is sending, as the room knows them. Only the name of a named card is
// ever kept with it; the client id keys the seat, in memory.
export interface WallSender {
  clientId: string
  username: string
}

export interface WallManagerOptions {
  gameSubject: string
  // Keeps the record; `false` says it could not, and the record is offered
  // again on the next change, the room's close or the server's shutdown.
  save: (_record: WallRecord) => boolean
  now?: () => number
  newId?: () => string
}

// What a send did, for the room to tell the screens it changed.
export interface WallSendResult {
  outcome: WallSendOutcome
  // The wall's cards changed (a new card, or one replaced): the host is told.
  changed: boolean
}

// What a removal did: whose phone to tell, when the seat is still known.
export interface WallRemoveResult {
  outcome: WallOutcome
  authorClientId?: string
}

interface Seat {
  // The seat's card on the wall, or null before its first send.
  cardId: string | null
  // The ids of the cards its later sends replaced (at most `PER_SEAT`).
  replaced: string[]
  mine: WallMine | null
  sends: number
  lastAt: number
  // The presenter took the seat's card down: it cannot send to this wall.
  removed: boolean
}

interface Stage {
  id: string
  prompt: string
  groups: string[]
  look: WallLook
  spotlight: boolean
  phase: WallPhase
  pinned: string | null
  cards: WallCard[]
  // Arrivals so far: the next card's `n` is one more.
  arrivals: number
  // Accepted sends on this wall, every seat together.
  sends: number
  seats: Map<string, Seat>
  // This wall's entry in the room's record.
  kept: WallRecordWall
}

const copyRecord = (record: WallRecord): WallRecord => ({
  ...record,
  walls: record.walls.map((wall) => ({
    ...wall,
    groups: [...wall.groups],
    cards: wall.cards.map((card) => ({ ...card })),
  })),
})

// What the host page draws: a copy, so nothing outside can change the stage.
const hostViewOf = (stage: Stage): WallHostView => ({
  id: stage.id,
  prompt: stage.prompt,
  groups: [...stage.groups],
  phase: stage.phase,
  look: stage.look,
  spotlight: stage.spotlight,
  pinned: stage.pinned,
  cards: stage.cards.map((card) => ({ ...card })),
})

const keptCardOf = ({ id, text, group, name, at }: WallCard) => ({
  id,
  text,
  ...(group === undefined ? {} : { group }),
  ...(name === undefined ? {} : { name }),
  at,
})

/**
 * One lecture room's idea wall: the wall on the stage, the walls that closed,
 * the room's record, and each seat's card and limits. It knows nothing of the
 * quiz, the polls, the sockets or storage; the room decides when a wall may
 * start, hands it a save function, and tells the screens what changed.
 *
 * Nothing about a card is logged here. The seats (client id to card) and the
 * nonces are kept apart from the record, in memory, and are never saved.
 */
export class WallManager {
  private readonly opts: WallManagerOptions
  private readonly now: () => number
  private readonly newId: () => string
  private stage: Stage | null = null
  private record: WallRecord | null = null
  private saved = true
  // The walls that closed here, oldest first: each runs once per room.
  private done: WallDone[] = []
  // A closed wall as it was left, for a review, by its id.
  private readonly left = new Map<string, WallHostView>()
  // The walls that left the stage while they were open, with their seats and
  // limits: each waits for its slide to come back (`resume`).
  private readonly held = new Map<string, Stage>()
  // Nonce to the time its card was accepted, oldest first.
  private readonly nonces = new Map<string, number>()

  constructor(opts: WallManagerOptions) {
    this.opts = opts
    this.now = opts.now ?? Date.now
    this.newId = opts.newId ?? (() => nanoid(12))
  }

  // On the stage, open or closed: the wall holds the room.
  isActive(): boolean {
    return this.stage !== null
  }

  isOpen(): boolean {
    return this.stage?.phase === "open"
  }

  currentId(): string | null {
    return this.stage?.id ?? null
  }

  hasRun(id: string): boolean {
    return this.done.some((wall) => wall.id === id)
  }

  // It left the stage while it was open, so it can go on (`resume`).
  isHeld(id: string): boolean {
    return this.held.has(id)
  }

  isFull(): boolean {
    return this.done.length >= WALL_LIMITS.PER_ROOM
  }

  doneList(): WallDone[] {
    return this.done.map((wall) => ({ ...wall }))
  }

  isSaved(): boolean {
    return this.saved
  }

  recordId(): string | null {
    return this.record?.id ?? null
  }

  // A copy, so nothing outside can change the room's record.
  getRecord(): WallRecord | null {
    return this.record ? copyRecord(this.record) : null
  }

  /**
   * Puts a checked definition on the stage. The room has already decided that
   * it may start (nothing open, the room at rest, not run before, not full);
   * a closed wall on the stage gives way to it.
   */
  start(definition: CleanWallDefinition): void {
    // Never the case when the room follows its rules; an open wall would
    // otherwise leave without its close time.
    this.close()
    this.putAway()

    const startedAt = wallMinuteOf(this.now())
    const kept: WallRecordWall = {
      id: definition.id,
      prompt: definition.prompt,
      groups: [...definition.groups],
      startedAt,
      cards: [],
    }

    this.stage = {
      id: definition.id,
      prompt: definition.prompt,
      groups: [...definition.groups],
      look: definition.look,
      spotlight: false,
      phase: "open",
      pinned: null,
      cards: [],
      arrivals: 0,
      sends: 0,
      seats: new Map(),
      kept,
    }

    this.keep(() => {
      this.record ??= {
        id: this.newId(),
        gameSubject: this.opts.gameSubject,
        date: startedAt,
        walls: [],
      }
      this.record.walls.push(kept)
    })
  }

  /**
   * Puts a wall that left the stage open back on it, as it was: its cards,
   * look and spotlight, each phone's own card and its limits. The room has
   * decided that it may start, as for `start`. False for any other wall.
   */
  resume(id: string): boolean {
    const stage = this.held.get(id)

    if (!stage) {
      return false
    }

    this.close()
    this.putAway()
    this.held.delete(id)
    this.left.delete(id)
    this.done = this.done.filter((wall) => wall.id !== id)
    stage.phase = "open"
    this.stage = stage
    this.keep(() => {
      delete stage.kept.closedAt
    })

    return true
  }

  // Phones stop; the cards stay up. `none` when no open wall is on the stage.
  close(): WallOutcome {
    const { stage } = this

    if (stage?.phase !== "open") {
      return "none"
    }

    stage.phase = "closed"
    this.done = [...this.done, { id: stage.id, cards: stage.cards.length }]
    this.keep(() => {
      stage.kept.closedAt = wallMinuteOf(this.now())
    })

    return "accepted"
  }

  // Takes the wall off the stage. An open one closes first, and is held: it
  // goes on if it starts again. One the presenter closed stays closed.
  dismiss(): WallOutcome {
    const { stage } = this

    if (!stage) {
      return "none"
    }

    if (this.close() === "accepted") {
      stage.pinned = null
      this.held.set(stage.id, stage)
    }

    this.putAway()

    return "accepted"
  }

  // The look or the spotlight of the wall on the stage. A look the wall
  // cannot take changes nothing, not even the spotlight sent with it.
  setView(look: unknown, spotlight: unknown): WallOutcome {
    const { stage } = this

    if (!stage) {
      return "none"
    }

    if (
      (look !== undefined &&
        !(isWallLook(look) && wallLookFits(look, stage.groups.length))) ||
      (spotlight !== undefined && typeof spotlight !== "boolean")
    ) {
      return "invalid"
    }

    if (look !== undefined) {
      stage.look = look
    }

    if (spotlight !== undefined) {
      stage.spotlight = spotlight
    }

    return "accepted"
  }

  // One card at a time; null takes the pin away.
  pin(cardId: unknown): WallOutcome {
    const { stage } = this

    if (!stage) {
      return "none"
    }

    if (cardId === null) {
      stage.pinned = null

      return "accepted"
    }

    if (typeof cardId !== "string") {
      return "invalid"
    }

    if (!stage.cards.some((card) => card.id === cardId)) {
      return "notFound"
    }

    stage.pinned = cardId

    return "accepted"
  }

  // A removed card leaves the wall and the record. Its seat cannot send to
  // this wall again, open or closed. A card its author replaced while the
  // presenter's click was on its way stands for the seat's card now, so
  // sending again never outruns a removal.
  remove(target: unknown): WallRemoveResult {
    const { stage } = this

    if (!stage) {
      return { outcome: "none" }
    }

    if (typeof target !== "string") {
      return { outcome: "invalid" }
    }

    const author = [...stage.seats].find(
      ([, seat]) => seat.cardId === target || seat.replaced.includes(target),
    )
    const cardId = author?.[1].cardId ?? target
    const index = stage.cards.findIndex((card) => card.id === cardId)

    if (index < 0) {
      return { outcome: "notFound" }
    }

    const authorClientId = author?.[0]

    if (author) {
      const [, seat] = author

      seat.cardId = null
      seat.mine = null
      seat.removed = true
    }

    stage.cards.splice(index, 1)

    if (stage.pinned === cardId) {
      stage.pinned = null
    }

    if (stage.phase === "closed") {
      this.done = this.done.map((wall) =>
        wall.id === stage.id ? { ...wall, cards: stage.cards.length } : wall,
      )
    }

    this.keep(() => {
      stage.kept.cards = stage.kept.cards.filter((card) => card.id !== cardId)
    })

    return {
      outcome: "accepted",
      ...(authorClientId === undefined ? {} : { authorClientId }),
    }
  }

  // The payload's fields are read here, as the client sent them: anything may
  // be anything. The order of the checks is the contract's (ADR 0010).
  send(
    sender: WallSender,
    {
      wallId,
      text,
      group,
      named,
      nonce,
    }: {
      wallId: unknown
      text: unknown
      group: unknown
      named: unknown
      nonce: unknown
    },
  ): WallSendResult {
    const time = this.now()
    const refused = (outcome: WallSendOutcome): WallSendResult => ({
      outcome,
      changed: false,
    })

    if (
      typeof wallId !== "string" ||
      typeof text !== "string" ||
      text.length > WALL_LIMITS.RAW_TEXT ||
      !isWallNonce(nonce) ||
      (named !== undefined && typeof named !== "boolean")
    ) {
      return refused("invalid")
    }

    this.forgetOldNonces(time)

    // A send repeated after a lost reply: the first one was kept.
    if (this.nonces.has(nonce)) {
      return refused("accepted")
    }

    const { stage } = this

    if (stage?.phase !== "open" || stage.id !== wallId) {
      return refused("closed")
    }

    const cleaned = cleanWallText(text)
    const groupIndex = wallGroupOf(group, stage.groups.length)

    if (cleaned === null || groupIndex === null) {
      return refused("invalid")
    }

    const seat = stage.seats.get(sender.clientId)

    if (seat?.removed) {
      return refused("removed")
    }

    if (seat && time - seat.lastAt < WALL_LIMITS.SPACING_MS) {
      return refused("tooFast")
    }

    if (seat && seat.sends >= WALL_LIMITS.PER_SEAT) {
      return refused("tooMany")
    }

    if (
      stage.sends >= WALL_LIMITS.SENDS ||
      (!seat?.cardId && stage.cards.length >= WALL_LIMITS.CARDS)
    ) {
      return refused("full")
    }

    const showName = named !== false
    const card: WallCard = {
      id: this.newId(),
      n: stage.arrivals + 1,
      text: cleaned,
      ...(groupIndex === undefined ? {} : { group: groupIndex }),
      ...(showName ? { name: sender.username } : {}),
      at: wallMinuteOf(time),
    }
    const replaced = seat?.cardId ?? null

    stage.arrivals += 1
    stage.sends += 1
    stage.cards = [
      ...stage.cards.filter((entry) => entry.id !== replaced),
      card,
    ]

    if (replaced !== null && stage.pinned === replaced) {
      stage.pinned = null
    }

    stage.seats.set(sender.clientId, {
      cardId: card.id,
      replaced: [
        ...(seat?.replaced ?? []),
        ...(replaced === null ? [] : [replaced]),
      ],
      mine: {
        text: cleaned,
        ...(groupIndex === undefined ? {} : { group: groupIndex }),
        named: showName,
      },
      sends: (seat?.sends ?? 0) + 1,
      lastAt: time,
      removed: false,
    })
    this.nonces.set(nonce, time)
    this.keep(() => {
      stage.kept.cards = [
        ...stage.kept.cards.filter((entry) => entry.id !== replaced),
        keptCardOf(card),
      ]
    })

    return { outcome: "accepted", changed: true }
  }

  // What the host page draws, or null with nothing on the stage.
  hostView(): WallHostView | null {
    const { stage } = this

    return stage ? hostViewOf(stage) : null
  }

  // What one phone is told: the prompt, the groups and its own card.
  phoneView(clientId: string): WallPhoneView | null {
    const { stage } = this

    if (!stage) {
      return null
    }

    const seat = stage.seats.get(clientId)

    return {
      id: stage.id,
      prompt: stage.prompt,
      groups: [...stage.groups],
      phase: stage.phase,
      mine: seat?.mine ? { ...seat.mine } : null,
      ...(seat?.removed ? { removed: true as const } : {}),
    }
  }

  // A wall that closed in this room, as it was left: from the stage while it
  // is still there, or as it left the stage. Null for any other id.
  leftView(id: string): WallHostView | null {
    const { stage } = this

    if (stage?.id === id && stage.phase === "closed") {
      return hostViewOf(stage)
    }

    const view = this.left.get(id)

    return view ? structuredClone(view) : null
  }

  // The room is closing, or the server is going down: a record that could
  // not be kept is offered once more. An open wall stays without a close
  // time, as its room closed on it.
  settle(): void {
    if (this.record && !this.saved) {
      this.saved = this.opts.save(copyRecord(this.record))
    }
  }

  // The room is gone: drop the seats and the nonces.
  stop(): void {
    this.stage = null
    this.left.clear()
    this.held.clear()
    this.nonces.clear()
  }

  // A closed wall leaving the stage is kept as it was left, for a review.
  private putAway(): void {
    const { stage } = this

    if (!stage) {
      return
    }

    if (stage.phase === "closed") {
      this.left.set(stage.id, {
        ...hostViewOf(stage),
        // A review shows the wall as it was left, without the moment's pin
        // or spotlight.
        pinned: null,
        spotlight: false,
      })
    }

    this.stage = null
  }

  // Applies a change to the record and keeps it. Every change writes the
  // whole record, so it is also the retry of a write that failed before.
  private keep(apply: () => void) {
    apply()

    if (this.record) {
      this.saved = this.opts.save(copyRecord(this.record))
    }
  }

  private forgetOldNonces(time: number) {
    for (const [nonce, acceptedAt] of this.nonces) {
      if (time - acceptedAt < WALL_LIMITS.NONCE_TTL_MS) {
        return
      }

      this.nonces.delete(nonce)
    }
  }
}
