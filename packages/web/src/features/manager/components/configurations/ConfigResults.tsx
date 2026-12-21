import { EVENTS } from "@razzia/common/constants"
import type { GameResult } from "@razzia/common/types/game"
import AlertDialog from "@razzia/web/components/AlertDialog"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import ResultModal from "@razzia/web/features/manager/components/ResultModal"
import { useConfig } from "@razzia/web/features/manager/contexts/config-context"
import { emitMutation } from "@razzia/web/features/manager/emit-mutation"
import { isFramed } from "@razzia/web/features/manager/utils/framed"
import { Lightbulb, Trash2 } from "lucide-react"
import { useCallback, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const formatDate = (iso: string) => {
  const d = new Date(iso)

  return `${d.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })} · ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
}

const ConfigResults = () => {
  const { socket } = useSocket()
  const { results } = useConfig()
  const [selectedResult, setSelectedResult] = useState<GameResult | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const { t } = useTranslation()

  useEvent(
    EVENTS.RESULTS.DATA,
    useCallback((data) => setSelectedResult(data), []),
  )

  const handleOpen = (id: string) => () => {
    socket.emit(EVENTS.RESULTS.GET, id)
  }

  const handleDelete = (id: string) => () => {
    if (deletingId) {
      return
    }

    setDeletingId(id)
    emitMutation(socket, [EVENTS.RESULTS.DELETE, id], (response) => {
      setDeletingId(null)

      if (!response) {
        toast.error(t("errors:result.failedToDelete"))
      } else if ("error" in response) {
        toast.error(t(response.error))
      } else {
        toast.success(t("manager:result.deleted"))
      }
    })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-2 overflow-auto p-0.5">
        {results.map((r) => (
          <div
            key={r.id}
            className="border-border bg-surface rounded-rz-md flex w-full items-center justify-between border px-3 py-2.5"
          >
            <button
              className="min-w-0 flex-1 text-left pointer-coarse:min-h-11"
              disabled={deletingId === r.id}
              onClick={handleOpen(r.id)}
            >
              <p className="truncate font-medium">{r.subject}</p>
              <p className="text-text-faint text-xs">
                {formatDate(r.date)} -{" "}
                {t("manager:result.playerCount", { count: r.playerCount })}
              </p>
            </button>
            <AlertDialog
              trigger={
                <button
                  className="hover:bg-danger-tint rounded-rz-sm ml-2 shrink-0 p-2 disabled:opacity-50"
                  disabled={deletingId !== null}
                  aria-label={t("common:delete")}
                >
                  <Trash2 className="text-danger size-4" />
                </button>
              }
              title={t("manager:result.delete")}
              description={t("manager:result.deleteConfirm", {
                name: r.subject,
              })}
              confirmLabel={t("common:delete")}
              onConfirm={handleDelete(r.id)}
            />
          </div>
        ))}

        {results.length === 0 && (
          <p className="text-text-muted my-8 text-center">
            {t("manager:result.none")}
          </p>
        )}
      </div>

      {/* The idea walls rooms kept: students' words and names. A frame may
          be on the projector, and a tab opened from it too, so there is no
          way there from inside one. */}
      {!isFramed(window) && (
        <a
          href="/manager/walls"
          data-walls-link
          className="text-text-muted hover:text-text-primary mt-2 inline-flex min-h-11 shrink-0 items-center gap-1.5 self-start text-sm font-semibold"
        >
          <Lightbulb aria-hidden className="size-4" />
          {t("wall:records.title")}
        </a>
      )}

      {selectedResult && (
        <ResultModal
          result={selectedResult}
          onClose={() => setSelectedResult(null)}
        />
      )}
    </div>
  )
}

export default ConfigResults
