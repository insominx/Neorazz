import type { WallRecord, WallRecordMeta } from "@razzia/common/types/wall"
import { wallRecordValidator } from "@razzia/common/validators/wall"
import {
  getConfigPath,
  readJsonFile,
  writeFileAtomic,
} from "@razzia/socket/services/config"
import { isSafeId, logSafe } from "@razzia/socket/utils/safe"
import fs from "fs"

// Each lecture room's idea walls live in `config/walls/<id>.json`, written
// through on every change: the host sleeps when idle and a restart loses live
// rooms, so nothing may wait for the room to close. The files are never
// served.
//
// Like `ask-store`, this module calls nothing from `services/config` while it
// loads, so the many tests that replace that module are unaffected.
//
// Nothing here logs a card's text or a name: a failure names the record by its
// id, which is random and says nothing about who wrote what.

const WALLS_DIR = "walls"

// A file system may answer "ABC" with abc.json (Windows and macOS ignore case,
// Linux does not). An id is the file's own name everywhere.
const hasFile = (dir: string, file: string): boolean => {
  try {
    return fs.readdirSync(dir).includes(file)
  } catch {
    return false
  }
}

const recordPath = (id: string) => getConfigPath(`${WALLS_DIR}/${id}.json`)

/**
 * Keeps a room's record. `false` says it could not be kept; the room offers it
 * again on its next change, its close or the server's shutdown.
 */
export const saveWallRecord = (record: WallRecord): boolean => {
  try {
    if (!isSafeId(record.id)) {
      throw new Error("Invalid wall record id")
    }

    // Through the same rules as a read, so only the known fields are written.
    // Its error is not passed on: a parser's message could quote the record.
    const parsed = wallRecordValidator.safeParse(record)

    if (!parsed.success) {
      throw new Error("Invalid wall record")
    }

    fs.mkdirSync(getConfigPath(WALLS_DIR), { recursive: true })
    writeFileAtomic(recordPath(record.id), JSON.stringify(parsed.data, null, 2))

    return true
  } catch (error) {
    // A file system error names the path (a random id), never the content.
    console.error(
      `Failed to save wall record ${logSafe(record.id)}:`,
      error instanceof Error ? error.message : "unknown error",
    )

    return false
  }
}

const timeOf = (date: string): number => {
  const time = new Date(date).getTime()

  return Number.isNaN(time) ? 0 : time
}

/** A record as a list shows it: counts, never text. */
export const wallRecordMetaOf = (
  record: WallRecord,
  live: boolean,
): WallRecordMeta => ({
  id: record.id,
  gameSubject: record.gameSubject,
  date: record.date,
  walls: record.walls.length,
  cards: record.walls.reduce((sum, wall) => sum + wall.cards.length, 0),
  live,
})

/**
 * Every record on disk, newest first. `live` names the records whose rooms are
 * still open. It never throws: a bad file is skipped and logged by name.
 */
export const listWallRecordMeta = (
  live: ReadonlySet<string>,
): WallRecordMeta[] => {
  try {
    const dir = getConfigPath(WALLS_DIR)

    if (!fs.existsSync(dir)) {
      return []
    }

    return fs
      .readdirSync(dir)
      .filter((file) => file.endsWith(".json"))
      .flatMap((file) => {
        const id = file.slice(0, -".json".length)

        if (!isSafeId(id)) {
          return []
        }

        try {
          return [wallRecordMetaOf(getWallRecordById(id), live.has(id))]
        } catch {
          console.warn(`Unreadable wall record ${logSafe(file)}`)

          return []
        }
      })
      .sort((a, b) => timeOf(b.date) - timeOf(a.date))
  } catch {
    console.error("Failed to list the wall records")

    return []
  }
}

export type WallFileOutcome = "accepted" | "notFound" | "failed"

/** Removes a record's file. */
export const deleteWallRecord = (id: string): WallFileOutcome => {
  if (!isSafeId(id) || !hasFile(getConfigPath(WALLS_DIR), `${id}.json`)) {
    return "notFound"
  }

  try {
    fs.unlinkSync(recordPath(id))

    return "accepted"
  } catch (error) {
    console.error(
      `Failed to delete wall record ${logSafe(id)}:`,
      error instanceof Error ? error.message : "unknown error",
    )

    return "failed"
  }
}

/** One record by id. Throws when the id is unsafe, or the file is missing or invalid. */
export const getWallRecordById = (id: string): WallRecord => {
  if (!isSafeId(id) || !hasFile(getConfigPath(WALLS_DIR), `${id}.json`)) {
    throw new Error(`Wall record ${logSafe(id)} not found`)
  }

  const result = wallRecordValidator.safeParse(readJsonFile(recordPath(id)))

  if (!result.success) {
    throw new Error(`Invalid wall record ${logSafe(id)}`)
  }

  // The id is the file's name: that is what get and delete resolve.
  return { ...result.data, id }
}
