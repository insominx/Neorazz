import { EVENTS } from "@razzia/common/constants"
import type { GameResult, LectureState, Quizz } from "@razzia/common/types/game"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import { STATUS } from "@razzia/common/types/game/status"
import type { PollWithId } from "@razzia/common/types/poll"
import type {
  WallHostView,
  WallPhoneView,
  WallRecord,
} from "@razzia/common/types/wall"
import { WALL_LIMITS } from "@razzia/common/validators/wall"
import Game from "@razzia/socket/services/game"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// A lecture room's idea wall, as the room runs it (ADR 0010): who may start
// and run it, how it holds the room with the quiz and the polls, and what
// each screen is told. A card goes to the host page and back to its author,
// never to another phone or to the room.

const mocks = vi.hoisted(() => ({
  saveResult: vi.fn<(_result: GameResult) => void>(),
  getPollById: vi.fn<(_id: string) => PollWithId>(),
}))

vi.mock("@razzia/socket/services/config", () => ({
  saveResult: mocks.saveResult,
}))

vi.mock("@razzia/socket/services/poll-store", () => ({
  getPollById: mocks.getPollById,
}))

interface Emitted {
  target: string
  event: string
  payload: unknown
}

const createIo = () => {
  const emitted: Emitted[] = []
  const io = {
    to: vi.fn((target: string) => ({
      emit: (event: string, payload: unknown) => {
        emitted.push({ target, event, payload })
      },
    })),
    in: vi.fn(() => ({ socketsLeave: vi.fn() })),
  } as unknown as Server

  return { io, emitted }
}

const createClient = (id: string, clientId: string, sink: Emitted[]) =>
  ({
    id,
    handshake: { auth: { clientId } },
    join: vi.fn(),
    emit: vi.fn((event: string, payload: unknown) => {
      sink.push({ target: `socket:${id}`, event, payload })
    }),
    to: vi.fn(() => ({ emit: vi.fn() })),
  }) as unknown as Socket

const quizz: Quizz = {
  subject: "Moon",
  questions: [0, 1].map(() => ({
    question: "Pick one",
    answers: ["No", "Yes"],
    solutions: [1],
    cooldown: 1,
    time: 5,
  })),
}

const WALL = {
  id: "shelf",
  prompt: "What did you always want to make?",
  groups: ["Time", "Skill", "Cost"],
  look: "board",
}

const POLL = {
  id: "path-pick",
  question: "Which path fits you?",
  options: ["Full game", "Minigame"],
}

// Distinctive words, so a search of every payload finds them only where
// they belong.
const ZELDA_TEXT = "A quaternion zoo for the eighth grade"
const BOB_TEXT = "Fraction pizza with real slices"

let nonces = 0

// A card from a phone, through the room.
const sender =
  (game: Game) =>
  (
    socket: Socket,
    text: string,
    extra: Partial<Record<string, unknown>> = {},
  ) => {
    nonces += 1

    return game.sendWall(socket, {
      wallId: "shelf",
      text,
      group: null,
      named: true,
      nonce: `nonce-${String(nonces).padStart(5, "0")}`,
      ...extra,
    })
  }

const createGame = ({
  lecture = true,
  saves = () => true,
}: { lecture?: boolean; saves?: (_record: WallRecord) => boolean } = {}) => {
  const { io, emitted } = createIo()
  const save = vi.fn(saves)
  const manager = createClient("manager", "manager-client", emitted)
  const game = new Game({
    io,
    socket: manager,
    quizz,
    visuals: {},
    lecture,
    onPollSettled: () => true,
    saveAsks: () => true,
    saveWalls: save,
  })
  const zelda = createClient("zelda-sock", "zelda-client", emitted)
  const bob = createClient("bob-sock", "bob-client", emitted)

  game.join(zelda, "Zelda")
  game.join(bob, "Bobby")
  emitted.length = 0

  return { game, emitted, save, manager, zelda, bob, send: sender(game) }
}

type Setup = ReturnType<typeof createGame>

const to = (setup: Setup, target: string, event: string) =>
  setup.emitted
    .filter((entry) => entry.target === target && entry.event === event)
    .map(({ payload }) => payload)

const hostViews = (setup: Setup) =>
  to(setup, "manager", EVENTS.WALL.HOST) as Array<WallHostView | null>

const lastHost = (setup: Setup) => hostViews(setup).at(-1)

// A phone is told through the room's io (`to(socket id)`) or on its own
// socket, in answer to a send or a sync.
const phoneViews = (setup: Setup, socketId: string) =>
  [
    ...to(setup, socketId, EVENTS.WALL.STATE),
    ...to(setup, `socket:${socketId}`, EVENTS.WALL.STATE),
  ] as Array<WallPhoneView | null>

const lectureStates = (setup: Setup) =>
  to(setup, "manager", EVENTS.MANAGER.LECTURE_STATE) as LectureState[]

// The quiz screens a phone was sent, by name.
const screens = (setup: Setup, socketId: string) =>
  (
    to(setup, socketId, EVENTS.GAME.STATUS) as Array<{
      name: string
      data: unknown
    }>
  ).map(({ name }) => name)

const playToPodium = async (setup: Setup) => {
  await playToResults(setup, 0)
  await playToResults(setup, 1)
  expect(setup.game.finish(setup.manager)).toBe("accepted")
  await vi.advanceTimersByTimeAsync(60_000)
}

const playToResults = async (setup: Setup, index: number) => {
  expect(setup.game.playQuestion(setup.manager, index)).toBe("accepted")
  await vi.advanceTimersByTimeAsync(60_000)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(Date.UTC(2026, 11, 20, 14, 32, 10))
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("Game: starting a wall", () => {
  it("puts it on the stage and tells the host every field and each phone its own view", () => {
    const setup = createGame()

    expect(setup.game.startWall(setup.manager, WALL)).toBe("accepted")
    expect(lastHost(setup)).toEqual({
      id: "shelf",
      prompt: "What did you always want to make?",
      groups: ["Time", "Skill", "Cost"],
      phase: "open",
      look: "board",
      spotlight: false,
      pinned: null,
      cards: [],
    })
    expect(phoneViews(setup, "zelda-sock")).toEqual([
      {
        id: "shelf",
        prompt: "What did you always want to make?",
        groups: ["Time", "Skill", "Cost"],
        phase: "open",
        mine: null,
      },
    ])
    expect(phoneViews(setup, "bob-sock")).toHaveLength(1)
  })

  it("broadcasts nothing about the wall to the room", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.send(setup.zelda, ZELDA_TEXT)

    expect(
      setup.emitted.filter(
        ({ target, event }) =>
          target === setup.game.gameId && event.startsWith("wall:"),
      ),
    ).toEqual([])
  })

  it("answers notLecture in a normal game and notManager to anyone else", () => {
    const normal = createGame({ lecture: false })
    const lecture = createGame()

    expect(normal.game.startWall(normal.manager, WALL)).toBe("notLecture")
    expect(lecture.game.startWall(lecture.zelda, WALL)).toBe("notManager")
    expect(lecture.game.startWall(lecture.zelda, "nonsense")).toBe("notManager")
  })

  it("answers invalid to a definition that breaks the rules", () => {
    const setup = createGame()

    expect(setup.game.startWall(setup.manager, { ...WALL, id: "Shelf" })).toBe(
      "invalid",
    )
    expect(
      setup.game.startWall(setup.manager, { ...WALL, groups: ["One"] }),
    ).toBe("invalid")
    expect(setup.game.startWall(setup.manager, undefined)).toBe("invalid")
    expect(hostViews(setup)).toEqual([])
  })

  it("opens an unknown look, or columns without groups, in the feed", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, {
      ...WALL,
      look: "columns",
      groups: undefined,
    })

    expect(lastHost(setup)?.look).toBe("feed")
  })

  it("runs once per room when closed, and at most 50 per room", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.game.closeWall(setup.manager)
    setup.game.dismissWall(setup.manager)

    expect(setup.game.startWall(setup.manager, WALL)).toBe("alreadyRan")

    for (let index = 1; index < WALL_LIMITS.PER_ROOM; index += 1) {
      expect(
        setup.game.startWall(setup.manager, { ...WALL, id: `wall-${index}` }),
      ).toBe("accepted")
      setup.game.dismissWall(setup.manager)
    }

    expect(
      setup.game.startWall(setup.manager, { ...WALL, id: "one-more" }),
    ).toBe("full")
    // One of the fifty that was left open still goes on.
    expect(setup.game.startWall(setup.manager, { ...WALL, id: "wall-1" })).toBe(
      "accepted",
    )
  })

  it("starts between questions and after the podium, not while a question runs", async () => {
    const setup = createGame()

    expect(setup.game.playQuestion(setup.manager, 0)).toBe("accepted")
    expect(setup.game.startWall(setup.manager, WALL)).toBe("busy")

    await vi.advanceTimersByTimeAsync(60_000)

    expect(setup.game.startWall(setup.manager, WALL)).toBe("accepted")
    setup.game.dismissWall(setup.manager)

    await playToResults(setup, 1)
    expect(setup.game.finish(setup.manager)).toBe("accepted")
    await vi.advanceTimersByTimeAsync(60_000)

    expect(
      setup.game.startWall(setup.manager, { ...WALL, id: "after-podium" }),
    ).toBe("accepted")
  })
})

describe("Game: a wall holds the room", () => {
  it("refuses every quiz step while it is on the stage, open or closed", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)

    expect(setup.game.playQuestion(setup.manager, 0)).toBe("busy")
    expect(setup.game.finish(setup.manager)).toBe("busy")

    setup.game.closeWall(setup.manager)

    expect(setup.game.playQuestion(setup.manager, 0)).toBe("busy")

    setup.game.dismissWall(setup.manager)

    expect(setup.game.playQuestion(setup.manager, 0)).toBe("accepted")
  })

  it("keeps a poll out while it is open, and gives way to one once closed", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)

    expect(setup.game.startInlinePoll(setup.manager, POLL)).toBe("busy")

    setup.game.closeWall(setup.manager)
    setup.emitted.length = 0

    expect(setup.game.startInlinePoll(setup.manager, POLL)).toBe("accepted")
    expect(hostViews(setup)).toEqual([null])
    expect(phoneViews(setup, "zelda-sock")).toEqual([null])
  })

  it("keeps a host's stored poll out while it is on the stage", () => {
    const setup = createGame()

    mocks.getPollById.mockReturnValue({
      id: "stored",
      question: "Ready?",
      options: ["Yes", "No"],
      anonymous: true,
    })
    setup.game.startWall(setup.manager, WALL)
    setup.game.closeWall(setup.manager)

    expect(setup.game.startPoll(setup.manager, "stored")).toBe("busy")
  })

  it("waits for an open poll, and replaces a closed poll's result", () => {
    const setup = createGame()

    setup.game.startInlinePoll(setup.manager, POLL)

    expect(setup.game.startWall(setup.manager, WALL)).toBe("busy")

    setup.game.closePoll(setup.manager)
    setup.emitted.length = 0

    expect(setup.game.startWall(setup.manager, WALL)).toBe("accepted")
    expect(to(setup, "manager", EVENTS.POLL.STATE)).toEqual([null])
    expect(lastHost(setup)?.id).toBe("shelf")
  })

  it("keeps a closed poll from opening again over an open wall, and gives way to it once closed", () => {
    const setup = createGame()

    setup.game.startInlinePoll(setup.manager, POLL)
    setup.game.closePoll(setup.manager)
    setup.game.startWall(setup.manager, WALL)

    expect(setup.game.reopenInlinePoll(setup.manager, POLL.id)).toBe("busy")
    expect(lastHost(setup)?.phase).toBe("open")

    setup.game.closeWall(setup.manager)

    expect(setup.game.reopenInlinePoll(setup.manager, POLL.id)).toBe("accepted")
    expect(lastHost(setup)).toBeNull()
    expect(phoneViews(setup, "zelda-sock").at(-1)).toBeNull()
  })

  it("rests the phones' final places for a wall after the podium, until it leaves", async () => {
    const setup = createGame()

    await playToPodium(setup)
    expect(screens(setup, "zelda-sock").at(-1)).toBe(STATUS.FINISHED)

    setup.game.startWall(setup.manager, WALL)
    expect(screens(setup, "zelda-sock").at(-1)).toBe(STATUS.WAIT)

    // The deck shows the host page for the wall: no final place under it.
    setup.game.showStandings(setup.manager, true)
    expect(screens(setup, "zelda-sock").at(-1)).toBe(STATUS.WAIT)

    setup.game.closeWall(setup.manager)
    setup.game.showStandings(setup.manager, true)
    expect(screens(setup, "zelda-sock").at(-1)).toBe(STATUS.WAIT)

    setup.game.dismissWall(setup.manager)
    setup.game.showStandings(setup.manager, true)
    expect(screens(setup, "zelda-sock").at(-1)).toBe(STATUS.FINISHED)
  })

  it("replaces a closed wall with the next one in one step", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)

    expect(setup.game.startWall(setup.manager, { ...WALL, id: "next" })).toBe(
      "busy",
    )

    setup.game.closeWall(setup.manager)

    expect(setup.game.startWall(setup.manager, { ...WALL, id: "next" })).toBe(
      "accepted",
    )
    expect(lastHost(setup)?.id).toBe("next")
  })
})

describe("Game: closing and leaving", () => {
  it("closes for every screen and reports the wall as done", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.send(setup.zelda, ZELDA_TEXT)

    expect(setup.game.closeWall(setup.manager, "shelf")).toBe("accepted")
    expect(lastHost(setup)?.phase).toBe("closed")
    expect(phoneViews(setup, "bob-sock").at(-1)?.phase).toBe("closed")
    expect(lectureStates(setup).at(-1)?.wallsDone).toEqual([
      { id: "shelf", cards: 1 },
    ])
  })

  it("leaves no wallsDone in the lecture state until a wall closes", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.game.setAskBox(setup.manager, false)

    expect(lectureStates(setup).at(-1)).not.toHaveProperty("wallsDone")
  })

  it("answers notCurrent to a close or dismiss that names another wall, and none with nothing up", () => {
    const setup = createGame()

    expect(setup.game.closeWall(setup.manager, "shelf")).toBe("none")
    expect(setup.game.dismissWall(setup.manager)).toBe("none")

    setup.game.startWall(setup.manager, WALL)

    expect(setup.game.closeWall(setup.manager, "other")).toBe("notCurrent")
    expect(setup.game.dismissWall(setup.manager, "other")).toBe("notCurrent")
    expect(setup.game.closeWall(setup.zelda)).toBe("notManager")
    expect(lastHost(setup)?.phase).toBe("open")
  })

  it("dismisses an open wall, closing it first, and tells every screen", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)

    expect(setup.game.dismissWall(setup.manager, "shelf")).toBe("accepted")
    expect(lastHost(setup)).toBeNull()
    expect(phoneViews(setup, "zelda-sock").at(-1)).toBeNull()
    expect(lectureStates(setup).at(-1)?.wallsDone).toEqual([
      { id: "shelf", cards: 0 },
    ])
  })

  it("takes ideas only while its slide is up: dismissed open, it goes on when it starts again", async () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.send(setup.zelda, ZELDA_TEXT)
    setup.game.dismissWall(setup.manager, "shelf")

    expect(setup.send(setup.bob, BOB_TEXT)).toBe("closed")

    // The quiz has the room meanwhile, and the wall waits for it.
    expect(setup.game.playQuestion(setup.manager, 0)).toBe("accepted")
    expect(setup.game.startWall(setup.manager, WALL)).toBe("busy")
    await vi.advanceTimersByTimeAsync(60_000)
    setup.emitted.length = 0

    expect(setup.game.startWall(setup.manager, { ...WALL, look: "feed" })).toBe(
      "accepted",
    )
    expect(lastHost(setup)).toMatchObject({
      id: "shelf",
      phase: "open",
      look: "board",
      cards: [{ text: ZELDA_TEXT }],
    })
    expect(phoneViews(setup, "zelda-sock").at(-1)?.mine?.text).toBe(ZELDA_TEXT)
    expect(phoneViews(setup, "bob-sock").at(-1)).toMatchObject({
      phase: "open",
      mine: null,
    })
    expect(lectureStates(setup).at(-1)).not.toHaveProperty("wallsDone")
    expect(setup.send(setup.bob, BOB_TEXT)).toBe("accepted")
  })

  it("gives the host a closed wall as it was left, for a review", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.send(setup.zelda, ZELDA_TEXT)
    setup.game.dismissWall(setup.manager)

    expect(setup.game.wallLeftView(setup.manager, "shelf")).toMatchObject({
      id: "shelf",
      phase: "closed",
      cards: [{ text: ZELDA_TEXT, name: "Zelda" }],
    })
    expect(setup.game.wallLeftView(setup.zelda, "shelf")).toBeNull()
    expect(setup.game.wallLeftView(setup.manager, "other")).toBeNull()
  })
})

describe("Game: cards", () => {
  it("sends a card to the host and back to its author, and nowhere else", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.emitted.length = 0

    expect(setup.send(setup.zelda, ZELDA_TEXT, { group: 1 })).toBe("accepted")
    expect(setup.send(setup.bob, BOB_TEXT, { named: false })).toBe("accepted")

    expect(lastHost(setup)?.cards).toMatchObject([
      { text: ZELDA_TEXT, group: 1, name: "Zelda" },
      { text: BOB_TEXT },
    ])
    expect(lastHost(setup)?.cards[1]).not.toHaveProperty("name")
    expect(phoneViews(setup, "zelda-sock")).toEqual([
      expect.objectContaining({
        mine: { text: ZELDA_TEXT, group: 1, named: true },
      }),
    ])

    const toBob = JSON.stringify(
      setup.emitted.filter(({ target }) => target.includes("bob")),
    )

    expect(toBob).not.toContain(ZELDA_TEXT)
    expect(toBob).not.toContain("Zelda")
  })

  it("answers notPlayer to the host's socket and notLecture in a normal game", () => {
    const setup = createGame()
    const normal = createGame({ lecture: false })

    setup.game.startWall(setup.manager, WALL)

    expect(setup.send(setup.manager, ZELDA_TEXT)).toBe("notPlayer")
    expect(normal.send(normal.zelda, ZELDA_TEXT)).toBe("notLecture")
  })

  it("tells a phone the wall closed when it sends too late", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.game.closeWall(setup.manager)
    setup.emitted.length = 0

    expect(setup.send(setup.zelda, ZELDA_TEXT)).toBe("closed")
    expect(phoneViews(setup, "zelda-sock").at(-1)?.phase).toBe("closed")
  })

  it("takes a card down from the host and the record, and tells its author", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.send(setup.zelda, ZELDA_TEXT)
    setup.send(setup.bob, BOB_TEXT)
    const cardId = lastHost(setup)?.cards[0].id
    setup.emitted.length = 0

    expect(setup.game.removeWallCard(setup.zelda, cardId)).toBe("notManager")
    expect(setup.game.removeWallCard(setup.manager, cardId)).toBe("accepted")
    expect(lastHost(setup)?.cards.map(({ text }) => text)).toEqual([BOB_TEXT])
    expect(phoneViews(setup, "zelda-sock")).toEqual([
      expect.objectContaining({ mine: null, removed: true }),
    ])
    expect(phoneViews(setup, "bob-sock")).toEqual([])
    expect(JSON.stringify(setup.save.mock.lastCall?.[0])).not.toContain(
      ZELDA_TEXT,
    )
    expect(setup.send(setup.zelda, "Sorry")).toBe("removed")
  })

  it("moves a closed wall's count when a card is taken down", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.send(setup.zelda, ZELDA_TEXT)
    setup.game.closeWall(setup.manager)
    setup.game.removeWallCard(setup.manager, lastHost(setup)?.cards[0].id)

    expect(lectureStates(setup).at(-1)?.wallsDone).toEqual([
      { id: "shelf", cards: 0 },
    ])
  })

  it("switches the look and the spotlight, and pins, for the host only", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.send(setup.zelda, ZELDA_TEXT)
    setup.emitted.length = 0

    expect(setup.game.setWallView(setup.manager, "constellation", true)).toBe(
      "accepted",
    )
    expect(
      setup.game.pinWallCard(setup.manager, lastHost(setup)?.cards[0].id),
    ).toBe("accepted")
    expect(lastHost(setup)).toMatchObject({
      look: "constellation",
      spotlight: true,
    })
    expect(lastHost(setup)?.pinned).toBe(lastHost(setup)?.cards[0].id)
    expect(phoneViews(setup, "zelda-sock")).toEqual([])
    expect(setup.game.setWallView(setup.zelda, "feed", undefined)).toBe(
      "notManager",
    )
    expect(setup.game.pinWallCard(setup.zelda, null)).toBe("notManager")
  })

  it("keeps a kicked player's card: it is the room's", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.send(setup.zelda, ZELDA_TEXT)
    setup.game.kickPlayer(setup.manager, "zelda-sock")

    expect(setup.game.wallLeftView(setup.manager, "shelf")).toBeNull()
    setup.game.closeWall(setup.manager)
    expect(lastHost(setup)?.cards).toHaveLength(1)
  })
})

describe("Game: screens that open or come back", () => {
  it("gives the host every card and a player its own on reconnect", () => {
    const setup = createGame()
    const sink: Emitted[] = []

    setup.game.startWall(setup.manager, WALL)
    setup.send(setup.zelda, ZELDA_TEXT)

    setup.game.reconnectManager(
      createClient("manager-back", "manager-client", sink),
    )
    setup.game.reconnectPlayer(createClient("zelda-back", "zelda-client", sink))

    const host = sink.find(
      ({ event }) => event === EVENTS.MANAGER.SUCCESS_RECONNECT,
    )?.payload as { wall?: WallHostView }
    const phone = sink.find(
      ({ event }) => event === EVENTS.PLAYER.SUCCESS_RECONNECT,
    )?.payload as { wall?: WallPhoneView }

    expect(host.wall?.cards.map(({ text }) => text)).toEqual([ZELDA_TEXT])
    expect(phone.wall?.mine?.text).toBe(ZELDA_TEXT)
  })

  it("sends no wall on reconnect when none is on the stage", () => {
    const setup = createGame()
    const sink: Emitted[] = []

    setup.game.reconnectManager(
      createClient("manager-back", "manager-client", sink),
    )

    expect(
      sink.find(({ event }) => event === EVENTS.MANAGER.SUCCESS_RECONNECT)
        ?.payload,
    ).not.toHaveProperty("wall")
  })

  it("answers a sync with the sender's own view, and a stranger with null", () => {
    const setup = createGame()
    const stranger = createClient("stranger", "stranger-client", setup.emitted)

    setup.game.startWall(setup.manager, WALL)
    setup.send(setup.zelda, ZELDA_TEXT)
    setup.emitted.length = 0

    setup.game.syncWall(setup.manager)
    setup.game.syncWall(setup.bob)
    setup.game.syncWall(stranger)

    expect(to(setup, "socket:manager", EVENTS.WALL.HOST)).toEqual([
      expect.objectContaining({ id: "shelf" }),
    ])
    expect(to(setup, "socket:bob-sock", EVENTS.WALL.STATE)).toEqual([
      expect.objectContaining({ mine: null }),
    ])
    expect(to(setup, "socket:stranger", EVENTS.WALL.STATE)).toEqual([null])
  })
})

describe("Game: the record", () => {
  it("writes the room's walls through, and settles a failed write when the room closes", () => {
    let works = false
    const setup = createGame({ saves: () => works })

    setup.game.startWall(setup.manager, WALL)
    setup.send(setup.zelda, ZELDA_TEXT)

    expect(setup.save).toHaveBeenCalledTimes(2)
    expect(setup.game.getWallRecord()?.walls[0].cards).toHaveLength(1)

    works = true
    setup.game.close("errors:game.managerDisconnected")

    expect(setup.save).toHaveBeenCalledTimes(3)
    expect(setup.save.mock.lastCall?.[0]).toMatchObject({
      gameSubject: "Moon",
      walls: [{ id: "shelf", cards: [{ text: ZELDA_TEXT, name: "Zelda" }] }],
    })
  })

  it("takes nothing more once the room has closed", () => {
    const setup = createGame()

    setup.game.startWall(setup.manager, WALL)
    setup.send(setup.zelda, ZELDA_TEXT)
    setup.game.close("errors:game.managerDisconnected")
    setup.save.mockClear()

    expect(setup.send(setup.bob, BOB_TEXT)).toBe("closed")
    expect(setup.save).not.toHaveBeenCalled()

    setup.game.syncWall(setup.manager)
    expect(to(setup, "socket:manager", EVENTS.WALL.HOST)).toEqual([null])
  })

  it("keeps a record id for the records page, and none before the first wall", () => {
    const setup = createGame()

    expect(setup.game.wallRecordId()).toBeNull()

    setup.game.startWall(setup.manager, WALL)

    expect(setup.game.wallRecordId()).toEqual(expect.any(String))
  })
})
