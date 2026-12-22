import { EVENTS } from "@razzia/common/constants"
import type { LectureState } from "@razzia/common/types/game"
import { STATUS } from "@razzia/common/types/game/status"
import type { ManagerConfig } from "@razzia/common/types/manager"
import type { WallHostView } from "@razzia/common/types/wall"
import type { BridgeMessage } from "@razzia/web/features/deck/protocol"
import { useDeckBridge } from "@razzia/web/features/deck/use-deck-bridge"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { usePollStore } from "@razzia/web/features/poll/stores/poll"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const DECK = "http://localhost:8776"

type Handler = (..._args: never[]) => void
type Ack = (_error: Error | null, _reply?: unknown) => void

const mocks = vi.hoisted(() => {
  const ackEmit = vi.fn()

  return {
    handlers: new Map<string, Handler>(),
    navigate: vi.fn(),
    setSuppressed: vi.fn(),
    router: { pathname: "/manager" },
    ackEmit,
    socket: { emit: vi.fn(), timeout: vi.fn(() => ({ emit: ackEmit })) },
  }
})

vi.mock("@razzia/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: mocks.socket, isConnected: true }),
  useEvent: (event: string, callback: Handler) => {
    mocks.handlers.set(event, callback)
  },
}))

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
  useRouterState: ({
    select,
  }: {
    select: (_state: { location: { pathname: string } }) => string
  }) => select({ location: { pathname: mocks.router.pathname } }),
}))

vi.mock("@razzia/web/features/game/stores/sound", () => ({
  // Read as a hook (the sound setting the deck is told) and through getState.
  useSoundStore: Object.assign(
    (select: (_state: { muted: boolean; volume: number }) => unknown) =>
      select({ muted: false, volume: 1 }),
    { getState: () => ({ setSuppressed: mocks.setSuppressed }) },
  ),
}))

const config = {
  quizz: [],
  results: [],
  game: { visuals: {}, resolvedVisuals: {} },
} as unknown as ManagerConfig

const lectureState = (overrides: Partial<LectureState> = {}): LectureState => ({
  inviteCode: "123456",
  total: 6,
  played: [],
  current: null,
  finished: false,
  ...overrides,
})

const definition = {
  id: "one-change",
  prompt: "One thing you would change?",
  look: "board",
  groups: ["Label Alpha", "Label Beta"],
}

const hostView = (extra: Partial<WallHostView> = {}): WallHostView => ({
  id: "one-change",
  prompt: "One thing you would change?",
  groups: ["Label Alpha", "Label Beta"],
  phase: "open",
  look: "feed",
  spotlight: false,
  pinned: null,
  cards: [
    {
      id: "c1",
      n: 1,
      text: "Answer number one",
      group: 0,
      name: "Alice",
      at: "2026-12-20T10:00:00.000Z",
    },
    {
      id: "c2",
      n: 2,
      text: "Answer number two",
      name: "Bobby",
      at: "2026-12-20T10:01:00.000Z",
    },
  ],
  ...extra,
})

// A room where two walls have closed, and the first one as it was left.
const done = lectureState({
  wallsDone: [
    { id: "one-change", cards: 2 },
    { id: "other", cards: 0 },
  ],
})
const left = hostView({ phase: "closed", look: "board" })

const fire = (event: string, ...args: unknown[]) => {
  act(() => {
    mocks.handlers.get(event)?.(...(args as never[]))
  })
}

const sendCommand = (
  body: Record<string, unknown>,
  { origin = DECK, source = window as Window | null } = {},
) => {
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { source: "neorazz-embed", v: 1, ...body },
        origin,
        source,
      }),
    )
  })
}

// This page is the manager of a lecture game showing the lobby.
const attach = (lecture: LectureState | null = lectureState()) => {
  act(() => {
    useManagerStore.setState({
      gameId: "g-1",
      status: {
        name: STATUS.SHOW_ROOM,
        data: { inviteCode: "123456" },
      } as never,
      lecture,
      config,
    })
  })
  fire(EVENTS.MANAGER.SUCCESS_RECONNECT, {})
}

const showWall = (view: WallHostView | null) => {
  act(() => {
    useWallStore.getState().applyHost(view)
  })
}

const postMessage = vi.fn<(_message: BridgeMessage, _origin: string) => void>()

const posted = () => postMessage.mock.calls.map(([message]) => message)

const results = () =>
  posted().flatMap((message) => (message.type === "result" ? [message] : []))

const errorCodes = () =>
  posted().flatMap((message) =>
    message.type === "error" ? [message.code] : [],
  )

const lastState = () =>
  posted()
    .flatMap((message) =>
      message.type === "status" || message.type === "ready"
        ? [message.state]
        : [],
    )
    .at(-1)

const sentOf = (event: string) =>
  mocks.ackEmit.mock.calls.filter(([sent]) => sent === event)

// The ack of a command sent to the room, answered the way the server would.
const answerCall = (
  call: unknown[] | undefined,
  reply: unknown,
  error: Error | null = null,
) => {
  const callback = call?.[2] as Ack

  act(() => {
    callback(error, reply)
  })
}

const answer = (reply: unknown, error: Error | null = null) => {
  answerCall(mocks.ackEmit.mock.calls.at(-1), reply, error)
}

const render = () => {
  renderHook(() => {
    useDeckBridge()
  })
  sendCommand({ type: "hello" })
}

describe("useDeckBridge and the idea wall", () => {
  beforeEach(() => {
    mocks.handlers.clear()
    mocks.navigate.mockReset()
    mocks.setSuppressed.mockReset()
    mocks.socket.emit.mockReset()
    mocks.ackEmit.mockReset()
    mocks.router.pathname = "/manager"
    useManagerStore.getState().reset()
    usePollStore.getState().reset()
    useWallStore.getState().reset()
    postMessage.mockReset()
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => undefined,
    })
    vi.spyOn(window, "postMessage").mockImplementation(
      (message: unknown, origin: unknown) => {
        postMessage(message as BridgeMessage, origin as string)
      },
    )
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  // What it tells the deck
  it("says at hello that it runs walls, which looks it draws, and that none is up", () => {
    render()

    expect(lastState()?.features).toContain("wall")
    expect(lastState()).toMatchObject({
      wall: null,
      wallsDone: [],
      reviewingWall: null,
      wallLooks: ["feed", "constellation", "columns", "board"],
    })
  })

  it("reports the wall on the stage as a count, and the walls that already ran", () => {
    render()
    attach(lectureState({ wallsDone: [{ id: "earlier", cards: 7 }] }))

    showWall(hostView())

    expect(lastState()).toMatchObject({
      wall: {
        id: "one-change",
        phase: "open",
        look: "feed",
        spotlight: false,
        cards: 2,
      },
      wallsDone: [{ id: "earlier", cards: 7 }],
    })

    showWall(hostView({ phase: "closed", look: "board", spotlight: true }))

    expect(lastState()?.wall).toEqual({
      id: "one-change",
      phase: "closed",
      look: "board",
      spotlight: true,
      cards: 2,
    })

    showWall(null)

    expect(lastState()?.wall).toBeNull()
  })

  it("carries no answer, name or group label in any message", () => {
    render()
    attach(lectureState({ wallsDone: [{ id: "one-change", cards: 2 }] }))
    showWall(hostView({ phase: "closed" }))
    sendCommand({ type: "dismissWall" })
    answer("accepted")

    const everything = JSON.stringify(posted())

    expect(everything).toContain("one-change")

    for (const secret of [
      "Answer number",
      "Alice",
      "Bobby",
      "Label Alpha",
      "One thing you would change",
    ]) {
      expect(everything).not.toContain(secret)
    }
  })

  // Starting a wall
  it("sends the definition to the game it manages and reports the outcome", () => {
    render()
    attach()

    sendCommand({ type: "startWall", wall: definition })

    expect(sentOf(EVENTS.MANAGER.START_WALL)).toEqual([
      [
        EVENTS.MANAGER.START_WALL,
        { gameId: "g-1", wall: definition },
        expect.any(Function),
      ],
    ])

    answer("accepted")

    expect(results().at(-1)).toEqual({
      source: "razzia-bridge",
      v: 1,
      type: "result",
      command: "startWall",
      outcome: "accepted",
    })
  })

  it.each([
    "busy",
    "notLecture",
    "notManager",
    "notFound",
    "alreadyRan",
    "full",
  ])("reports %s as ignored, with the reason and no error", (outcome) => {
    render()
    attach()
    sendCommand({ type: "startWall", wall: definition })

    answer(outcome)

    expect(results().at(-1)).toMatchObject({
      command: "startWall",
      outcome: "ignored",
      reason: outcome,
    })
    expect(errorCodes()).toEqual([])
  })

  it("reports a definition that breaks the rules as ignored, and as wallInvalid", () => {
    render()
    attach()
    sendCommand({ type: "startWall", wall: { ...definition, groups: ["a"] } })

    answer("invalid")

    expect(results().at(-1)).toMatchObject({
      command: "startWall",
      outcome: "ignored",
      reason: "invalid",
    })
    expect(errorCodes()).toEqual(["wallInvalid"])
  })

  it("reports a server that never answers as noAck, not as a result", () => {
    render()
    attach()
    sendCommand({ type: "startWall", wall: definition })

    answer(undefined, new Error("operation has timed out"))

    expect(errorCodes()).toEqual(["noAck"])
    expect(results()).toEqual([])
  })

  it("never queues a wall command for a page that is not yet the manager", () => {
    render()

    sendCommand({ type: "startWall", wall: definition })
    sendCommand({ type: "closeWall" })
    sendCommand({ type: "dismissWall" })
    sendCommand({ type: "wallView", look: "feed" })

    expect(results().map(({ command, reason }) => [command, reason])).toEqual([
      ["startWall", "notAttached"],
      ["closeWall", "notAttached"],
      ["dismissWall", "notAttached"],
      ["wallView", "notAttached"],
    ])

    // Attaching later must not run them: the wall would ask the room on
    // whatever slide the deck has reached by then.
    attach()

    expect(mocks.ackEmit).not.toHaveBeenCalled()
  })

  it("sends nothing to a game that is not a lecture room", () => {
    render()
    attach(null)

    sendCommand({ type: "startWall", wall: definition })

    expect(results().at(-1)).toMatchObject({
      outcome: "ignored",
      reason: "notLecture",
    })
    expect(mocks.ackEmit).not.toHaveBeenCalled()
  })

  it("answers a start that is not shaped like one with invalid and wallInvalid, to the deck, and sends nothing", () => {
    render()
    attach()
    postMessage.mockClear()

    sendCommand({ type: "startWall", wall: "one-change" })
    sendCommand({ type: "startWall", wall: { ...definition, look: 3 } })

    const reply = [
      [
        {
          source: "razzia-bridge",
          v: 1,
          type: "result",
          command: "startWall",
          outcome: "ignored",
          reason: "invalid",
        },
        DECK,
      ],
      [
        {
          source: "razzia-bridge",
          v: 1,
          type: "error",
          code: "wallInvalid",
          command: "startWall",
        },
        DECK,
      ],
    ]

    expect(postMessage.mock.calls).toEqual([...reply, ...reply])
    expect(mocks.ackEmit).not.toHaveBeenCalled()
  })

  it("still drops other malformed messages, and strangers' starts, without a word", () => {
    render()
    attach()
    postMessage.mockClear()

    sendCommand({ type: "startWalls", wall: definition })
    sendCommand({ type: "wallView", spotlight: "on" })
    sendCommand({ type: "startWall", wall: definition }, { source: null })
    sendCommand(
      { type: "startWall", wall: definition },
      { origin: "https://evil.example" },
    )
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { source: "neorazz-embed", v: 2, type: "startWall" },
        origin: DECK,
        source: window,
      }),
    )

    expect(postMessage).not.toHaveBeenCalled()
    expect(mocks.ackEmit).not.toHaveBeenCalled()
  })

  // Closing and dismissing it
  it("passes a close and a dismiss on to the room, with the wall they name", () => {
    render()
    attach()

    sendCommand({ type: "closeWall" })
    expect(sentOf(EVENTS.MANAGER.CLOSE_WALL)).toEqual([
      [EVENTS.MANAGER.CLOSE_WALL, { gameId: "g-1" }, expect.any(Function)],
    ])
    answer("accepted")

    sendCommand({ type: "dismissWall", wallId: "one-change", gameId: "g-1" })
    expect(sentOf(EVENTS.MANAGER.DISMISS_WALL)).toEqual([
      [
        EVENTS.MANAGER.DISMISS_WALL,
        { gameId: "g-1", wallId: "one-change" },
        expect.any(Function),
      ],
    ])
    answer("notCurrent")

    expect(
      results().map(({ command, outcome, reason }) => [
        command,
        outcome,
        reason,
      ]),
    ).toEqual([
      ["closeWall", "accepted", undefined],
      ["dismissWall", "ignored", "notCurrent"],
    ])
    expect(errorCodes()).toEqual([])
  })

  it("refuses a close or dismiss for a game it no longer hosts, sending nothing", () => {
    render()
    attach()

    sendCommand({ type: "closeWall", wallId: "one-change", gameId: "g-old" })
    sendCommand({ type: "dismissWall", gameId: "g-old" })

    expect(mocks.ackEmit).not.toHaveBeenCalled()
    expect(results().map(({ command, reason }) => [command, reason])).toEqual([
      ["closeWall", "notCurrent"],
      ["dismissWall", "notCurrent"],
    ])
  })

  // The live switch
  it("sends the live switch to the room with only the fields it was given", () => {
    render()
    attach()
    showWall(hostView())

    sendCommand({ type: "wallView", look: "board" })
    answer("accepted")
    sendCommand({ type: "wallView", spotlight: true })
    answer("accepted")
    sendCommand({ type: "wallView", look: "columns", spotlight: false })
    answer("invalid")

    expect(
      sentOf(EVENTS.MANAGER.WALL_VIEW).map((call) => call[1] as unknown),
    ).toEqual([
      { gameId: "g-1", look: "board" },
      { gameId: "g-1", spotlight: true },
      { gameId: "g-1", look: "columns", spotlight: false },
    ])
    expect(results().map(({ outcome, reason }) => [outcome, reason])).toEqual([
      ["accepted", undefined],
      ["accepted", undefined],
      ["ignored", "invalid"],
    ])
    // Only a start that breaks the rules is an error a deck shows.
    expect(errorCodes()).toEqual([])
  })

  // The quiz under a wall
  it("will not run a quiz step while a wall holds the room, and says so", () => {
    render()
    attach()
    showWall(hostView({ phase: "closed" }))
    postMessage.mockClear()
    mocks.socket.emit.mockClear()

    sendCommand({ type: "leaderboard" })
    sendCommand({ type: "play", question: 0 })
    sendCommand({ type: "finish" })

    expect(
      results().map(({ command, outcome, reason }) => [
        command,
        outcome,
        reason,
      ]),
    ).toEqual([
      ["leaderboard", "ignored", "busy"],
      ["play", "ignored", "busy"],
      ["finish", "ignored", "busy"],
    ])
    expect(mocks.socket.emit).not.toHaveBeenCalled()
    expect(mocks.ackEmit).not.toHaveBeenCalled()

    showWall(null)
    sendCommand({ type: "play", question: 0 })

    expect(sentOf(EVENTS.MANAGER.PLAY_QUESTION)).toHaveLength(1)
  })

  it("does not silence the page for a wall: visibility alone decides", () => {
    render()
    sendCommand({ type: "visibility", visible: true })
    attach()
    mocks.setSuppressed.mockReset()

    showWall(hostView())

    expect(mocks.setSuppressed).not.toHaveBeenCalledWith(true)

    sendCommand({ type: "visibility", visible: false })

    expect(mocks.setSuppressed).toHaveBeenLastCalledWith(true)
  })

  // Showing a closed wall again
  it("reviewWall: fetches it from the room and shows it here only", () => {
    render()
    attach(done)

    sendCommand({ type: "reviewWall", id: "one-change" })

    expect(sentOf(EVENTS.MANAGER.WALL_GET)).toEqual([
      [
        EVENTS.MANAGER.WALL_GET,
        { gameId: "g-1", wallId: "one-change" },
        expect.any(Function),
      ],
    ])
    // Not shown until it comes.
    expect(useWallStore.getState().review).toBeNull()

    answer(left)

    expect(useWallStore.getState().review).toEqual(left)
    expect(lastState()).toMatchObject({
      reviewingWall: "one-change",
      wall: null,
    })
    // Nothing else goes to the room: its stage and its phones stay as they
    // are. No answer either: the deck reads `reviewingWall`.
    expect(mocks.ackEmit).toHaveBeenCalledTimes(1)
    expect(mocks.socket.emit).not.toHaveBeenCalledWith(
      EVENTS.MANAGER.START_WALL,
      expect.anything(),
      expect.anything(),
    )
    expect(results()).toEqual([])

    sendCommand({ type: "reviewWall", id: null })

    expect(useWallStore.getState().review).toBeNull()
    expect(lastState()).toMatchObject({ reviewingWall: null })
  })

  it("reviewWall: asks for nothing for a wall that did not close here, or before it is attached", () => {
    render()
    sendCommand({ type: "reviewWall", id: "one-change" })

    attach(done)
    sendCommand({ type: "reviewWall", id: "never-ran" })

    expect(mocks.ackEmit).not.toHaveBeenCalled()
    expect(useWallStore.getState().review).toBeNull()
  })

  it("reviewWall: shows the last wall asked for, whatever order the answers come in", () => {
    render()
    attach(done)

    sendCommand({ type: "reviewWall", id: "one-change" })
    const first = mocks.ackEmit.mock.calls.at(-1)
    sendCommand({ type: "reviewWall", id: "other" })
    const second = mocks.ackEmit.mock.calls.at(-1)

    answerCall(second, hostView({ id: "other", phase: "closed", cards: [] }))
    answerCall(first, left)

    expect(useWallStore.getState().review?.id).toBe("other")

    // Stopping drops an answer still on its way.
    sendCommand({ type: "reviewWall", id: "one-change" })
    const third = mocks.ackEmit.mock.calls.at(-1)
    sendCommand({ type: "reviewWall", id: null })
    answerCall(third, left)

    expect(useWallStore.getState().review).toBeNull()
  })

  it("reviewWall: says noAck when the room does not answer, and shows nothing", () => {
    render()
    attach(done)
    sendCommand({ type: "reviewWall", id: "other" })
    answer(hostView({ id: "other", phase: "closed", cards: [] }))

    sendCommand({ type: "reviewWall", id: "one-change" })
    answer(undefined, new Error("operation has timed out"))

    expect(errorCodes()).toEqual(["noAck"])
    expect(posted().find(({ type }) => type === "error")).toMatchObject({
      code: "noAck",
      command: "reviewWall",
    })
    expect(useWallStore.getState().review).toBeNull()
  })

  it("reviewWall: keeps the wall shown, in the look the deck gave it, when asked for it again", () => {
    render()
    attach(done)
    sendCommand({ type: "reviewWall", id: "one-change" })
    answer(left)

    sendCommand({ type: "wallView", look: "constellation" })
    sendCommand({ type: "reviewWall", id: "one-change" })

    expect(sentOf(EVENTS.MANAGER.WALL_GET)).toHaveLength(1)
    expect(useWallStore.getState().review?.look).toBe("constellation")
  })

  it("reviewWall: changes the look of the wall shown again here, sending nothing to the room", () => {
    render()
    attach(done)
    showWall(hostView({ id: "live-one" }))
    sendCommand({ type: "reviewWall", id: "one-change" })
    answer(left)
    mocks.ackEmit.mockClear()

    sendCommand({ type: "wallView", look: "columns", spotlight: true })

    expect(useWallStore.getState().review).toMatchObject({
      id: "one-change",
      look: "columns",
      spotlight: true,
    })
    // The wall on the stage is the room's, and stays as it is.
    expect(useWallStore.getState().host?.look).toBe("feed")
    expect(mocks.ackEmit).not.toHaveBeenCalled()
    expect(results().at(-1)).toMatchObject({
      command: "wallView",
      outcome: "accepted",
    })
  })

  it("reviewWall: refuses a look the wall shown again cannot take, and changes nothing", () => {
    render()
    attach(done)
    sendCommand({ type: "reviewWall", id: "one-change" })
    answer(hostView({ phase: "closed", groups: [] }))

    sendCommand({ type: "wallView", look: "columns" })
    sendCommand({ type: "wallView", look: "word-cloud", spotlight: true })

    expect(useWallStore.getState().review).toMatchObject({
      look: "feed",
      spotlight: false,
    })
    expect(results().map(({ outcome, reason }) => [outcome, reason])).toEqual([
      ["ignored", "invalid"],
      ["ignored", "invalid"],
    ])
  })

  it("reviewWall: gives way to a wall that starts, and only then", () => {
    render()
    attach(done)
    sendCommand({ type: "reviewWall", id: "one-change" })
    answer(left)

    sendCommand({ type: "startWall", wall: { ...definition, id: "next" } })
    answer("busy")
    expect(useWallStore.getState().review?.id).toBe("one-change")

    // One more review is on its way when the next start is accepted.
    sendCommand({ type: "reviewWall", id: "other" })

    const late = mocks.ackEmit.mock.calls.at(-1)

    sendCommand({ type: "startWall", wall: { ...definition, id: "next" } })
    answer("accepted")
    answerCall(late, hostView({ id: "other", phase: "closed" }))

    expect(useWallStore.getState().review).toBeNull()
    expect(lastState()).toMatchObject({ reviewingWall: null })
  })

  it("reviewWall: drops a wall shown again when the room changes", () => {
    render()
    attach(done)
    sendCommand({ type: "reviewWall", id: "one-change" })
    answer(left)

    // Restart: the new room has run nothing.
    act(() => {
      useManagerStore.setState({ gameId: "g-2", lecture: lectureState() })
    })

    expect(useWallStore.getState().review).toBeNull()
    expect(lastState()).toMatchObject({ reviewingWall: null })
  })

  it("reviewWall: drops an answer that comes back for a room this page left", () => {
    render()
    attach(done)
    sendCommand({ type: "reviewWall", id: "one-change" })

    act(() => {
      useManagerStore.setState({ gameId: "g-2", lecture: done })
    })
    answer(left)

    expect(useWallStore.getState().review).toBeNull()
  })

  it("keeps finished phones on the wait while a wall is up or shown again", () => {
    const standings = () =>
      mocks.socket.emit.mock.calls
        .filter(([event]) => event === EVENTS.MANAGER.SHOW_STANDINGS)
        .map(([, payload]) => (payload as { shown: boolean }).shown)

    render()
    sendCommand({ type: "visibility", visible: true })
    attach(
      lectureState({
        finished: true,
        wallsDone: [{ id: "one-change", cards: 2 }],
      }),
    )

    expect(standings()).toEqual([true])

    showWall(hostView())
    showWall(null)
    sendCommand({ type: "reviewWall", id: "one-change" })
    answer(hostView({ phase: "closed" }))
    sendCommand({ type: "reviewWall", id: null })

    expect(standings()).toEqual([true, false, true, false, true])
  })

  it("forgets the wall when the login is gone", () => {
    render()
    attach()
    showWall(hostView())

    fire(EVENTS.MANAGER.UNAUTHORIZED)

    expect(useWallStore.getState().host).toBeNull()
    expect(lastState()).toMatchObject({ wall: null })
  })
})
