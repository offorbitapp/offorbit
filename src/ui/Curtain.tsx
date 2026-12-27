import { useEffect, useRef, useState } from 'react'
import { calmMotion } from '../gl/bins.ts'
import { Mark } from './bits.tsx'

// One curtain of liquidity columns, used twice: it falls away when the site opens, and it rises and
// falls between pages. It grows out of the point you clicked.

type Job = { go: () => void }
const RISE = 0.34
const FALL = 0.46
const state = { cover: 0, aim: 0, at: 0.5, job: null as Job | null, hold: false }
let wake: () => void = () => {}

let late = 0
/** Change the page. The curtain calls this when it covers the screen. */
function arrive() {
  clearTimeout(late)
  const job = state.job
  state.job = null
  job?.go()
}

let clicked = 0.5
addEventListener('pointerdown', (e) => { clicked = e.clientX / innerWidth }, { passive: true, capture: true })

const section = (path: string) => path.split(/[?#]/)[0].split('/')[1] ?? ''

/** Cover the page, run `go`, uncover. Moves within one section, and calm-motion visitors, skip it. */
export function travel(to: string, go: () => void) {
  if (calmMotion() || section(to) === section(location.pathname) || document.hidden) return go()
  // A second click on the way up changes the destination instead of queueing another trip.
  state.job = { go }
  state.at = clicked
  state.aim = 1
  wake()
  // Browsers stop drawing covered windows and slow machines drop frames. The page still has to change.
  clearTimeout(late)
  late = window.setTimeout(() => { if (state.job) { state.aim = 0; arrive() } }, RISE * 1000 + 260)
}

const FIRST = 'offorbit.opened'
function opensNow(): boolean {
  if (calmMotion()) return false
  try {
    if (sessionStorage.getItem(FIRST)) return false
    sessionStorage.setItem(FIRST, '1')
  } catch { /* private mode: play it */ }
  return true
}
const opening = opensNow()
if (opening) {
  Object.assign(state, { cover: 1, aim: 1, hold: true })
  document.documentElement.classList.add('opening')
}

const mix = (a: number[], b: number[], t: number) => a.map((x, i) => x + (b[i] - x) * t)
const ramp = (stops: [number, number[]][], t: number) => {
  for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) return mix(stops[i - 1][1], stops[i][1], (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]))
  return stops[stops.length - 1][1]
}
const BODY = [27, 11, 15]
const WARM: [number, number[]][] = [[0, [255, 240, 238]], [0.08, [246, 144, 122]], [0.3, [216, 69, 47]], [0.62, [110, 18, 22]], [1, BODY]]
const COOL: [number, number[]][] = [[0, [252, 240, 255]], [0.08, [215, 156, 240]], [0.3, [165, 75, 214]], [0.62, [74, 26, 110]], [1, BODY]]

/** One column drawn once: lit cells at the top, dark ones down the body. */
function strip(width: number, height: number, sub: number, cell: number, stops: [number, number[]][]) {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const g = c.getContext('2d')!
  g.fillStyle = '#100607'
  g.fillRect(0, 0, width, height)
  const w = (width - 3) / sub
  const lit = Math.min(26, Math.ceil((height / cell) * 0.4))
  for (let r = 0; r * cell < height; r++) {
    for (let s = 0; s < sub; s++) {
      const wobble = Math.min(1, r / lit + (r > 2 ? Math.random() * 0.12 : 0))
      const [R, G, B] = ramp(stops, wobble)
      g.fillStyle = `rgb(${R | 0} ${G | 0} ${B | 0})`
      g.fillRect(Math.round(1.5 + s * w), r * cell, Math.max(1, Math.round(w - 2)), cell - 2)
    }
  }
  return c
}

export function Curtain() {
  const ref = useRef<HTMLCanvasElement>(null)
  const [intro, setIntro] = useState(opening)

  useEffect(() => {
    const canvas = ref.current!
    const g = canvas.getContext('2d')
    if (!g) { state.hold = false; document.documentElement.classList.remove('opening'); return }
    let raf = 0
    let last = 0
    let warm: HTMLCanvasElement, cool: HTMLCanvasElement
    let count = 0, wide = 0
    const size = () => {
      // Drawn at one canvas pixel per CSS pixel: the cells are chunky and it keeps every frame cheap.
      canvas.width = innerWidth
      canvas.height = innerHeight
      const sub = innerWidth < 760 ? 3 : 4
      count = Math.max(10, Math.round(innerWidth / (sub * 9.5)))
      wide = Math.ceil(innerWidth / count) + 1
      warm = strip(wide, innerHeight + 40, sub, 9, WARM)
      cool = strip(wide, innerHeight + 40, sub, 9, COOL)
      if (state.cover > 0) draw()
    }
    const draw = () => {
      const { width: w, height: h } = canvas
      g.clearRect(0, 0, w, h)
      if (state.cover <= 0) return
      const at = state.at * count
      const far = Math.max(at, count - at)
      for (let i = 0; i < count; i++) {
        // Columns near the click go up first and come down last.
        const lag = (Math.abs(i + 0.5 - at) / far) * 0.52 + ((i * 7919) % 13) / 13 * 0.06
        const t = Math.min(1, Math.max(0, (state.cover * 1.58 - lag) / 1))
        if (t <= 0) continue
        const tall = (t * t * (3 - 2 * t)) * (h + 36)
        g.drawImage(i + 0.5 < at ? warm : cool, Math.floor((i * w) / count), Math.round(h - tall))
      }
      const x = state.at * w
      const glow = Math.sin(Math.min(1, state.cover) * Math.PI)
      if (glow > 0.01) {
        g.globalCompositeOperation = 'lighter'
        for (const [r, a] of [[90, 0.2], [22, 0.34], [2, 0.95]]) {
          const f = g.createLinearGradient(x - r, 0, x + r, 0)
          f.addColorStop(0, 'rgba(233,202,239,0)')
          f.addColorStop(0.5, `rgba(255,232,250,${a * glow})`)
          f.addColorStop(1, 'rgba(233,202,239,0)')
          g.fillStyle = f
          g.fillRect(x - r, 0, r * 2, h)
        }
        g.globalCompositeOperation = 'source-over'
      }
    }
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      if (!state.hold) {
        const up = state.aim > state.cover
        state.cover = up ? Math.min(1, state.cover + dt / RISE) : Math.max(0, state.cover - dt / FALL)
      }
      draw()
      if (state.cover >= 1 && !state.hold) {
        arrive()
        // Give the new page two frames to paint before it is shown.
        state.hold = true
        requestAnimationFrame(() => requestAnimationFrame(() => { state.hold = false; if (!state.job) state.aim = 0 }))
      }
      if (state.cover > 0 || state.aim > 0) raf = requestAnimationFrame(tick)
      else { raf = 0; canvas.style.display = 'none' }
    }
    wake = () => {
      canvas.style.display = 'block'
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick) }
    }
    size()
    addEventListener('resize', size)

    let timer = 0
    const reveal = () => {
      clearTimeout(timer)
      if (!document.documentElement.classList.contains('opening')) return
      document.documentElement.classList.remove('opening')
      Object.assign(state, { at: 0.5, aim: 0, hold: false })
      setTimeout(() => setIntro(false), 260)
      wake()
    }
    if (document.documentElement.classList.contains('opening')) {
      wake()
      timer = window.setTimeout(reveal, 1350)
      for (const e of ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const) addEventListener(e, reveal, { once: true, passive: true })
    } else if (state.cover <= 0) canvas.style.display = 'none'
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(raf)
      raf = 0
      wake = () => {}
      removeEventListener('resize', size)
      for (const e of ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const) removeEventListener(e, reveal)
    }
  }, [])

  return (
    <div className={`curtain${intro ? ' curtain-intro' : ''}`} aria-hidden="true">
      <canvas ref={ref} />
      {intro && (
        <div className="opener">
          <span className="opener-mark"><Mark size={92} /></span>
          <span className="opener-name">{[...'OFFORBIT'].map((c, i) => <i key={i} style={{ animationDelay: `${0.34 + i * 0.045}s` }}>{c}</i>)}</span>
        </div>
      )}
    </div>
  )
}
