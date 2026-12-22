import type { WallPhoneView } from "@razzia/common/types/wall"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import {
  emptyDraft,
  loadWallDraft,
  saveWallDraft,
} from "@razzia/web/features/wall/utils/draft"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const view = (extra: Partial<WallPhoneView> = {}): WallPhoneView => ({
  id: "ideas",
  prompt: "One change to this course?",
  groups: [],
  phase: "open",
  mine: null,
  ...extra,
})

const store = () => useWallStore.getState()

describe("the wall store on a phone", () => {
  beforeEach(() => {
    store().reset()
  })

  afterEach(() => {
    window.sessionStorage.clear()
  })

  it("loads the tab's draft for the wall that starts", () => {
    saveWallDraft({
      wallId: "ideas",
      text: "More labs",
      group: null,
      named: false,
    })

    store().applyPhone(view())

    expect(store().phone?.id).toBe("ideas")
    expect(store().draft).toMatchObject({ text: "More labs", named: false })
  })

  it("starts another wall's draft from empty, and forgets the last send's line", () => {
    store().applyPhone(view())
    store().editDraft({ text: "More labs" })
    store().setResult("tooFast")

    store().applyPhone(view({ id: "next" }))

    expect(store().draft).toEqual(emptyDraft("next"))
    expect(store().result).toBeNull()
  })

  it("keeps the draft while the same wall updates", () => {
    store().applyPhone(view())
    store().editDraft({ text: "More labs", group: 1 })

    store().applyPhone(view({ groups: ["Now", "Later"] }))

    expect(store().draft).toMatchObject({ text: "More labs", group: 1 })
  })

  it("clears the wall, but keeps the draft in the tab, when the wall goes", () => {
    store().applyPhone(view())
    store().editDraft({ text: "More labs" })

    store().applyPhone(null)

    expect(store().phone).toBeNull()
    expect(store().draft).toBeNull()
    expect(loadWallDraft("ideas").text).toBe("More labs")
  })

  it("has the unsent card back when the wall's slide comes back", () => {
    store().applyPhone(view())
    store().editDraft({ text: "More labs", named: false })
    store().applyPhone(null)
    store().applyPhone(view())

    expect(store().draft).toMatchObject({ text: "More labs", named: false })
  })

  it("puts the sent card in the box for a change, and keeps it up meanwhile", () => {
    store().applyPhone(
      view({ mine: { text: "More labs", group: 1, named: false } }),
    )

    store().startEditing()

    expect(store().editing).toBe(true)
    expect(store().draft).toMatchObject({
      text: "More labs",
      group: 1,
      named: false,
    })
    expect(store().phone?.mine?.text).toBe("More labs")
  })

  it("has nothing to change before a card is sent", () => {
    store().applyPhone(view())

    store().startEditing()

    expect(store().editing).toBe(false)
  })

  it("stops a change when the wall closes or the card is taken down", () => {
    const mine = { text: "More labs", named: true }

    for (const update of [
      { phase: "closed" as const },
      { removed: true as const },
    ]) {
      store().applyPhone(view({ mine }))
      store().startEditing()

      store().applyPhone(view({ mine, ...update }))

      expect(store().editing).toBe(false)
      store().reset()
    }
  })

  it("saves each edit to the tab and clears the last send's line", () => {
    store().applyPhone(view())
    store().setResult("tooFast")

    store().editDraft({ text: "More labs", group: 0, named: false })

    expect(store().result).toBeNull()
    expect(loadWallDraft("ideas")).toMatchObject({
      text: "More labs",
      group: 0,
      named: false,
    })
  })
})
