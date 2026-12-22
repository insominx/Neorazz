import type {
  WallHostView,
  WallPhoneView,
  WallSendOutcome,
} from "@razzia/common/types/wall"
import {
  loadWallDraft,
  saveWallDraft,
  type WallDraft,
} from "@razzia/web/features/wall/utils/draft"
import { create } from "zustand"

// What a phone's own send came to: the server's outcome, or `noAck` when no
// answer came in time.
export type WallSendResult = WallSendOutcome | "noAck"

type DraftChange = Partial<Pick<WallDraft, "text" | "group" | "named">>

interface WallStore {
  // A phone's view of the wall on the stage, or `null`.
  phone: WallPhoneView | null
  // The host page's view of the wall on the stage, or `null`.
  host: WallHostView | null
  // A closed wall shown again on the host page (`reviewWall`), or `null`.
  review: WallHostView | null
  // The phone's card being written for the wall on the stage.
  draft: WallDraft | null
  // The phone is changing a card it has sent ("Change it"); the card stays up
  // until the new one replaces it.
  editing: boolean
  sending: boolean
  // The line shown after a send that did not go up, until the draft changes.
  result: WallSendResult | null

  applyPhone: (_view: WallPhoneView | null) => void
  applyHost: (_view: WallHostView | null) => void
  setReview: (_view: WallHostView | null) => void
  editDraft: (_change: DraftChange) => void
  setDraft: (_draft: WallDraft) => void
  // Starts changing the sent card, from what is on the wall.
  startEditing: () => void
  stopEditing: () => void
  setSending: (_sending: boolean) => void
  setResult: (_result: WallSendResult | null) => void
  // Leaving the game: the wall goes, the draft stays in the tab.
  reset: () => void
}

export const useWallStore = create<WallStore>((set, get) => ({
  phone: null,
  host: null,
  review: null,
  draft: null,
  editing: false,
  sending: false,
  result: null,

  applyPhone: (view) => {
    const before = get().phone

    if (!view) {
      set({
        phone: null,
        draft: null,
        editing: false,
        sending: false,
        result: null,
      })

      return
    }

    // Another wall: its own draft, or an empty one. A send still out was for
    // the wall before it.
    if (before?.id !== view.id) {
      set({
        phone: view,
        draft: loadWallDraft(view.id),
        editing: false,
        sending: false,
        result: null,
      })

      return
    }

    // A card taken down, or the wall closed: nothing is being changed now.
    const done = view.removed === true || view.phase === "closed"

    set(done ? { phone: view, editing: false } : { phone: view })
  },
  applyHost: (host) => set({ host }),
  setReview: (review) => set({ review }),
  editDraft: (change) => {
    const { draft } = get()

    if (!draft) {
      return
    }

    const next = { ...draft, ...change }

    saveWallDraft(next)
    set({ draft: next, result: null })
  },
  setDraft: (draft) => {
    saveWallDraft(draft)
    set({ draft })
  },
  startEditing: () => {
    const { phone, draft } = get()
    const mine = phone?.mine

    if (!phone || !mine || !draft) {
      return
    }

    const next: WallDraft = {
      ...draft,
      text: mine.text,
      group: mine.group ?? null,
      named: mine.named,
    }

    saveWallDraft(next)
    set({ draft: next, editing: true, result: null })
  },
  stopEditing: () => set({ editing: false, result: null }),
  setSending: (sending) => set({ sending }),
  setResult: (result) => set({ result }),
  reset: () =>
    set({
      phone: null,
      host: null,
      review: null,
      draft: null,
      editing: false,
      sending: false,
      result: null,
    }),
}))
