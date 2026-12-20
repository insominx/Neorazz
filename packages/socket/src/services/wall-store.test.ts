import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { WallRecord } from "@razzia/common/types/wall"
import {
  deleteWallRecord,
  getWallRecordById,
  listWallRecordMeta,
  saveWallRecord,
} from "@razzia/socket/services/wall-store"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let root = ""

const record = (id: string, extra: Partial<WallRecord> = {}): WallRecord => ({
  id,
  gameSubject: "Moon",
  date: "2026-12-20T14:32:00.000Z",
  walls: [
    {
      id: "shelf",
      prompt: "What did you always want to make?",
      groups: ["Time", "Cost"],
      startedAt: "2026-12-20T14:32:00.000Z",
      closedAt: "2026-12-20T14:40:00.000Z",
      cards: [
        {
          id: "card-0001",
          text: "A quaternion zoo",
          group: 1,
          at: "2026-12-20T14:33:00.000Z",
        },
        {
          id: "card-0002",
          text: "Fraction pizza",
          name: "Alice",
          at: "2026-12-20T14:34:00.000Z",
        },
      ],
    },
  ],
  ...extra,
})

const onDisk = (id: string): unknown =>
  JSON.parse(readFileSync(join(root, "walls", `${id}.json`), "utf-8"))

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "razzia-walls-"))
  process.env.CONFIG_PATH = root
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe("saveWallRecord", () => {
  it("makes the folder on the first save and keeps the record under its id", () => {
    expect(existsSync(join(root, "walls"))).toBe(false)

    expect(saveWallRecord(record("rec-aaaa1111"))).toBe(true)

    expect(onDisk("rec-aaaa1111")).toEqual(record("rec-aaaa1111"))
  })

  it("replaces the file on each save", () => {
    saveWallRecord(record("rec-aaaa1111"))
    saveWallRecord(record("rec-aaaa1111", { walls: [] }))

    expect(onDisk("rec-aaaa1111")).toMatchObject({ walls: [] })
  })

  it("writes only the known fields, whatever it is handed", () => {
    const base = record("rec-aaaa1111")
    const sneaky = {
      ...base,
      clientId: "alice-client",
      walls: [
        {
          ...base.walls[0],
          seats: { "alice-client": "card-0002" },
          cards: [{ ...base.walls[0].cards[0], socketId: "alice-sock" }],
        },
      ],
    } as unknown as WallRecord

    saveWallRecord(sneaky)

    const bytes = readFileSync(
      join(root, "walls", "rec-aaaa1111.json"),
      "utf-8",
    )

    expect(bytes).not.toContain("alice-client")
    expect(bytes).not.toContain("alice-sock")
  })

  it("refuses an id that is not a plain file name, and writes nothing", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined)

    for (const id of ["../game", "a/b", "a\\b", "c:x", ""]) {
      expect(saveWallRecord(record(id))).toBe(false)
    }

    expect(existsSync(join(root, "walls"))).toBe(false)
    expect(existsSync(join(root, "game.json"))).toBe(false)
    expect(error).toHaveBeenCalled()
  })

  it("answers false on a failed write and logs no card and no name", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined)

    // A file where the folder should be makes every write fail.
    writeFileSync(join(root, "walls"), "not a folder")

    expect(saveWallRecord(record("rec-aaaa1111"))).toBe(false)

    const logged = JSON.stringify(error.mock.calls)

    expect(error).toHaveBeenCalledTimes(1)
    expect(logged).toContain("rec-aaaa1111")
    expect(logged).not.toContain("quaternion")
    expect(logged).not.toContain("pizza")
    expect(logged).not.toContain("Alice")
  })
})

describe("getWallRecordById", () => {
  it("reads a record back, named by its file", () => {
    saveWallRecord(record("rec-aaaa1111"))

    expect(getWallRecordById("rec-aaaa1111")).toEqual(record("rec-aaaa1111"))
  })

  it("throws for an unsafe id, a missing file and an invalid one", () => {
    mkdirSync(join(root, "walls"), { recursive: true })
    writeFileSync(join(root, "walls", "bad.json"), "{ not json")
    writeFileSync(
      join(root, "walls", "odd.json"),
      JSON.stringify({ id: "odd", walls: "no" }),
    )

    expect(() => getWallRecordById("../game")).toThrow()
    expect(() => getWallRecordById("missing")).toThrow()
    expect(() => getWallRecordById("bad")).toThrow()
    expect(() => getWallRecordById("odd")).toThrow()
  })

  it("does not answer an id whose case differs from the file's", () => {
    saveWallRecord(record("rec-aaaa1111"))

    expect(() => getWallRecordById("REC-AAAA1111")).toThrow()
  })
})

describe("listWallRecordMeta", () => {
  it("lists counts, never text, newest first, and marks live records", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined)
    saveWallRecord(record("older", { date: "2026-12-01T09:00:00.000Z" }))
    saveWallRecord(record("newer"))
    writeFileSync(join(root, "walls", "broken.json"), "{ nope")

    const list = listWallRecordMeta(new Set(["newer"]))

    expect(list).toEqual([
      {
        id: "newer",
        gameSubject: "Moon",
        date: "2026-12-20T14:32:00.000Z",
        walls: 1,
        cards: 2,
        live: true,
      },
      {
        id: "older",
        gameSubject: "Moon",
        date: "2026-12-01T09:00:00.000Z",
        walls: 1,
        cards: 2,
        live: false,
      },
    ])
    expect(JSON.stringify(list)).not.toContain("quaternion")
  })

  it("answers an empty list before any wall", () => {
    expect(listWallRecordMeta(new Set())).toEqual([])
  })
})

describe("deleteWallRecord", () => {
  it("removes a record's file", () => {
    saveWallRecord(record("rec-aaaa1111"))

    expect(deleteWallRecord("rec-aaaa1111")).toBe("accepted")
    expect(existsSync(join(root, "walls", "rec-aaaa1111.json"))).toBe(false)
  })

  it("answers notFound for a missing or unsafe id", () => {
    expect(deleteWallRecord("missing")).toBe("notFound")
    expect(deleteWallRecord("../game")).toBe("notFound")
  })
})
