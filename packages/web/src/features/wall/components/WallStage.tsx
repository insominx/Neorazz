import type { WallHostView } from "@razzia/common/types/wall"
import { WALL_LIMITS } from "@razzia/common/validators/wall"
import { lookModuleOf } from "@razzia/web/features/wall/looks"
import {
  fit,
  type LookText,
  lookCardOf,
  lookGroupsOf,
  type MountedLook,
  mountLook,
  STAGE_H,
  STAGE_W,
} from "@razzia/web/features/wall/looks/kit"
import {
  mountSpotlight,
  type Spotlight,
} from "@razzia/web/features/wall/looks/spotlight"
import "@razzia/web/features/wall/looks/stage.css"
import { useReducedMotion } from "motion/react"
import { useLayoutEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

export const WALL_PROMPT_ID = "wall-stage-prompt"

interface Props {
  view: WallHostView
  // The host's own controls show (Q): a remove on every card.
  presenter: boolean
  // A wall shown again: every card at rest.
  settled?: boolean
  onRemove: (_cardId: string) => void
  onPin: (_cardId: string | null) => void
}

// What the mounted look has been told, to hand it only what changed.
interface Drawn {
  look: MountedLook
  spot: Spotlight
  // Every card the stage has handed on, to the look or to the spotlight.
  cards: Set<string>
  pinned: string | null
  closed: boolean
  // New cards go through the spotlight first.
  spotlight: boolean
}

/**
 * One wall on a 1920 by 1080 slide, scaled to fit and centred: the room's
 * heading (the kicker and the slide's prompt), the look that draws the cards,
 * and the closed label. The look is an imperative module (`looks/`); this
 * mounts it and hands it each change of the wall. A new wall, a new look, a
 * new language or a change in reduced motion mounts it again, with every card
 * already up at rest.
 *
 * While the spotlight is on, a new card goes to the spotlight's layer first
 * and reaches the look when its turn in the middle ends. Turned off, or with
 * the wall closed, whatever waits there goes to the look at once.
 */
const WallStage = ({
  view,
  presenter,
  settled = false,
  onRemove,
  onPin,
}: Props) => {
  const { t, i18n } = useTranslation()
  const reduced = useReducedMotion() === true
  const viewport = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLElement>(null)
  const prompt = useRef<HTMLHeadingElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const drawn = useRef<Drawn | null>(null)
  const latest = useRef({ view, presenter, onRemove, onPin, t })
  const module = lookModuleOf(view.look)
  const closed = view.phase === "closed"
  const { language } = i18n

  // Before the effects below, so they read this render.
  useLayoutEffect(() => {
    latest.current = { view, presenter, onRemove, onPin, t }
  })

  // The slide at the largest size the screen holds, centred.
  useLayoutEffect(() => {
    const box = viewport.current
    const slide = stage.current

    if (!box || !slide) {
      return undefined
    }

    const place = () => {
      const width = box.clientWidth
      const height = box.clientHeight

      if (!width || !height) {
        return
      }

      const scale = Math.min(width / STAGE_W, height / STAGE_H)
      const left = (width - STAGE_W * scale) / 2
      const top = (height - STAGE_H * scale) / 2

      slide.style.transform = `translate(${left}px, ${top}px) scale(${scale})`
    }

    place()

    const observer = new ResizeObserver(place)

    observer.observe(box)

    return () => {
      observer.disconnect()
    }
  }, [])

  // The prompt at the largest size that fits two lines.
  useLayoutEffect(() => {
    if (!prompt.current || !measure.current) {
      return
    }

    measure.current.textContent = view.prompt
    prompt.current.style.fontSize = `${fit(measure.current, { min: 34, max: 56 })}px`
  }, [view.prompt, module.heading])

  useLayoutEffect(() => {
    const root = layer.current
    const slide = stage.current

    if (!root || !slide) {
      return undefined
    }

    const { view: wall, presenter: controls, t: translate } = latest.current
    const head = heading.current
    const clock = new Intl.DateTimeFormat(language, {
      hour: "numeric",
      minute: "2-digit",
    })
    const text: LookText = {
      remove: translate("wall:host.remove"),
      closed: (count) => translate("wall:host.closed", { count }),
      time: (iso) => clock.format(new Date(iso)),
      ungrouped: translate("wall:stage.ungrouped"),
      board: {
        idea: translate("wall:stage.board.idea"),
        from: translate("wall:stage.board.from"),
        group: translate("wall:stage.board.group"),
        time: translate("wall:stage.board.time"),
        count: (count) => translate("wall:stage.board.count", { count }),
        closed: translate("wall:stage.board.closed"),
      },
    }
    const look = mountLook({
      module,
      stage: slide,
      root,
      top: head ? head.offsetTop + head.offsetHeight : 0,
      reduced,
      prompt: wall.prompt,
      kicker: translate("wall:label"),
      limit: WALL_LIMITS.TEXT,
      groups: wall.groups,
      text,
      requestRemove: (cardId) => {
        latest.current.onRemove(cardId)
      },
      requestPin: (cardId) => {
        latest.current.onPin(cardId)
      },
    })
    const groups = lookGroupsOf(wall.groups)
    const spot = mountSpotlight({
      stage: slide,
      reduced,
      text: {
        label: (waiting) =>
          waiting > 0
            ? translate("wall:stage.spotlight.waiting", { count: waiting })
            : translate("wall:stage.spotlight.label"),
        remove: translate("wall:host.remove"),
      },
      group: (index) => groups.find((group) => group.index === index) ?? null,
      land: (card) => {
        look.add(card, false)
      },
      place: (id) => look.place(id),
      requestRemove: (cardId) => {
        latest.current.onRemove(cardId)
      },
    })
    const wallClosed = wall.phase === "closed"

    for (const card of wall.cards) {
      look.add(lookCardOf(card), true)
    }

    look.setPresenter(controls)

    if (wallClosed) {
      look.setClosed(true, wall.cards.length)
    }

    if (wall.pinned) {
      look.pin(wall.pinned)
    }

    drawn.current = {
      look,
      spot,
      cards: new Set(wall.cards.map((card) => card.id)),
      pinned: wall.pinned,
      closed: wallClosed,
      spotlight: false,
    }

    return () => {
      spot.destroy()
      look.destroy()
      drawn.current = null
    }
  }, [view.id, module, reduced, language])

  // Each change of the wall reaches the look: arrivals, removals, the close
  // and the pin. A changed card is a removal and an arrival.
  useLayoutEffect(() => {
    const { current } = drawn

    if (!current) {
      return
    }

    const { look, spot, cards } = current
    const up = new Set(view.cards.map((card) => card.id))
    const spotlight = view.spotlight && !closed && !settled

    if (current.spotlight && !spotlight) {
      spot.flush()
    }

    current.spotlight = spotlight

    for (const id of [...cards]) {
      if (!up.has(id)) {
        cards.delete(id)

        if (!spot.remove(id)) {
          look.remove(id)
        }
      }
    }

    for (const card of view.cards) {
      if (!cards.has(card.id)) {
        cards.add(card.id)

        if (spotlight) {
          spot.add(lookCardOf(card))
        } else {
          look.add(lookCardOf(card), settled)
        }
      }
    }

    if (closed !== current.closed) {
      current.closed = closed
      look.setClosed(closed, view.cards.length)
    }

    if (view.pinned !== current.pinned) {
      current.pinned = view.pinned
      look.pin(view.pinned)
    }
  }, [view, closed, settled])

  useLayoutEffect(() => {
    drawn.current?.look.setPresenter(presenter)
  }, [presenter])

  return (
    <div
      ref={viewport}
      data-wall-viewport
      className="relative min-h-0 flex-1 overflow-hidden"
    >
      <div
        ref={stage}
        data-wall-stage
        data-look={view.look}
        data-presenter={presenter ? "" : undefined}
        data-closed={closed ? "" : undefined}
        className="wall-stage"
      >
        {module.heading === "compact" ? (
          <header ref={heading} className="wall-stage-heading">
            <p className="wall-stage-kicker">{t("wall:label")}</p>
            <h2 ref={prompt} id={WALL_PROMPT_ID} className="wall-stage-prompt">
              {view.prompt}
            </h2>
          </header>
        ) : (
          // The look draws the prompt itself; this names the dialog.
          <h2 id={WALL_PROMPT_ID} className="sr-only">
            {view.prompt}
          </h2>
        )}
        <div
          ref={measure}
          aria-hidden="true"
          className="wall-stage-prompt wall-stage-measure"
        />
        <div ref={layer} data-wall-layer className="wall-stage-layer" />
        {closed && !module.ownClose && (
          <p data-wall-closed className="wall-stage-closed">
            {t("wall:host.closed", { count: view.cards.length })}
          </p>
        )}
      </div>
    </div>
  )
}

export default WallStage
