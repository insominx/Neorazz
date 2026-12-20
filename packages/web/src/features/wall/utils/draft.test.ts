import { isWallNonce } from "@razzia/common/validators/wall"
import {
  WALL_DRAFT_KEY,
  emptyDraft,
  loadWallDraft,
  saveWallDraft,
  wallDraftForSend,
} from "@razzia/web/features/wall/utils/draft"
import { afterEach, describe, expect, it } from "vitest"

describe("a phone's wall draft", () => {
  afterEach(() => {
    window.sessionStorage.clear()
  })

  it("starts empty for a new wall, with the name shown", () => {
    expect(loadWallDraft("ideas")).toEqual({
      wallId: "ideas",
      text: "",
      group: null,
      named: true,
    })
  })

  it("comes back after a reload, for the wall it was written for", () => {
    saveWallDraft({
      wallId: "ideas",
      text: "More labs",
      group: 1,
      named: false,
    })

    expect(loadWallDraft("ideas")).toEqual({
      wallId: "ideas",
      text: "More labs",
      group: 1,
      named: false,
    })
  })

  it("is dropped when another wall starts", () => {
    saveWallDraft({
      wallId: "ideas",
      text: "More labs",
      group: 1,
      named: false,
    })

    expect(loadWallDraft("next")).toEqual(emptyDraft("next"))
  })

  it("reads damaged storage as an empty draft", () => {
    window.sessionStorage.setItem(WALL_DRAFT_KEY, "{not json")
    expect(loadWallDraft("ideas")).toEqual(emptyDraft("ideas"))

    window.sessionStorage.setItem(
      WALL_DRAFT_KEY,
      JSON.stringify({ wallId: "ideas", text: 5, group: 1.5, named: "no" }),
    )
    expect(loadWallDraft("ideas")).toEqual(emptyDraft("ideas"))
  })

  it("can be cleared", () => {
    saveWallDraft({ ...emptyDraft("ideas"), text: "More labs" })
    saveWallDraft(null)

    expect(window.sessionStorage.getItem(WALL_DRAFT_KEY)).toBeNull()
  })

  it("sends the same card again under the same nonce, so the server sees a repeat", () => {
    const first = wallDraftForSend({
      ...emptyDraft("ideas"),
      text: "More labs",
    })

    expect(isWallNonce(first.nonce)).toBe(true)
    expect(wallDraftForSend(first).nonce).toBe(first.nonce)
  })

  it("sends a changed card under a new nonce", () => {
    const first = wallDraftForSend({
      ...emptyDraft("ideas"),
      text: "More labs",
    })

    for (const change of [
      { text: "Fewer labs" },
      { group: 0 },
      { named: false },
    ]) {
      expect(wallDraftForSend({ ...first, ...change }).nonce).not.toBe(
        first.nonce,
      )
    }
  })
})
