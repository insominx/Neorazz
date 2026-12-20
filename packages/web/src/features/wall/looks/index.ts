import { WALL_LOOKS, type WallLook } from "@razzia/common/types/wall"
import { wallLookFits } from "@razzia/common/validators/wall"
import { feedLook } from "@razzia/web/features/wall/looks/feed"
import type { LookModule } from "@razzia/web/features/wall/looks/kit"

// The looks this build draws, by the server's name for them.
const LOOK_MODULES: Partial<Record<WallLook, LookModule>> = {
  feed: feedLook,
}

/** The module that draws a look; the default one for a look not built yet. */
export const lookModuleOf = (look: WallLook): LookModule =>
  LOOK_MODULES[look] ?? feedLook

/** The looks the host can switch this wall to: built, and fit for its groups. */
export const lookChoices = (groupCount: number): WallLook[] =>
  WALL_LOOKS.filter(
    (look) =>
      LOOK_MODULES[look] !== undefined && wallLookFits(look, groupCount),
  )
