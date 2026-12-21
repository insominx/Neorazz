import { EVENTS } from "@razzia/common/constants"
import type { WallLook, WallOutcome } from "@razzia/common/types/wall"
import Button from "@razzia/web/components/Button"
import { IS_DECK_EMBED } from "@razzia/web/features/deck/embed"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import PollFrame from "@razzia/web/features/poll/components/PollFrame"
import { emitWithAck } from "@razzia/web/features/poll/utils/emit-with-ack"
import WallStage, {
  WALL_PROMPT_ID,
} from "@razzia/web/features/wall/components/WallStage"
import { lookChoices } from "@razzia/web/features/wall/looks"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import clsx from "clsx"
import { useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

type Answer = WallOutcome | "noAck"

/**
 * The idea wall on the host page; in a deck's frame, the projector (ADR
 * 0010). It covers the quiz as a poll does, on the same frame: the page's own
 * backdrop, or the deck's slide when the deck asks for it.
 *
 * Neorazz's own controls (the deck's Q key) add a look picker, the spotlight's
 * switch, Close or Done, a remove on every card, and a click that enlarges a
 * card. Without them the wall only draws: the deck runs it from the clicker. A
 * wall shown again is drawn at rest, with no control.
 */
const HostWall = () => {
  const host = useWallStore((state) => state.host)
  const review = useWallStore((state) => state.review)
  const gameId = useManagerStore((state) => state.gameId)
  const hostControls = useManagerStore((state) => state.hostControls)
  const backgroundUrl = useManagerStore((state) => state.visuals.backgroundUrl)
  const { socket } = useSocket()
  const { t } = useTranslation()
  // Close and Done are answered once; a second click would only repeat them.
  const [pending, setPending] = useState(false)
  const view = review ?? host

  if (!view) {
    return null
  }

  const reviewing = review !== null
  const controls = hostControls && !reviewing
  const closed = view.phase === "closed"
  const choices = lookChoices(view.groups.length)

  // The room's new view is what changes the screen; a refusal or a silence
  // leaves it as it is, says why, and asks the server what it holds.
  const settle = (answer: Answer) => {
    if (answer === "accepted") {
      return
    }

    toast.error(t(`wall:host.outcome.${answer}`), { id: "wall-command" })

    if (gameId) {
      socket.emit(EVENTS.WALL.SYNC, { gameId })
    }
  }

  const closeOrDone = async () => {
    if (pending || !gameId) {
      return
    }

    setPending(true)

    const answer = await emitWithAck<WallOutcome>((ack) => {
      socket.emit(
        closed ? EVENTS.MANAGER.DISMISS_WALL : EVENTS.MANAGER.CLOSE_WALL,
        { gameId, wallId: view.id },
        ack,
      )
    })

    setPending(false)
    settle(answer)
  }

  const showLook = async (look: WallLook) => {
    if (!gameId || look === view.look) {
      return
    }

    settle(
      await emitWithAck<WallOutcome>((ack) => {
        socket.emit(EVENTS.MANAGER.WALL_VIEW, { gameId, look }, ack)
      }),
    )
  }

  const toggleSpotlight = async () => {
    if (!gameId) {
      return
    }

    settle(
      await emitWithAck<WallOutcome>((ack) => {
        socket.emit(
          EVENTS.MANAGER.WALL_VIEW,
          { gameId, spotlight: !view.spotlight },
          ack,
        )
      }),
    )
  }

  const remove = async (cardId: string) => {
    if (!gameId || !controls) {
      return
    }

    settle(
      await emitWithAck<WallOutcome>((ack) => {
        socket.emit(EVENTS.MANAGER.WALL_REMOVE, { gameId, cardId }, ack)
      }),
    )
  }

  // A click on a card enlarges it, with the controls up; a click on the
  // enlarged card, or on the one already enlarged, puts it back.
  const pin = async (cardId: string | null) => {
    const next = cardId !== null && cardId !== view.pinned ? cardId : null

    if (!gameId || reviewing || next === view.pinned) {
      return
    }

    if (next !== null && !controls) {
      return
    }

    settle(
      await emitWithAck<WallOutcome>((ack) => {
        socket.emit(EVENTS.MANAGER.WALL_PIN, { gameId, cardId: next }, ack)
      }),
    )
  }

  return (
    <PollFrame
      backgroundUrl={backgroundUrl}
      labelledBy={WALL_PROMPT_ID}
      deckKeys={IS_DECK_EMBED}
      settled={reviewing}
    >
      {controls && (
        <div
          data-wall-controls
          className="absolute top-4 left-4 z-10 flex flex-wrap items-center gap-2"
        >
          {choices.length > 1 && (
            <div
              role="group"
              aria-label={t("wall:host.looks")}
              className="bg-surface border-border rounded-rz-md flex gap-1 border p-1"
            >
              {choices.map((look) => (
                <button
                  key={look}
                  type="button"
                  data-wall-look={look}
                  aria-pressed={look === view.look}
                  onClick={() => {
                    void showLook(look)
                  }}
                  className={clsx(
                    "rounded-rz-sm px-3 py-1.5 text-sm font-semibold pointer-coarse:min-h-[44px]",
                    look === view.look
                      ? "bg-brand text-on-accent"
                      : "text-text-primary hover:bg-panel",
                  )}
                >
                  {t(`wall:looks.${look}`)}
                </button>
              ))}
            </div>
          )}
          {!closed && (
            <button
              type="button"
              data-wall-spotlight
              aria-pressed={view.spotlight}
              onClick={() => {
                void toggleSpotlight()
              }}
              className={clsx(
                "rounded-rz-md border px-4 py-2 text-sm font-semibold pointer-coarse:min-h-[44px]",
                view.spotlight
                  ? "bg-brand text-on-accent border-transparent"
                  : "bg-surface border-border text-text-primary hover:bg-panel",
              )}
            >
              {t("wall:host.spotlight")}
            </button>
          )}
          <Button
            data-wall-close
            className="bg-surface border-border text-text-primary hover:bg-panel border px-4 pointer-coarse:min-h-[44px]"
            disabled={pending}
            onClick={() => {
              void closeOrDone()
            }}
          >
            {closed ? t("wall:host.done") : t("wall:host.close")}
          </Button>
        </div>
      )}

      <WallStage
        view={view}
        presenter={controls}
        settled={reviewing}
        onRemove={(cardId) => {
          void remove(cardId)
        }}
        onPin={(cardId) => {
          void pin(cardId)
        }}
      />
    </PollFrame>
  )
}

export default HostWall
