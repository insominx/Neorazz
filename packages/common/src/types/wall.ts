// An idea wall: a deck's slide asks a prompt, every phone sends one short
// card, and the projector draws the cards (ADR 0010). It runs beside the quiz,
// the polls and the asks in a lecture room. Unlike an ask, a card is meant for
// the room: its text and name go to the host page, which draws them, and to
// the author's own phone. Never to another phone, into the lecture state, or
// into anything the deck is told.

// The looks a host draws, in order: the first is the default. A look that
// retires leaves this list, and its name still opens a wall, in the default.
export const WALL_LOOKS = ["feed", "constellation", "columns", "board"] as const

export type WallLook = (typeof WALL_LOOKS)[number]

export type WallPhase = "open" | "closed"

// A wall as a deck's slide defines it, sent with the command that starts it.
// The server checks it (ADR 0010) and resolves the look.
export interface WallDefinition {
  // A slug, as a deck poll's id.
  id: string
  prompt: string
  look?: string
  // None, or two to four labels. Group n is drawn in answer colour n.
  groups?: string[]
}

// One card on the wall, as the host page draws it.
export interface WallCard {
  // Random, made by the server, never time-ordered.
  id: string
  // Counts arrivals on this wall, from 1. A replacement is a new arrival.
  n: number
  // 1 to 60 characters on one line.
  text: string
  // The index of one of the wall's groups.
  group?: number
  // The seat's join name, from the server's player record, unless the author
  // turned "Show my name" off.
  name?: string
  // The minute it arrived in (ISO).
  at: string
}

// A phone's own card, as the phone shows it back.
export interface WallMine {
  text: string
  group?: number
  named: boolean
}

// What a phone is told: the prompt, the groups and its own card. Never
// another seat's card.
export interface WallPhoneView {
  id: string
  prompt: string
  groups: string[]
  phase: WallPhase
  mine: WallMine | null
  // The presenter took this seat's card down; it cannot send to this wall
  // again.
  removed?: true
}

// What the host page is told: everything it draws.
export interface WallHostView {
  id: string
  prompt: string
  groups: string[]
  phase: WallPhase
  look: WallLook
  spotlight: boolean
  // The card the presenter enlarged, or null.
  pinned: string | null
  // In the order they arrived.
  cards: WallCard[]
}

// A wall that closed in this room, as the lecture state carries it: a count,
// never a card.
export interface WallDone {
  id: string
  cards: number
}

export type WallOutcome =
  | "accepted"
  | "notLecture"
  | "notManager"
  | "notFound"
  | "busy"
  // Nothing is on the stage.
  | "none"
  // A definition, a look or a card id that fails the rules.
  | "invalid"
  // The presenter closed this wall here. One that left the stage while it was
  // open goes on instead.
  | "alreadyRan"
  // The room has run as many walls as it keeps.
  | "full"
  // A close or dismiss named a wall that is not the one on the stage.
  | "notCurrent"

export type WallSendOutcome =
  | "accepted"
  | "notLecture"
  | "notPlayer"
  // The wall it names is not open on the stage.
  | "closed"
  | "invalid"
  | "tooFast"
  | "tooMany"
  | "full"
  // The presenter took this seat's card down.
  | "removed"

// ── Kept: one record per room, `config/walls/<id>.json` ─────────────────────

export interface WallRecordCard {
  id: string
  text: string
  group?: number
  name?: string
  at: string
}

export interface WallRecordWall {
  id: string
  prompt: string
  groups: string[]
  startedAt: string
  // Absent while the wall is open, or if its room closed on it. A wall that
  // goes on after it left the stage loses it until it closes again.
  closedAt?: string
  // In the order they arrived; a replaced card keeps only its latest text and
  // a removed one is gone.
  cards: WallRecordCard[]
}

export interface WallRecord {
  // Random, made by the server, never the game id.
  id: string
  gameSubject: string
  // When the room's first wall started (ISO, to the minute).
  date: string
  walls: WallRecordWall[]
}

// A record in a list, without any text.
export interface WallRecordMeta {
  id: string
  gameSubject: string
  date: string
  walls: number
  cards: number
  // Its room is still open: it cannot be deleted yet.
  live: boolean
}

export type WallsListReply =
  | { outcome: "accepted"; records: WallRecordMeta[] }
  | { outcome: "unauthorized" }

export type WallRecordReply =
  | { outcome: "accepted"; record: WallRecord; live: boolean }
  | { outcome: "unauthorized" | "invalid" | "notFound" }

export type WallDeleteOutcome =
  | "accepted"
  | "unauthorized"
  | "invalid"
  | "notFound"
  | "live"
  | "failed"
