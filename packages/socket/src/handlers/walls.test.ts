import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { EVENTS } from "@razzia/common/constants"
import type { Quizz } from "@razzia/common/types/game"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import type {
  WallHostView,
  WallRecordReply,
  WallsListReply,
} from "@razzia/common/types/wall"
import { gameSocketHandlers } from "@razzia/socket/handlers/game"
import { managerSocketHandlers } from "@razzia/socket/handlers/manager"
import { wallsSocketHandlers } from "@razzia/socket/handlers/walls"
import Game from "@razzia/socket/services/game"
import manager from "@razzia/socket/services/manager"
import Registry from "@razzia/socket/services/registry"
import { saveWallRecord } from "@razzia/socket/services/wall-store"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The idea wall through its real handlers, rooms and store, on a scratch
// config folder: the host's commands, a phone's card, and the records page,
// which needs the manager login.

type Handler = (...args: unknown[]) => unknown

interface Emitted {
  target: string
  event: string
  payload: unknown
}

const emitted: Emitted[] = []

const io = {
  to: vi.fn((target: string) => ({
    emit: (event: string, payload: unknown) => {
      emitted.push({ target, event, payload })
    },
  })),
  in: vi.fn(() => ({ socketsLeave: vi.fn() })),
} as unknown as Server

let clientCount = 0

const connect = (name: string) => {
  clientCount += 1

  const id = `${name}-sock-${clientCount}`
  const clientId = `${name}-client-${clientCount}`
  const handlers = new Map<string, Handler[]>()
  const socket = {
    id,
    handshake: { auth: { clientId }, address: "127.0.0.1" },
    emit: vi.fn((event: string, payload: unknown) => {
      emitted.push({ target: id, event, payload })
    }),
    join: vi.fn(),
    to: vi.fn(() => ({ emit: vi.fn() })),
    on: vi.fn((event: string, handler: Handler) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler])

      return socket
    }),
  } as unknown as Socket

  for (const register of [
    managerSocketHandlers,
    gameSocketHandlers,
    wallsSocketHandlers,
  ]) {
    register({ io, socket })
  }

  const call = (event: string, ...args: unknown[]) => {
    for (const handler of handlers.get(event) ?? []) {
      handler(...args)
    }
  }

  const ack = (event: string, message?: unknown): unknown => {
    const reply = vi.fn()

    call(event, message, reply)

    return reply.mock.calls[0]?.[0] as unknown
  }

  const received = (event?: string) =>
    emitted.filter(
      (entry) => entry.target === id && (!event || entry.event === event),
    )

  return { socket, id, clientId, call, ack, received }
}

type Client = ReturnType<typeof connect>

const quizz: Quizz = {
  subject: "Moon",
  questions: [
    {
      question: "Pick one",
      answers: ["No", "Yes"],
      solutions: [1],
      cooldown: 1,
      time: 5,
    },
  ],
}

const WALL = {
  id: "shelf",
  prompt: "What did you always want to make?",
  groups: ["Time", "Cost"],
}

const TEXT = "A quaternion zoo for the eighth grade"

const registry = Registry.getInstance()
let root = ""
let nonceCount = 0

const room = () => {
  const host = connect("host")

  manager.login(host.socket)

  const game = new Game({
    io,
    socket: host.socket,
    quizz,
    visuals: {},
    lecture: true,
    onPollSettled: () => true,
    saveAsks: () => true,
  })
  const zelda = connect("zelda")

  registry.addGame(game)
  game.join(zelda.socket, "Zelda")

  return { game, host, zelda }
}

const sendCard = (from: Client, gameId: string, text = TEXT) => {
  nonceCount += 1

  return from.ack(EVENTS.WALL.SEND, {
    gameId,
    wallId: "shelf",
    text,
    group: 0,
    named: true,
    nonce: `nonce-${String(nonceCount).padStart(4, "0")}`,
  })
}

const lastHost = (client: Client) =>
  client.received(EVENTS.WALL.HOST).at(-1)?.payload as WallHostView | null

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(Date.parse("2026-12-20T14:32:10.000Z"))
  root = mkdtempSync(join(tmpdir(), "razzia-walls-handlers-"))
  process.env.CONFIG_PATH = root
  vi.spyOn(console, "log").mockImplementation(() => undefined)
})

afterEach(() => {
  registry.getAllGames().forEach(({ gameId }) => {
    registry.removeGame(gameId)
  })
  emitted.length = 0
  vi.restoreAllMocks()
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

describe("the wall's commands", () => {
  it("starts, takes a card and closes, answering through the ack", () => {
    const { game, host, zelda } = room()
    const { gameId } = game

    expect(host.ack(EVENTS.MANAGER.START_WALL, { gameId, wall: WALL })).toBe(
      "accepted",
    )
    expect(sendCard(zelda, gameId)).toBe("accepted")
    expect(lastHost(host)?.cards).toMatchObject([
      { text: TEXT, group: 0, name: "Zelda" },
    ])
    expect(
      host.ack(EVENTS.MANAGER.CLOSE_WALL, { gameId, wallId: "shelf" }),
    ).toBe("accepted")
    expect(lastHost(host)?.phase).toBe("closed")
  })

  it("answers notCurrent to a close or dismiss whose wall id is not a slug", () => {
    const { game, host } = room()
    const { gameId } = game

    host.ack(EVENTS.MANAGER.START_WALL, { gameId, wall: WALL })

    expect(
      host.ack(EVENTS.MANAGER.CLOSE_WALL, { gameId, wallId: "../shelf" }),
    ).toBe("notCurrent")
    expect(host.ack(EVENTS.MANAGER.DISMISS_WALL, { gameId, wallId: 7 })).toBe(
      "notCurrent",
    )
    expect(lastHost(host)?.phase).toBe("open")
  })

  it("switches the view, pins, removes and hands back a closed wall", () => {
    const { game, host, zelda } = room()
    const { gameId } = game

    host.ack(EVENTS.MANAGER.START_WALL, { gameId, wall: WALL })
    sendCard(zelda, gameId)
    const cardId = lastHost(host)?.cards[0].id

    expect(
      host.ack(EVENTS.MANAGER.WALL_VIEW, {
        gameId,
        look: "columns",
        spotlight: true,
      }),
    ).toBe("accepted")
    expect(host.ack(EVENTS.MANAGER.WALL_PIN, { gameId, cardId })).toBe(
      "accepted",
    )
    expect(host.ack(EVENTS.MANAGER.WALL_PIN, { gameId })).toBe("invalid")
    expect(host.ack(EVENTS.MANAGER.WALL_REMOVE, { gameId, cardId })).toBe(
      "accepted",
    )
    host.ack(EVENTS.MANAGER.DISMISS_WALL, { gameId })

    expect(
      host.ack(EVENTS.MANAGER.WALL_GET, { gameId, wallId: "shelf" }),
    ).toMatchObject({ id: "shelf", look: "columns", cards: [] })
    expect(
      zelda.ack(EVENTS.MANAGER.WALL_GET, { gameId, wallId: "shelf" }),
    ).toBeNull()
  })

  it("answers a phone's card for a room that is gone with notPlayer, and its sync with null", () => {
    const { zelda } = room()

    expect(sendCard(zelda, "no-such-room")).toBe("notPlayer")

    zelda.call(EVENTS.WALL.SYNC, { gameId: "no-such-room" })

    expect(zelda.received(EVENTS.WALL.STATE).at(-1)?.payload).toBeNull()
  })

  it("logs nothing about a card, whatever the outcome", () => {
    const { game, host, zelda } = room()
    const { gameId } = game
    const logs = [
      vi.spyOn(console, "log"),
      vi.spyOn(console, "warn").mockImplementation(() => undefined),
      vi.spyOn(console, "error").mockImplementation(() => undefined),
    ]

    host.ack(EVENTS.MANAGER.START_WALL, { gameId, wall: WALL })
    sendCard(zelda, gameId)
    sendCard(zelda, gameId, `${TEXT} again`)
    sendCard(zelda, gameId, "x".repeat(200))

    const logged = JSON.stringify(logs.map((spy) => spy.mock.calls))

    expect(logged).not.toContain("quaternion")
    expect(logged).not.toContain("Zelda")
    expect(logged).not.toContain(zelda.clientId)
  })
})

describe("the records page", () => {
  it("needs the manager login for every event", () => {
    const stranger = connect("stranger")

    expect(stranger.ack(EVENTS.WALLS.LIST, {})).toEqual({
      outcome: "unauthorized",
    })
    expect(stranger.ack(EVENTS.WALLS.GET, { recordId: "rec-1" })).toEqual({
      outcome: "unauthorized",
    })
    expect(stranger.ack(EVENTS.WALLS.DELETE, { recordId: "rec-1" })).toBe(
      "unauthorized",
    )
    expect(stranger.received(EVENTS.MANAGER.UNAUTHORIZED)).toHaveLength(3)
  })

  it("lists a live room's record from the room and earlier ones from disk, newest first", () => {
    saveWallRecord({
      id: "earlier",
      gameSubject: "Tides",
      date: "2026-12-01T09:00:00.000Z",
      walls: [],
    })

    const { game, host, zelda } = room()

    host.ack(EVENTS.MANAGER.START_WALL, { gameId: game.gameId, wall: WALL })
    sendCard(zelda, game.gameId)

    const reader = connect("reader")

    manager.login(reader.socket)

    const reply = reader.ack(EVENTS.WALLS.LIST, {}) as WallsListReply

    expect(reply).toEqual({
      outcome: "accepted",
      records: [
        {
          id: game.wallRecordId(),
          gameSubject: "Moon",
          date: "2026-12-20T14:32:00.000Z",
          walls: 1,
          cards: 1,
          live: true,
        },
        {
          id: "earlier",
          gameSubject: "Tides",
          date: "2026-12-01T09:00:00.000Z",
          walls: 0,
          cards: 0,
          live: false,
        },
      ],
    })
  })

  it("takes the ack alone, without a message", () => {
    const reader = connect("reader")
    const reply = vi.fn()

    manager.login(reader.socket)
    reader.call(EVENTS.WALLS.LIST, reply)

    expect(reply).toHaveBeenCalledWith({ outcome: "accepted", records: [] })
  })

  it("reads a record, live or kept, and refuses a bad id", () => {
    saveWallRecord({
      id: "earlier",
      gameSubject: "Tides",
      date: "2026-12-01T09:00:00.000Z",
      walls: [],
    })

    const { game, host, zelda } = room()

    host.ack(EVENTS.MANAGER.START_WALL, { gameId: game.gameId, wall: WALL })
    sendCard(zelda, game.gameId)

    const reader = connect("reader")

    manager.login(reader.socket)

    const live = reader.ack(EVENTS.WALLS.GET, {
      recordId: game.wallRecordId(),
    }) as WallRecordReply

    expect(live).toMatchObject({
      outcome: "accepted",
      live: true,
      record: { walls: [{ id: "shelf", cards: [{ text: TEXT }] }] },
    })
    expect(reader.ack(EVENTS.WALLS.GET, { recordId: "earlier" })).toMatchObject(
      { outcome: "accepted", live: false },
    )
    expect(reader.ack(EVENTS.WALLS.GET, { recordId: "../game" })).toEqual({
      outcome: "invalid",
    })
    expect(reader.ack(EVENTS.WALLS.GET, { recordId: "missing" })).toEqual({
      outcome: "notFound",
    })
  })

  it("deletes a kept record, never a live room's", () => {
    saveWallRecord({
      id: "earlier",
      gameSubject: "Tides",
      date: "2026-12-01T09:00:00.000Z",
      walls: [],
    })

    const { game, host } = room()

    host.ack(EVENTS.MANAGER.START_WALL, { gameId: game.gameId, wall: WALL })

    const reader = connect("reader")

    manager.login(reader.socket)

    expect(
      reader.ack(EVENTS.WALLS.DELETE, { recordId: game.wallRecordId() }),
    ).toBe("live")
    expect(reader.ack(EVENTS.WALLS.DELETE, { recordId: "earlier" })).toBe(
      "accepted",
    )
    expect(reader.ack(EVENTS.WALLS.DELETE, { recordId: "earlier" })).toBe(
      "notFound",
    )
    expect(reader.ack(EVENTS.WALLS.DELETE, { recordId: 5 })).toBe("invalid")
  })
})
