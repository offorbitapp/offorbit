import { useEffect, useRef } from 'react'
import { bandView, heroView, mountHorizon, type HorizonStage } from '../gl/horizon.ts'

type Props = {
  kind: 'hero' | 'band'
  /** Beam heights, 0 to 1, from the lowest price to the highest, and where the price stands among them. */
  beams?: { heights: number[]; at: number } | null
  onHover?: (beam: number | null) => void
}

export function Horizon({ kind, beams, onHover }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const stage = useRef<HorizonStage>(null)
  const latest = useRef({ beams, onHover })
  latest.current = { beams, onHover }
  useEffect(() => {
    // A fresh canvas per mount: a canvas whose context was released can never draw again.
    const canvas = document.createElement('canvas')
    box.current!.append(canvas)
    const s = mountHorizon(canvas, kind === 'hero' ? heroView : bandView, kind === 'band', 72, (b) => latest.current.onHover?.(b))
    stage.current = s
    const now = latest.current.beams
    if (now) s.setBins(now.heights, now.at)
    return () => {
      stage.current = null
      s.stop()
      canvas.remove()
    }
  }, [kind])
  useEffect(() => { if (beams) stage.current?.setBins(beams.heights, beams.at) }, [beams])
  return <div ref={box} className={`horizon horizon-${kind}`} aria-hidden="true" />
}
