import { isFramed } from "@razzia/web/features/manager/utils/framed"
import WallRecords from "@razzia/web/features/wall/components/WallRecords"
import { createFileRoute } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"

// Read once: a page does not move between frames.
const FRAMED = isFramed(window)

const FramedNotice = () => {
  const { t } = useTranslation()

  return (
    <main className="bg-canvas text-text-muted grid min-h-dvh place-items-center p-6 text-center">
      <p data-walls-framed>{t("wall:records.framed")}</p>
    </main>
  )
}

export const WallsView = ({ framed }: { framed: boolean }) =>
  framed ? <FramedNotice /> : <WallRecords />

/**
 * The idea walls each room kept, to read and copy after class (ADR 0010).
 * Inside a frame it shows a notice and nothing else: a deck's frame may be on
 * the projector, and these are students' words and names.
 */
const WallsPage = () => <WallsView framed={FRAMED} />

export const Route = createFileRoute("/manager/walls")({
  component: WallsPage,
})
