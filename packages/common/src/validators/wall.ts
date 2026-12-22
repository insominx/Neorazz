import {
  WALL_LOOKS,
  type WallLook,
  type WallRecord,
} from "@razzia/common/types/wall"
import { POLL_SLUG } from "@razzia/common/validators/poll"
import { z } from "zod"

export const WALL_LIMITS = {
  // Characters of a card's text, after cleaning: 24 ideas of 60 characters
  // fit one 1080p wall at the lit-room floor (task 0018's lab).
  TEXT: 60,
  // Characters of the slide's prompt, after cleaning.
  PROMPT: 280,
  // Characters of one group's label, after cleaning.
  GROUP: 24,
  // A wall has no groups, or two to four.
  GROUPS_MIN: 2,
  GROUPS_MAX: 4,
  // Anything longer is refused before it is cleaned, to bound the work.
  RAW_TEXT: 2_000,
  // One accepted send per seat this often.
  SPACING_MS: 2_000,
  // Accepted sends per seat on one wall (a send replaces the seat's card).
  PER_SEAT: 20,
  // Cards one wall holds. One card per seat, so this is seats that wrote.
  CARDS: 150,
  // Accepted sends on one wall, every seat together: a bound on the writes.
  SENDS: 3_000,
  // Walls one room runs, and keeps in its lecture state.
  PER_ROOM: 50,
  // How long a draft's nonce is remembered once its card was accepted.
  NONCE_TTL_MS: 30 * 60_000,
} as const

// A draft's nonce: random, made by the phone, kept until the draft is sent.
export const WALL_NONCE = /^[A-Za-z0-9_-]{8,64}$/u

// Control characters, invisible spaces and joiners that draw nothing, and the
// marks that reorder how text reads (bidirectional marks, embeddings,
// overrides and isolates), so a card cannot hide or rearrange itself on the
// projector. Tabs and line breaks are kept here, to become spaces below. The
// zero-width joiner stays: emoji and some scripts need it. Matched on purpose,
// written as escapes.
const UNWANTED =
  // oxlint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000E-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069]/gu

// Marks stacked on one letter past the fourth: they climb over the lines
// above and below. Only marks without a width of their own stack; a Burmese
// syllable carries five with its vowels, which take their own room. What draws
// nothing between two marks (a joiner, a soft hyphen, a tag) does not start a
// new stack.
const STACKED =
  /((?:[\p{Mn}\p{Me}]\p{Cf}*){3}[\p{Mn}\p{Me}])(?:\p{Cf}*[\p{Mn}\p{Me}])+/gu

// What draws nothing yet counts as a letter or a symbol: fillers, joiners and
// the blank Braille pattern.
const BLANK = /[\p{Default_Ignorable_Code_Point}\u2800]/gu
const DRAWN = /[\p{L}\p{N}\p{P}\p{S}]/u

const showsSomething = (text: string): boolean =>
  DRAWN.test(text.replace(BLANK, ""))

/**
 * One line of text as it is kept, or `null` when it cannot be one: not a
 * string, too long to read, over `max` characters once cleaned, or with
 * nothing in it that shows. Line breaks, tabs and runs of spaces become one
 * space.
 */
export const cleanWallLine = (raw: unknown, max: number): string | null => {
  if (typeof raw !== "string" || raw.length > WALL_LIMITS.RAW_TEXT) {
    return null
  }

  const text = raw
    .replace(UNWANTED, "")
    .replace(STACKED, "$1")
    .replace(/\s+/gu, " ")
    .trim()

  return text.length <= max && showsSomething(text) ? text : null
}

/** A card's text: 1 to 60 characters on one line. */
export const cleanWallText = (raw: unknown): string | null =>
  cleanWallLine(raw, WALL_LIMITS.TEXT)

/** A slide's prompt: 1 to 280 characters on one line. */
export const cleanWallPrompt = (raw: unknown): string | null =>
  cleanWallLine(raw, WALL_LIMITS.PROMPT)

/**
 * A wall's groups: `[]` for none (absent or an empty list), or two to four
 * labels of 1 to 24 characters that differ ignoring case. `null` otherwise.
 */
export const cleanWallGroups = (raw: unknown): string[] | null => {
  if (raw === undefined || raw === null) {
    return []
  }

  if (!Array.isArray(raw)) {
    return null
  }

  if (raw.length === 0) {
    return []
  }

  if (
    raw.length < WALL_LIMITS.GROUPS_MIN ||
    raw.length > WALL_LIMITS.GROUPS_MAX
  ) {
    return null
  }

  const groups: string[] = []
  const seen = new Set<string>()

  for (const label of raw) {
    const clean = cleanWallLine(label, WALL_LIMITS.GROUP)
    const key = clean?.toLocaleLowerCase()

    if (clean === null || key === undefined || seen.has(key)) {
      return null
    }

    seen.add(key)
    groups.push(clean)
  }

  return groups
}

export const isWallId = (value: unknown): value is string =>
  typeof value === "string" && POLL_SLUG.test(value)

export const isWallNonce = (value: unknown): value is string =>
  typeof value === "string" && WALL_NONCE.test(value)

export const isWallLook = (value: unknown): value is WallLook =>
  typeof value === "string" && (WALL_LOOKS as readonly string[]).includes(value)

/** Whether a wall with this many groups can be drawn in a look. */
export const wallLookFits = (look: WallLook, groups: number): boolean =>
  look !== "columns" || groups > 0

/**
 * The look a wall opens in: the one asked for when this host draws it and the
 * wall can take it, and otherwise the first look (`feed`), so a deck written
 * for a later host still opens a wall.
 */
export const resolveWallLook = (look: unknown, groups: number): WallLook =>
  isWallLook(look) && wallLookFits(look, groups) ? look : WALL_LOOKS[0]

/** A group's index for a wall with `groups` groups, or undefined for none. */
export const wallGroupOf = (
  raw: unknown,
  groups: number,
): number | undefined | null => {
  if (raw === undefined || raw === null) {
    return undefined
  }

  return Number.isInteger(raw) &&
    (raw as number) >= 0 &&
    (raw as number) < groups
    ? (raw as number)
    : null
}

export interface CleanWallDefinition {
  id: string
  prompt: string
  groups: string[]
  look: WallLook
}

/**
 * A wall's definition as the server keeps it, or `null` when it breaks the
 * rules: an id that is not a slug, a prompt or a group label out of bounds,
 * or a group count other than none or two to four. The look never fails: it
 * falls back (`resolveWallLook`).
 */
export const cleanWallDefinition = (
  raw: unknown,
): CleanWallDefinition | null => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null
  }

  const fields = raw as Record<string, unknown>
  const prompt = cleanWallPrompt(fields.prompt)
  const groups = cleanWallGroups(fields.groups)

  if (!isWallId(fields.id) || prompt === null || groups === null) {
    return null
  }

  return {
    id: fields.id,
    prompt,
    groups,
    look: resolveWallLook(fields.look, groups.length),
  }
}

/** A card's time: the minute it arrived in, so nothing pins it closer. */
export const wallMinuteOf = (time: number): string =>
  new Date(Math.floor(time / 60_000) * 60_000).toISOString()

const recordCardValidator = z.object({
  id: z.string().min(1),
  text: z.string(),
  group: z.number().int().min(0).max(3).optional(),
  name: z.string().optional(),
  at: z.string(),
})

const recordWallValidator = z.object({
  id: z.string().min(1),
  prompt: z.string(),
  groups: z.array(z.string()).max(4),
  startedAt: z.string(),
  closedAt: z.string().optional(),
  cards: z.array(recordCardValidator),
})

/**
 * A record as read from disk. Only the known fields survive, so a file that
 * was edited by hand cannot carry anything else to the manager's page.
 */
export const wallRecordValidator: z.ZodType<WallRecord> = z.object({
  id: z.string().min(1),
  gameSubject: z.string(),
  date: z.string(),
  walls: z.array(recordWallValidator),
})
