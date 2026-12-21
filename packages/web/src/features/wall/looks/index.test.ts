import { WALL_LOOKS, type WallLook } from "@razzia/common/types/wall"
import { lookChoices, lookModuleOf } from "@razzia/web/features/wall/looks"
import { feedLook } from "@razzia/web/features/wall/looks/feed"
import { describe, expect, it } from "vitest"

describe("the looks", () => {
  it("draws every look the server names with a module of its own", () => {
    for (const look of WALL_LOOKS) {
      expect(lookModuleOf(look).look).toBe(look)
    }
  })

  it("draws a look this build does not know in the default one", () => {
    expect(lookModuleOf("mosaic" as WallLook)).toBe(feedLook)
  })

  it("offers columns only to a wall with groups", () => {
    expect(lookChoices(0)).toEqual(["feed", "constellation", "board"])
    expect(lookChoices(3)).toEqual([...WALL_LOOKS])
  })

  it("lets only the board draw its own heading and close", () => {
    expect(
      WALL_LOOKS.filter((look) => lookModuleOf(look).heading === "none"),
    ).toEqual(["board"])
    expect(WALL_LOOKS.filter((look) => lookModuleOf(look).ownClose)).toEqual([
      "board",
    ])
  })
})
