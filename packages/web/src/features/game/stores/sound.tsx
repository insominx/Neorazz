import { Howler } from "howler"
import { create } from "zustand"

const VOLUME_KEY = "sound_volume"

export const DEFAULT_VOLUME = 1

type SoundSurface = "player" | "manager"

const MUTED_KEYS: Record<SoundSurface, string> = {
  player: "sound_muted_player",
  manager: "sound_muted_manager",
}

const DEFAULT_MUTED: Record<SoundSurface, boolean> = {
  player: true,
  manager: false,
}

const clamp = (volume: number): number => Math.min(1, Math.max(0, volume))

const getStoredVolume = (): number => {
  try {
    const stored = localStorage.getItem(VOLUME_KEY)

    if (stored === null) {
      return DEFAULT_VOLUME
    }

    const parsed = Number(stored)

    return Number.isFinite(parsed) ? clamp(parsed) : DEFAULT_VOLUME
  } catch {
    return DEFAULT_VOLUME
  }
}

const getStoredMuted = (surface: SoundSurface): boolean => {
  try {
    const stored = localStorage.getItem(MUTED_KEYS[surface])

    return stored === null ? DEFAULT_MUTED[surface] : stored === "true"
  } catch {
    return DEFAULT_MUTED[surface]
  }
}

const persist = (
  volume: number,
  muted: boolean,
  surface: SoundSurface | null,
) => {
  try {
    localStorage.setItem(VOLUME_KEY, String(volume))

    if (surface) {
      localStorage.setItem(MUTED_KEYS[surface], String(muted))
    }
  } catch {
    // Private browsing can refuse writes; the level still applies this session.
  }
}

/**
 * Pushes the preference onto Howler's master gain, which multiplies the
 * per-cue volumes in `SFX` rather than replacing them.
 *
 * `mute` is written before `volume`, and `volume` on every mutation rather
 * than only when it changes. Howler's `volume()` returns before touching any
 * node while muted, and its `mute(false)` only flips each HTML5 node's native
 * `.muted` flag without re-reading `_volume` — so on the HTML5-Audio fallback
 * path, muting, moving the slider, then unmuting would play back at the
 * pre-mute level. The trailing `volume()` closes that; under Web Audio it is a
 * harmless repeat `setValueAtTime`.
 */
const applyToHowler = (volume: number, muted: boolean) => {
  Howler.mute(muted)
  Howler.volume(volume)
}

interface SoundStore {
  volume: number
  muted: boolean
  surface: SoundSurface | null
  // Silences everything while a lecture deck hides this page, without
  // touching the saved preference.
  suppressed: boolean
  // A poll covers the host's stage: the score holds the quiz's music and cues
  // under it and plays only the poll's own. Not a mute, so Howler is untouched.
  pollStage: boolean
  // An idea wall covers the host's stage: the quiz's music and cues hold under
  // it as under a poll. Its own flag, so the poll's shell and the wall's never
  // undo each other's.
  wallStage: boolean

  bindSurface: (_surface: SoundSurface) => void
  setVolume: (_volume: number) => void
  toggleMute: () => void
  setMuted: (_muted: boolean) => void
  setSuppressed: (_suppressed: boolean) => void
  setPollStage: (_pollStage: boolean) => void
  setWallStage: (_wallStage: boolean) => void
  unlock: () => void
}

const initialVolume = getStoredVolume()

// Applied at module scope, not from an effect. `main.tsx` imports this module
// for the side effect so the stored level reaches Howler before the first Howl
// is constructed, on every route — including `/dev/gallery`, which renders the
// sound-playing states without `GameWrapper` and so never mounts VolumeControl.
//
// Known limitation, accepted: two tabs of the same origin diverge until reload.
// `setItem` fires no `storage` event in the writing tab and nothing listens in
// the others. The preference is per-device by design.
Howler.volume(initialVolume)

export const useSoundStore = create<SoundStore>((set, get) => ({
  volume: initialVolume,
  muted: false,
  surface: null,
  suppressed: false,
  pollStage: false,
  wallStage: false,

  bindSurface: (surface) => {
    const state = get()

    if (state.surface === surface) {
      return
    }

    const muted = getStoredMuted(surface)

    applyToHowler(state.volume, muted || state.suppressed)
    set({ surface, muted })
  },

  // Any slider movement also unmutes: adjusting a muted slider would otherwise
  // move the thumb and stay silent, which reads as a broken control.
  setVolume: (volume) => {
    const clamped = clamp(volume)
    const { surface, suppressed } = get()

    persist(clamped, false, surface)
    applyToHowler(clamped, suppressed)
    set({ volume: clamped, muted: false })
  },

  // Unmuting a slider sitting at zero restores the default, so the toggle is
  // never a no-op that looks broken.
  toggleMute: () => {
    const { volume, muted, surface, suppressed } = get()
    const nextMuted = !muted
    const nextVolume = !nextMuted && volume === 0 ? DEFAULT_VOLUME : volume

    persist(nextVolume, nextMuted, surface)
    applyToHowler(nextVolume, nextMuted || suppressed)
    set({ volume: nextVolume, muted: nextMuted })
  },

  // A lecture deck's sound button sends the state it wants, not a toggle, so a
  // repeated message cannot flip it back.
  setMuted: (muted) => {
    if (get().muted !== muted) {
      get().toggleMute()
    }
  },

  setSuppressed: (suppressed) => {
    const { volume, muted } = get()

    applyToHowler(volume, muted || suppressed)
    set({ suppressed })
  },

  setPollStage: (pollStage) => {
    if (get().pollStage !== pollStage) {
      set({ pollStage })
    }
  },

  setWallStage: (wallStage) => {
    if (get().wallStage !== wallStage) {
      set({ wallStage })
    }
  },

  // `@types/howler` declares `ctx` as always present, but howler only assigns
  // it when Web Audio is available -- it stays null wherever howler fell back
  // to HTML5 Audio, so the guard is real and the lint rule is working from a
  // wrong type.
  unlock: () => {
    // A closed context rejects resume(); there is nothing to resume then.
    // oxlint-disable-next-line typescript/no-unnecessary-condition
    if (!Howler.ctx || Howler.ctx.state === "closed") {
      return
    }

    Howler.ctx.resume().catch(() => undefined)
  },
}))
