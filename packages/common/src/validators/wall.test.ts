import { WALL_LOOKS } from "@razzia/common/types/wall"
import {
  WALL_LIMITS,
  cleanWallDefinition,
  cleanWallGroups,
  cleanWallPrompt,
  cleanWallText,
  isWallId,
  isWallLook,
  isWallNonce,
  resolveWallLook,
  wallGroupOf,
  wallLookFits,
  wallMinuteOf,
  wallRecordValidator,
} from "@razzia/common/validators/wall"
import { describe, expect, it } from "vitest"

// Invisible marks, built from their code points so none sits raw in this file.
const RLO = String.fromCodePoint(0x202e)
const LRI = String.fromCodePoint(0x2066)
const PDI = String.fromCodePoint(0x2069)
const LRM = String.fromCodePoint(0x200e)
const ZWSP = String.fromCodePoint(0x200b)
const ZWJ = String.fromCodePoint(0x200d)
const NEL = String.fromCodePoint(0x85)

describe("cleanWallText", () => {
  it("keeps an idea as it was typed, trimmed at the ends", () => {
    expect(cleanWallText("  A seating chart that never repeats  ")).toBe(
      "A seating chart that never repeats",
    )
  })

  it("puts it on one line: line breaks, tabs and runs of spaces become one space", () => {
    expect(cleanWallText("Gold Rush\r\nstory\twith   choices\n")).toBe(
      "Gold Rush story with choices",
    )
  })

  it("strips control characters, invisible spaces and the marks that reorder text", () => {
    expect(
      cleanWallText(
        `a\u0000b\u0007c\u001Bd\u007Fe${NEL}f${RLO}g${LRI}h${PDI}i${LRM}j${ZWSP}k`,
      ),
    ).toBe("abcdefghijk")
  })

  it("keeps letters from any script, emoji and the joiner emoji need", () => {
    const family = `👩${ZWJ}👧`

    expect(cleanWallText(`¿Qué tal? 何ですか ${family}`)).toBe(
      `¿Qué tal? 何ですか ${family}`,
    )
  })

  it("takes 60 characters and refuses 61", () => {
    expect(cleanWallText("x".repeat(WALL_LIMITS.TEXT))).toHaveLength(60)
    expect(cleanWallText("x".repeat(WALL_LIMITS.TEXT + 1))).toBeNull()
  })

  it("counts after cleaning, so spaces at the ends cost nothing", () => {
    expect(cleanWallText(`   ${"x".repeat(60)}   `)).toHaveLength(60)
  })

  it("refuses what is empty once cleaned, and what is not text", () => {
    expect(cleanWallText("")).toBeNull()
    expect(cleanWallText(" \n\t ")).toBeNull()
    expect(cleanWallText(`${RLO}${ZWSP}`)).toBeNull()
    expect(cleanWallText(42)).toBeNull()
    expect(cleanWallText(null)).toBeNull()
    expect(cleanWallText(["idea"])).toBeNull()
  })

  it("refuses what would go up as an empty card", () => {
    // A joiner, the Hangul fillers, the blank Braille pattern, a lone accent.
    for (const code of [0x200d, 0x3164, 0x115f, 0xffa0, 0x2800, 0x301]) {
      expect(cleanWallText(String.fromCodePoint(code))).toBeNull()
    }

    expect(cleanWallText(`${ZWJ} ${String.fromCodePoint(0x3164)}`)).toBeNull()
  })

  it("takes a card that is one symbol or one emoji", () => {
    for (const text of ["?", "7", "+", "👍🏽", "❤️", "1️⃣"]) {
      expect(cleanWallText(text)).toBe(text)
    }
  })

  it("keeps the marks a script needs, and drops a tower of them", () => {
    const accent = String.fromCodePoint(0x301)
    const hebrew = "שָּׁ"
    const vietnamese = "Tiếng Việt".normalize("NFD")

    expect(cleanWallText(hebrew)).toBe(hebrew)
    expect(cleanWallText(vietnamese)).toBe(vietnamese)

    // "Hope" and "reduce" in Burmese, a Tibetan and a Khmer word, and an emoji
    // spelled with tags.
    for (const word of ["မျှော်လင့်", "လျှော့", "བསྒྲུབས", "ស្ត្រី", "🏴󠁧󠁢󠁥󠁮󠁧󠁿"]) {
      expect(cleanWallText(word)).toBe(word)
    }

    expect(cleanWallText(`a${accent.repeat(55)}b`)).toBe(
      `a${accent.repeat(4)}b`,
    )
    // What draws nothing between them does not start a new tower: a joiner, a
    // soft hyphen, a tag.
    for (const code of [0x200d, 0xad, 0xe0061]) {
      const split = `${accent.repeat(3)}${String.fromCodePoint(code)}`
      const cleaned = cleanWallText(`a${split.repeat(8)}`) ?? ""

      expect(cleaned.split(accent)).toHaveLength(5)
    }
  })

  it("refuses a huge string before cleaning it", () => {
    expect(cleanWallText(" ".repeat(WALL_LIMITS.RAW_TEXT + 1))).toBeNull()
  })
})

describe("cleanWallPrompt", () => {
  it("takes 280 characters on one line and refuses 281", () => {
    expect(cleanWallPrompt("What would you\nmake?")).toBe(
      "What would you make?",
    )
    expect(cleanWallPrompt("x".repeat(WALL_LIMITS.PROMPT))).toHaveLength(280)
    expect(cleanWallPrompt("x".repeat(WALL_LIMITS.PROMPT + 1))).toBeNull()
    expect(cleanWallPrompt("   ")).toBeNull()
  })
})

describe("cleanWallGroups", () => {
  it("reads none from an absent or empty list", () => {
    expect(cleanWallGroups(undefined)).toEqual([])
    expect(cleanWallGroups(null)).toEqual([])
    expect(cleanWallGroups([])).toEqual([])
  })

  it("takes two to four labels, cleaned", () => {
    expect(cleanWallGroups([" Time ", "Skill"])).toEqual(["Time", "Skill"])
    expect(cleanWallGroups(["A", "B", "C", "D"])).toEqual(["A", "B", "C", "D"])
  })

  it("refuses one group, or five", () => {
    expect(cleanWallGroups(["Only"])).toBeNull()
    expect(cleanWallGroups(["A", "B", "C", "D", "E"])).toBeNull()
  })

  it("refuses labels that repeat ignoring case", () => {
    expect(cleanWallGroups(["Time", "time "])).toBeNull()
  })

  it("refuses an empty, overlong or non-text label", () => {
    expect(cleanWallGroups(["Time", " "])).toBeNull()
    expect(cleanWallGroups(["Time", "x".repeat(25)])).toBeNull()
    expect(cleanWallGroups(["Time", 3])).toBeNull()
    expect(cleanWallGroups("Time, Skill")).toBeNull()
  })

  it("takes a label of 24 characters", () => {
    expect(cleanWallGroups(["x".repeat(24), "y"])).toEqual([
      "x".repeat(24),
      "y",
    ])
  })
})

describe("the wall's id, nonce and look", () => {
  it("takes a slug for an id, as a deck poll's", () => {
    expect(isWallId("shelf")).toBe(true)
    expect(isWallId("week-3-ideas")).toBe(true)
    expect(isWallId("Shelf")).toBe(false)
    expect(isWallId("-shelf")).toBe(false)
    expect(isWallId("../shelf")).toBe(false)
    expect(isWallId("x".repeat(65))).toBe(false)
    expect(isWallId(7)).toBe(false)
  })

  it("takes a nonce of 8 to 64 safe characters", () => {
    expect(isWallNonce("abcDEF12_-")).toBe(true)
    expect(isWallNonce("short")).toBe(false)
    expect(isWallNonce("has space1")).toBe(false)
    expect(isWallNonce(12345678)).toBe(false)
  })

  it("knows its four looks, feed first", () => {
    expect(WALL_LOOKS).toEqual(["feed", "constellation", "columns", "board"])
    expect(isWallLook("board")).toBe(true)
    expect(isWallLook("word-cloud")).toBe(false)
  })

  it("draws columns only for a wall with groups", () => {
    expect(wallLookFits("columns", 0)).toBe(false)
    expect(wallLookFits("columns", 2)).toBe(true)
    expect(wallLookFits("constellation", 0)).toBe(true)
  })

  it("opens an unknown look, or columns without groups, in the first look", () => {
    expect(resolveWallLook("board", 0)).toBe("board")
    expect(resolveWallLook("columns", 3)).toBe("columns")
    expect(resolveWallLook("columns", 0)).toBe("feed")
    expect(resolveWallLook("sticky-notes", 2)).toBe("feed")
    expect(resolveWallLook(undefined, 2)).toBe("feed")
    expect(resolveWallLook(3, 2)).toBe("feed")
  })
})

describe("wallGroupOf", () => {
  it("reads no group from null or absent", () => {
    expect(wallGroupOf(null, 3)).toBeUndefined()
    expect(wallGroupOf(undefined, 3)).toBeUndefined()
  })

  it("takes an index the wall has, and refuses any other", () => {
    expect(wallGroupOf(0, 3)).toBe(0)
    expect(wallGroupOf(2, 3)).toBe(2)
    expect(wallGroupOf(3, 3)).toBeNull()
    expect(wallGroupOf(-1, 3)).toBeNull()
    expect(wallGroupOf(1.5, 3)).toBeNull()
    expect(wallGroupOf("1", 3)).toBeNull()
    expect(wallGroupOf(0, 0)).toBeNull()
  })
})

describe("cleanWallDefinition", () => {
  it("keeps a slide's wall, with its look resolved", () => {
    expect(
      cleanWallDefinition({
        id: "shelf",
        prompt: "  What did you always want to make? ",
        look: "board",
        groups: ["Time", "Skill", "Cost"],
      }),
    ).toEqual({
      id: "shelf",
      prompt: "What did you always want to make?",
      look: "board",
      groups: ["Time", "Skill", "Cost"],
    })
  })

  it("needs only an id and a prompt", () => {
    expect(cleanWallDefinition({ id: "shelf", prompt: "Ideas?" })).toEqual({
      id: "shelf",
      prompt: "Ideas?",
      look: "feed",
      groups: [],
    })
  })

  it("opens columns without groups in the first look instead of refusing", () => {
    expect(
      cleanWallDefinition({ id: "shelf", prompt: "Ideas?", look: "columns" })
        ?.look,
    ).toBe("feed")
  })

  it("refuses a bad id, prompt or groups", () => {
    expect(cleanWallDefinition({ id: "Shelf", prompt: "Ideas?" })).toBeNull()
    expect(cleanWallDefinition({ id: "shelf", prompt: "" })).toBeNull()
    expect(
      cleanWallDefinition({ id: "shelf", prompt: "Ideas?", groups: ["One"] }),
    ).toBeNull()
    expect(cleanWallDefinition(null)).toBeNull()
    expect(cleanWallDefinition(["shelf"])).toBeNull()
    expect(cleanWallDefinition("shelf")).toBeNull()
  })
})

describe("wallMinuteOf", () => {
  it("rounds a time down to its minute", () => {
    const time = Date.UTC(2026, 11, 20, 14, 32, 59, 999)

    expect(wallMinuteOf(time)).toBe("2026-12-20T14:32:00.000Z")
  })
})

describe("wallRecordValidator", () => {
  const record = {
    id: "r1",
    gameSubject: "Moon",
    date: "2026-12-20T14:32:00.000Z",
    walls: [
      {
        id: "shelf",
        prompt: "Ideas?",
        groups: ["Time", "Cost"],
        startedAt: "2026-12-20T14:32:00.000Z",
        closedAt: "2026-12-20T14:40:00.000Z",
        cards: [
          { id: "c1", text: "A game", group: 1, at: "2026-12-20T14:33:00Z" },
          { id: "c2", text: "A map", name: "Dana", at: "2026-12-20T14:34:00Z" },
        ],
      },
    ],
  }

  it("reads a record", () => {
    expect(wallRecordValidator.parse(record)).toEqual(record)
  })

  it("drops fields it does not know", () => {
    const parsed = wallRecordValidator.parse({
      ...record,
      secret: "x",
      walls: [
        {
          ...record.walls[0],
          cards: [{ ...record.walls[0].cards[0], clientId: "abc" }],
        },
      ],
    })

    expect(parsed).not.toHaveProperty("secret")
    expect(parsed.walls[0].cards[0]).not.toHaveProperty("clientId")
  })

  it("refuses a record without walls", () => {
    expect(wallRecordValidator.safeParse({ ...record, walls: 3 }).success).toBe(
      false,
    )
  })
})
