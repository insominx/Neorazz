import type { WallRecord } from "@razzia/common/types/wall"
import {
  WALL_LIMITS,
  cleanWallDefinition,
  type CleanWallDefinition,
} from "@razzia/common/validators/wall"
import {
  WallManager,
  type WallSender,
} from "@razzia/socket/services/game/wall-manager"
import { describe, expect, it, vi } from "vitest"

// One lecture room's idea wall on its own: its rules, its caps, what each
// screen is told, and what it keeps.

const definition = (
  overrides: Partial<Record<string, unknown>> = {},
): CleanWallDefinition => {
  const clean = cleanWallDefinition({
    id: "shelf",
    prompt: "What did you always want to make?",
    groups: ["Time", "Skill", "Cost"],
    ...overrides,
  })

  if (!clean) {
    throw new Error("bad test definition")
  }

  return clean
}

const ZELDA: WallSender = { clientId: "zelda-client", username: "Zelda" }
const BOB: WallSender = { clientId: "bob-client", username: "Bobby" }

const setup = ({
  save = () => true,
}: { save?: (_record: WallRecord) => boolean } = {}) => {
  let time = Date.UTC(2026, 11, 20, 14, 32, 10)
  let ids = 0
  const saves = vi.fn(save)
  const wall = new WallManager({
    gameSubject: "Moon",
    save: saves,
    now: () => time,
    newId: () => {
      ids += 1

      return `id${ids}`
    },
  })
  let nonces = 0
  const send = (
    sender: WallSender,
    text: string,
    extra: Partial<Record<string, unknown>> = {},
  ) => {
    nonces += 1

    return wall.send(sender, {
      wallId: "shelf",
      text,
      group: null,
      named: true,
      nonce: `nonce-${String(nonces).padStart(4, "0")}`,
      ...extra,
    })
  }
  const later = (ms: number) => {
    time += ms
  }

  return { wall, saves, send, later }
}

describe("WallManager: the stage", () => {
  it("starts with nothing on the stage", () => {
    const { wall } = setup()

    expect(wall.isActive()).toBe(false)
    expect(wall.hostView()).toBeNull()
    expect(wall.phoneView("zelda-client")).toBeNull()
    expect(wall.recordId()).toBeNull()
  })

  it("puts a wall on the stage, open, without a spotlight or a pin", () => {
    const { wall } = setup()

    wall.start(definition({ look: "board" }))

    expect(wall.isActive()).toBe(true)
    expect(wall.isOpen()).toBe(true)
    expect(wall.currentId()).toBe("shelf")
    expect(wall.hostView()).toEqual({
      id: "shelf",
      prompt: "What did you always want to make?",
      groups: ["Time", "Skill", "Cost"],
      phase: "open",
      look: "board",
      spotlight: false,
      pinned: null,
      cards: [],
    })
  })

  it("closes: phones stop, the cards stay, and the wall counts as run", () => {
    const { wall, send, later } = setup()

    wall.start(definition())
    send(ZELDA, "A Gold Rush story")
    later(3_000)

    expect(wall.close()).toBe("accepted")
    expect(wall.isActive()).toBe(true)
    expect(wall.isOpen()).toBe(false)
    expect(wall.hostView()?.cards).toHaveLength(1)
    expect(wall.hasRun("shelf")).toBe(true)
    expect(wall.doneList()).toEqual([{ id: "shelf", cards: 1 }])
    expect(wall.close()).toBe("none")
  })

  it("dismisses an open wall by closing it first", () => {
    const { wall, send } = setup()

    wall.start(definition())
    send(ZELDA, "A Gold Rush story")

    expect(wall.dismiss()).toBe("accepted")
    expect(wall.isActive()).toBe(false)
    expect(wall.hasRun("shelf")).toBe(true)
    expect(wall.getRecord()?.walls[0].closedAt).toBeDefined()
    expect(wall.dismiss()).toBe("none")
  })

  it("keeps a closed wall as it was left, for a review, without its pin", () => {
    const { wall, send } = setup()

    wall.start(definition({ look: "constellation" }))
    send(ZELDA, "A Gold Rush story", { group: 2 })
    const cardId = wall.hostView()?.cards[0].id
    wall.pin(cardId)
    wall.setView(undefined, true)
    wall.close()

    expect(wall.leftView("shelf")?.pinned).toBe(cardId)

    wall.dismiss()

    expect(wall.leftView("shelf")).toMatchObject({
      id: "shelf",
      phase: "closed",
      look: "constellation",
      spotlight: false,
      pinned: null,
      cards: [{ text: "A Gold Rush story", group: 2, name: "Zelda" }],
    })
    expect(wall.leftView("other")).toBeNull()
  })

  it("a closed wall gives way to the next one", () => {
    const { wall } = setup()

    wall.start(definition())
    wall.close()
    wall.start(definition({ id: "next", groups: [] }))

    expect(wall.currentId()).toBe("next")
    expect(wall.leftView("shelf")).not.toBeNull()
    expect(wall.getRecord()?.walls.map(({ id }) => id)).toEqual([
      "shelf",
      "next",
    ])
  })

  it("is full after 50 walls", () => {
    const { wall } = setup()

    for (let index = 0; index < WALL_LIMITS.PER_ROOM; index += 1) {
      expect(wall.isFull()).toBe(false)
      wall.start(definition({ id: `wall-${index}` }))
      wall.close()
    }

    expect(wall.isFull()).toBe(true)
  })
})

describe("WallManager: a wall whose slide went away and came back", () => {
  it("goes on as it was left, without its pin", () => {
    const { wall, send, later } = setup()

    wall.start(definition())
    send(ZELDA, "A Gold Rush story")
    wall.setView("constellation", true)
    wall.pin(wall.hostView()?.cards[0].id)
    wall.dismiss()

    expect(wall.isHeld("shelf")).toBe(true)
    expect(send(BOB, "While it is away").outcome).toBe("closed")

    later(60_000)

    expect(wall.resume("shelf")).toBe(true)
    expect(wall.isHeld("shelf")).toBe(false)
    expect(wall.isOpen()).toBe(true)
    expect(wall.hostView()).toMatchObject({
      phase: "open",
      look: "constellation",
      spotlight: true,
      pinned: null,
      cards: [{ n: 1, text: "A Gold Rush story" }],
    })
    expect(wall.phoneView("zelda-client")?.mine?.text).toBe("A Gold Rush story")
    expect(send(BOB, "Now it is back").outcome).toBe("accepted")
    // The seat's card is still its one card.
    expect(send(ZELDA, "A longer Gold Rush story").outcome).toBe("accepted")
    expect(wall.hostView()?.cards.map((card) => [card.n, card.text])).toEqual([
      [2, "Now it is back"],
      [3, "A longer Gold Rush story"],
    ])
  })

  it("is done only while it is away, in the list and in the record", () => {
    const { wall, send } = setup()

    wall.start(definition())
    send(ZELDA, "A Gold Rush story")
    wall.dismiss()

    expect(wall.doneList()).toEqual([{ id: "shelf", cards: 1 }])
    expect(wall.leftView("shelf")?.phase).toBe("closed")
    expect(wall.getRecord()?.walls[0].closedAt).toBeDefined()

    wall.resume("shelf")
    send(BOB, "Now it is back")

    expect(wall.doneList()).toEqual([])
    expect(wall.leftView("shelf")).toBeNull()
    expect(wall.getRecord()?.walls).toHaveLength(1)
    expect(wall.getRecord()?.walls[0]).not.toHaveProperty("closedAt")

    wall.dismiss()

    expect(wall.doneList()).toEqual([{ id: "shelf", cards: 2 }])
    expect(wall.getRecord()?.walls[0].cards).toHaveLength(2)
    expect(wall.getRecord()?.walls[0].closedAt).toBeDefined()
  })

  it("keeps a removed seat out and every limit counted", () => {
    const { wall, send, later } = setup()

    wall.start(definition())
    send(ZELDA, "Not for the room")
    wall.remove(wall.hostView()?.cards[0].id)

    for (let index = 0; index < WALL_LIMITS.PER_SEAT; index += 1) {
      later(WALL_LIMITS.SPACING_MS)
      send(BOB, `Idea ${index}`)
    }

    wall.dismiss()
    later(60_000)
    wall.resume("shelf")

    expect(send(ZELDA, "Again").outcome).toBe("removed")
    expect(send(BOB, "One more").outcome).toBe("tooMany")
  })

  it("does not go on once the presenter closed it, or once the room stopped", () => {
    const { wall } = setup()

    wall.start(definition())
    wall.close()
    wall.dismiss()

    expect(wall.isHeld("shelf")).toBe(false)
    expect(wall.resume("shelf")).toBe(false)

    wall.start(definition({ id: "next" }))
    wall.dismiss()
    wall.stop()

    expect(wall.resume("next")).toBe(false)
  })
})

describe("WallManager: the view", () => {
  it("switches the look and the spotlight, either alone", () => {
    const { wall } = setup()

    wall.start(definition())

    expect(wall.setView("columns", undefined)).toBe("accepted")
    expect(wall.setView(undefined, true)).toBe("accepted")
    expect(wall.hostView()).toMatchObject({ look: "columns", spotlight: true })
  })

  it("refuses a look the wall cannot take, and changes nothing", () => {
    const { wall } = setup()

    wall.start(definition({ groups: [] }))

    expect(wall.setView("columns", true)).toBe("invalid")
    expect(wall.setView("word-cloud", undefined)).toBe("invalid")
    expect(wall.setView(undefined, "yes")).toBe("invalid")
    expect(wall.hostView()).toMatchObject({ look: "feed", spotlight: false })
  })

  it("answers none with nothing on the stage", () => {
    const { wall } = setup()

    expect(wall.setView("board", undefined)).toBe("none")
    expect(wall.pin(null)).toBe("none")
    expect(wall.remove("id1").outcome).toBe("none")
  })

  it("pins one card at a time, and unpins", () => {
    const { wall, send } = setup()

    wall.start(definition())
    send(ZELDA, "First")
    send(BOB, "Second")
    const [first, second] = wall.hostView()?.cards ?? []

    expect(wall.pin(first.id)).toBe("accepted")
    expect(wall.pin(second.id)).toBe("accepted")
    expect(wall.hostView()?.pinned).toBe(second.id)
    expect(wall.pin("nope")).toBe("notFound")
    expect(wall.pin(7)).toBe("invalid")
    expect(wall.pin(undefined)).toBe("invalid")
    expect(wall.pin(null)).toBe("accepted")
    expect(wall.hostView()?.pinned).toBeNull()
  })
})

describe("WallManager: sending", () => {
  it("takes a card, with the seat's join name unless the author turned it off", () => {
    const { wall, send } = setup()

    wall.start(definition())

    expect(send(ZELDA, "  A Gold Rush\nstory ", { group: 0 })).toEqual({
      outcome: "accepted",
      changed: true,
    })
    expect(send(BOB, "A fraction pizza game", { named: false })).toEqual({
      outcome: "accepted",
      changed: true,
    })
    expect(wall.hostView()?.cards).toEqual([
      {
        id: "id2",
        n: 1,
        text: "A Gold Rush story",
        group: 0,
        name: "Zelda",
        at: "2026-12-20T14:32:00.000Z",
      },
      {
        id: "id3",
        n: 2,
        text: "A fraction pizza game",
        at: "2026-12-20T14:32:00.000Z",
      },
    ])
  })

  it("shows the name when the switch is left out", () => {
    const { wall, send } = setup()

    wall.start(definition())
    send(ZELDA, "An idea", { named: undefined })

    expect(wall.hostView()?.cards[0].name).toBe("Zelda")
  })

  it("never takes a name from the payload", () => {
    const { wall } = setup()

    wall.start(definition())
    wall.send(ZELDA, {
      wallId: "shelf",
      text: "An idea",
      group: null,
      named: true,
      nonce: "nonce-name",
      ...{ name: "Mallory", username: "Mallory" },
    } as Parameters<WallManager["send"]>[1])

    expect(JSON.stringify(wall.hostView())).not.toContain("Mallory")
    expect(wall.hostView()?.cards[0].name).toBe("Zelda")
  })

  it("tells a phone only its own card", () => {
    const { wall, send } = setup()

    wall.start(definition())
    send(ZELDA, "Zelda's idea", { group: 1 })
    send(BOB, "Bob's idea", { named: false })

    expect(wall.phoneView("zelda-client")).toEqual({
      id: "shelf",
      prompt: "What did you always want to make?",
      groups: ["Time", "Skill", "Cost"],
      phase: "open",
      mine: { text: "Zelda's idea", group: 1, named: true },
    })
    expect(JSON.stringify(wall.phoneView("zelda-client"))).not.toContain(
      "Bob's idea",
    )
    expect(wall.phoneView("bob-client")?.mine).toEqual({
      text: "Bob's idea",
      named: false,
    })
    expect(wall.phoneView("nobody")?.mine).toBeNull()
  })

  it("replaces a seat's card with its next send, as a new arrival", () => {
    const { wall, send, later } = setup()

    wall.start(definition())
    send(ZELDA, "First try")
    send(BOB, "Bob's idea")
    later(WALL_LIMITS.SPACING_MS)
    send(ZELDA, "Second try")

    expect(wall.hostView()?.cards.map(({ text, n }) => ({ text, n }))).toEqual([
      { text: "Bob's idea", n: 2 },
      { text: "Second try", n: 3 },
    ])
    expect(wall.phoneView("zelda-client")?.mine?.text).toBe("Second try")
    expect(wall.getRecord()?.walls[0].cards.map(({ text }) => text)).toEqual([
      "Bob's idea",
      "Second try",
    ])
  })

  it("drops the pin when the pinned card is replaced", () => {
    const { wall, send, later } = setup()

    wall.start(definition())
    send(ZELDA, "First try")
    wall.pin(wall.hostView()?.cards[0].id)
    later(WALL_LIMITS.SPACING_MS)
    send(ZELDA, "Second try")

    expect(wall.hostView()?.pinned).toBeNull()
  })

  it("answers a repeated nonce as accepted and changes nothing", () => {
    const { wall } = setup()
    const message = {
      wallId: "shelf",
      text: "Once",
      group: null,
      named: true,
      nonce: "nonce-again",
    }

    wall.start(definition())

    expect(wall.send(ZELDA, message).outcome).toBe("accepted")
    expect(wall.send(ZELDA, { ...message, text: "Twice" })).toEqual({
      outcome: "accepted",
      changed: false,
    })
    expect(wall.hostView()?.cards.map(({ text }) => text)).toEqual(["Once"])
  })

  it("forgets a nonce after 30 minutes", () => {
    const { wall, later } = setup()
    const message = {
      wallId: "shelf",
      text: "Once",
      group: null,
      named: true,
      nonce: "nonce-again",
    }

    wall.start(definition())
    wall.send(ZELDA, message)
    later(WALL_LIMITS.NONCE_TTL_MS)

    expect(wall.send(ZELDA, { ...message, text: "Again" }).changed).toBe(true)
  })

  it("refuses what is not a card", () => {
    const { wall, send } = setup()

    wall.start(definition())

    expect(send(ZELDA, "").outcome).toBe("invalid")
    expect(send(ZELDA, "x".repeat(61)).outcome).toBe("invalid")
    expect(send(ZELDA, "Idea", { group: 3 }).outcome).toBe("invalid")
    expect(send(ZELDA, "Idea", { group: "0" }).outcome).toBe("invalid")
    expect(send(ZELDA, "Idea", { named: "yes" }).outcome).toBe("invalid")
    expect(send(ZELDA, "Idea", { nonce: "short" }).outcome).toBe("invalid")
    expect(send(ZELDA, "Idea", { wallId: 3 }).outcome).toBe("invalid")
    expect(send(ZELDA, 42 as unknown as string).outcome).toBe("invalid")
    expect(wall.hostView()?.cards).toEqual([])
  })

  it("refuses a group on a wall without groups", () => {
    const { wall, send } = setup()

    wall.start(definition({ groups: [] }))

    expect(send(ZELDA, "Idea", { group: 0 }).outcome).toBe("invalid")
    expect(send(ZELDA, "Idea", { group: null }).outcome).toBe("accepted")
  })

  it("answers closed with no wall open, or for another wall", () => {
    const { wall, send } = setup()

    expect(send(ZELDA, "Idea").outcome).toBe("closed")

    wall.start(definition())

    expect(send(ZELDA, "Idea", { wallId: "other" }).outcome).toBe("closed")

    wall.close()

    expect(send(ZELDA, "Idea").outcome).toBe("closed")
  })

  it("lets a seat send once every 2 seconds", () => {
    const { wall, send, later } = setup()

    wall.start(definition())
    send(ZELDA, "First")
    later(WALL_LIMITS.SPACING_MS - 1)

    expect(send(ZELDA, "Second").outcome).toBe("tooFast")
    expect(send(BOB, "Bob, right away").outcome).toBe("accepted")

    later(1)

    expect(send(ZELDA, "Second").outcome).toBe("accepted")
  })

  it("lets a seat send 20 times on one wall", () => {
    const { wall, send, later } = setup()

    wall.start(definition())

    for (let index = 0; index < WALL_LIMITS.PER_SEAT; index += 1) {
      expect(send(ZELDA, `Edit ${index}`).outcome).toBe("accepted")
      later(WALL_LIMITS.SPACING_MS)
    }

    expect(send(ZELDA, "One more").outcome).toBe("tooMany")
    expect(wall.hostView()?.cards).toHaveLength(1)
  })

  it("holds 150 cards, and still lets a seat with a card replace it", () => {
    const { wall, send, later } = setup()

    wall.start(definition())

    for (let index = 0; index < WALL_LIMITS.CARDS; index += 1) {
      send({ clientId: `seat-${index}`, username: `S${index}` }, "Idea")
    }

    expect(send(ZELDA, "One too many").outcome).toBe("full")

    later(WALL_LIMITS.SPACING_MS)

    expect(
      send({ clientId: "seat-0", username: "S0" }, "Changed").outcome,
    ).toBe("accepted")
    expect(wall.hostView()?.cards).toHaveLength(WALL_LIMITS.CARDS)
  })

  it("holds 3,000 sends on one wall, every seat together", () => {
    const { wall, send, later } = setup()
    const rounds = WALL_LIMITS.SENDS / WALL_LIMITS.CARDS

    wall.start(definition())

    // 150 seats, each sending its 20, two seconds apart.
    for (let round = 0; round < rounds; round += 1) {
      for (let seat = 0; seat < WALL_LIMITS.CARDS; seat += 1) {
        const sender = { clientId: `seat-${seat}`, username: `S${seat}` }

        expect(send(sender, `Idea ${round}`).outcome).toBe("accepted")
      }

      later(WALL_LIMITS.SPACING_MS)
    }

    // A removal frees a place on the wall, but not a send.
    wall.remove(wall.hostView()?.cards[0].id)

    expect(send(ZELDA, "Past the bound").outcome).toBe("full")
  })
})

describe("WallManager: removing", () => {
  it("takes a card off the wall and out of the record, and tells its author", () => {
    const { wall, send } = setup()

    wall.start(definition())
    send(ZELDA, "Rude words")
    send(BOB, "Kind words")
    const rude = wall.hostView()?.cards[0].id

    expect(wall.remove(rude)).toEqual({
      outcome: "accepted",
      authorClientId: "zelda-client",
    })
    expect(wall.hostView()?.cards.map(({ text }) => text)).toEqual([
      "Kind words",
    ])
    expect(wall.getRecord()?.walls[0].cards.map(({ text }) => text)).toEqual([
      "Kind words",
    ])
    expect(wall.phoneView("zelda-client")).toMatchObject({
      mine: null,
      removed: true,
    })
  })

  it("does not let the seat send to that wall again", () => {
    const { wall, send, later } = setup()

    wall.start(definition())
    send(ZELDA, "Rude words")
    wall.remove(wall.hostView()?.cards[0].id)
    later(60_000)

    expect(send(ZELDA, "Sorry").outcome).toBe("removed")
  })

  it("takes the author's newest card down when they sent again before the click landed", () => {
    const { wall, send, later, saves } = setup()

    wall.start(definition())
    send(BOB, "Mine stays")
    send(ZELDA, "Something rude")

    const clicked = wall.hostView()?.cards.at(-1)?.id

    later(2_000)
    send(ZELDA, "Something ruder")
    later(2_000)
    send(ZELDA, "Rudest")

    expect(wall.remove(clicked)).toEqual({
      outcome: "accepted",
      authorClientId: "zelda-client",
    })
    expect(wall.hostView()?.cards.map(({ text }) => text)).toEqual([
      "Mine stays",
    ])
    expect(saves.mock.calls.at(-1)?.[0].walls[0].cards).toHaveLength(1)

    later(2_000)
    expect(send(ZELDA, "Again").outcome).toBe("removed")
    // Its card is gone: the same click again finds nothing.
    expect(wall.remove(clicked).outcome).toBe("notFound")
  })

  it("clears the pin of a removed card", () => {
    const { wall, send } = setup()

    wall.start(definition())
    send(ZELDA, "Rude words")
    const rude = wall.hostView()?.cards[0].id
    wall.pin(rude)
    wall.remove(rude)

    expect(wall.hostView()?.pinned).toBeNull()
  })

  it("moves a closed wall's count", () => {
    const { wall, send } = setup()

    wall.start(definition())
    send(ZELDA, "Rude words")
    send(BOB, "Kind words")
    wall.close()
    wall.remove(wall.hostView()?.cards[0].id)

    expect(wall.doneList()).toEqual([{ id: "shelf", cards: 1 }])
  })

  it("answers notFound or invalid for a card that is not there", () => {
    const { wall } = setup()

    wall.start(definition())

    expect(wall.remove("nope").outcome).toBe("notFound")
    expect(wall.remove(3).outcome).toBe("invalid")
  })
})

describe("WallManager: the record", () => {
  it("is created when the room's first wall starts, and written on every change", () => {
    const { wall, saves, send } = setup()

    wall.start(definition())

    expect(saves).toHaveBeenCalledTimes(1)
    expect(wall.getRecord()).toEqual({
      id: "id1",
      gameSubject: "Moon",
      date: "2026-12-20T14:32:00.000Z",
      walls: [
        {
          id: "shelf",
          prompt: "What did you always want to make?",
          groups: ["Time", "Skill", "Cost"],
          startedAt: "2026-12-20T14:32:00.000Z",
          cards: [],
        },
      ],
    })

    send(ZELDA, "An idea", { group: 2 })
    wall.close()

    expect(saves).toHaveBeenCalledTimes(3)
    expect(saves.mock.lastCall?.[0].walls[0]).toMatchObject({
      closedAt: "2026-12-20T14:32:00.000Z",
      cards: [
        {
          id: "id2",
          text: "An idea",
          group: 2,
          name: "Zelda",
          at: "2026-12-20T14:32:00.000Z",
        },
      ],
    })
  })

  it("keeps no seat, client id or arrival count", () => {
    const { wall, send } = setup()

    wall.start(definition())
    send(ZELDA, "An idea", { named: false })

    const kept = JSON.stringify(wall.getRecord())

    expect(kept).not.toContain("zelda-client")
    expect(kept).not.toContain("Zelda")
    expect(kept).not.toContain('"n"')
  })

  it("hands out a copy", () => {
    const { wall } = setup()

    wall.start(definition())
    wall.getRecord()?.walls.pop()

    expect(wall.getRecord()?.walls).toHaveLength(1)
  })

  it("offers a record that failed to save again on the next change, and on settle", () => {
    let works = false
    const { wall, saves, send } = setup({ save: () => works })

    wall.start(definition())

    expect(wall.isSaved()).toBe(false)

    send(ZELDA, "An idea")

    expect(saves).toHaveBeenCalledTimes(2)
    expect(wall.isSaved()).toBe(false)

    works = true
    wall.settle()

    expect(saves).toHaveBeenCalledTimes(3)
    expect(wall.isSaved()).toBe(true)

    wall.settle()

    expect(saves).toHaveBeenCalledTimes(3)
  })

  it("forgets the stage and the seats when the room stops", () => {
    const { wall, send } = setup()

    wall.start(definition())
    send(ZELDA, "An idea")
    wall.stop()

    expect(wall.isActive()).toBe(false)
    expect(wall.phoneView("zelda-client")).toBeNull()
    expect(wall.leftView("shelf")).toBeNull()
  })
})
