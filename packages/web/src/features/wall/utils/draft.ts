import { v4 as randomId } from "uuid"

// A card being written for one wall, kept in this tab's session storage until
// the wall changes: a phone that sleeps, reloads or loses its connection
// keeps it. It is the writer's own text on their own phone; nothing else is
// kept.
export interface WallDraft {
  // The wall it was written for. A draft for another wall is dropped.
  wallId: string
  text: string
  // The index of one of the wall's groups, or null for none.
  group: number | null
  // "Show my name": on for a new draft.
  named: boolean
  // The nonce of the last send of this draft, and what that send carried. A
  // send of the same card reuses it, so the server can tell a repeat after a
  // lost reply from a change; a change after a send gets a new one.
  nonce?: string
  sent?: string
}

export const WALL_DRAFT_KEY = "razzia_wall_draft"

export const emptyDraft = (wallId: string): WallDraft => ({
  wallId,
  text: "",
  group: null,
  named: true,
})

const storage = (): Storage | null => {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

// What a send carried, in one string, to tell a repeat from a change.
const sentKey = ({ text, group, named }: WallDraft): string =>
  JSON.stringify([text, group, named])

/** The tab's draft for this wall, or an empty one. */
export const loadWallDraft = (wallId: string): WallDraft => {
  try {
    const raw = storage()?.getItem(WALL_DRAFT_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null

    if (typeof parsed !== "object" || parsed === null) {
      return emptyDraft(wallId)
    }

    const fields = parsed as Record<string, unknown>

    if (fields.wallId !== wallId) {
      return emptyDraft(wallId)
    }

    return {
      wallId,
      text: typeof fields.text === "string" ? fields.text : "",
      group:
        typeof fields.group === "number" && Number.isInteger(fields.group)
          ? fields.group
          : null,
      named: fields.named !== false,
      ...(typeof fields.nonce === "string" ? { nonce: fields.nonce } : {}),
      ...(typeof fields.sent === "string" ? { sent: fields.sent } : {}),
    }
  } catch {
    return emptyDraft(wallId)
  }
}

// Refused storage (a private window) only loses the draft on a reload.
export const saveWallDraft = (draft: WallDraft | null): void => {
  try {
    if (draft === null) {
      storage()?.removeItem(WALL_DRAFT_KEY)
    } else {
      storage()?.setItem(WALL_DRAFT_KEY, JSON.stringify(draft))
    }
  } catch {
    // Nothing to do: the draft still lives in memory.
  }
}

/** The draft as it goes out: with the nonce its card calls for. */
export const wallDraftForSend = (
  draft: WallDraft,
): WallDraft & { nonce: string } =>
  draft.nonce && draft.sent === sentKey(draft)
    ? { ...draft, nonce: draft.nonce }
    : { ...draft, nonce: randomId(), sent: sentKey(draft) }
