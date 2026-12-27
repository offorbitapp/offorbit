import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'wouter'
import { CREWS } from '../chain/crews.ts'
import { crewPicture, Emblem, Empty, Loading } from '../ui/bits.tsx'
import { useEthUsd, useRanked } from '../ui/data.ts'
import { amount, count, usd } from '../ui/format.ts'
import { useProtocol } from '../ui/protocol.ts'
import { Balance, Stat } from '../ui/viz.tsx'
import { NotYet } from './Crews.tsx'

type Body = { id: string; name: string; share: number; ring: number; phase: number; size: number }

function MapFigures() {
  const p = useProtocol()
  const lead = p.power > 0 ? p.crews[0] : null
  const three = p.power > 0 ? p.crews.slice(0, 3).reduce((a, c) => a + (c.power ?? 0), 0) / p.power : null
  return (
    <>
      <dl className="stat-grid">
        <Stat name="In orbit" value={count(p.crews.length)} note={`${p.manned.length} with a captain`} />
        <Stat name="Liquidity pledged" value={<>{amount(p.power, 18, 3)}<em>ETH</em></>} note={p.eth ? usd(p.power * p.eth) : undefined} />
        <Stat name="Closest in" value={lead ? lead.name : '—'} note={lead ? `${(((lead.power ?? 0) / p.power) * 100).toFixed(0)}% of all pledges` : 'Waiting for the first pledge'} />
        <Stat name="Top three hold" value={three == null ? '—' : `${(three * 100).toFixed(0)}%`}>{three != null && <Balance plain a={three} b={1 - three} label={`Top three crews hold ${(three * 100).toFixed(0)}%`} />}</Stat>
      </dl>
      {p.ready && p.power === 0 && <p className="callout">Nobody has pledged a position yet, so every crew is the same size and keeps the order it was founded in.</p>}
    </>
  )
}

export default function OrbitMap() {
  const { list, loading } = useRanked()
  const eth = useEthUsd().data
  const canvas = useRef<HTMLCanvasElement>(null)
  const [, go] = useLocation()
  const total = list.reduce((a, c) => a + (c.power ?? 0), 0)
  const bodies = useRef<Body[]>([])
  const faces = useRef(new Map<string, HTMLImageElement>())
  const spots = useRef<{ id: string; x: number; y: number; r: number }[]>([])
  bodies.current = list.slice(0, 40).map((c, i) => {
    const share = total > 0 ? (c.power ?? 0) / total : 0
    return { id: c.id.toString(), name: c.name, share, ring: i, phase: Number((c.id * 137n) % 360n) * (Math.PI / 180), size: 16 + Math.sqrt(share) * 24 }
  })

  const ready = !!CREWS && !loading && list.length > 0
  useEffect(() => {
    const el = canvas.current
    if (!el || !ready) return
    const g = el.getContext('2d')!
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let hot: string | null = null
    const t0 = performance.now()
    const draw = (now: number) => {
      const dpr = Math.min(devicePixelRatio || 1, 2)
      const w = el.clientWidth
      const h = el.clientHeight
      if (el.width !== Math.round(w * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr) }
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, w, h)
      const cx = w / 2
      const cy = h / 2
      const core = Math.min(w, h) * 0.13
      const halo = g.createRadialGradient(cx, cy, core * 0.96, cx, cy, core * 2.6)
      halo.addColorStop(0, '#FBEFF9'); halo.addColorStop(0.07, '#E9CAEF'); halo.addColorStop(0.2, '#D8452F'); halo.addColorStop(0.5, 'rgba(134,15,19,.55)'); halo.addColorStop(1, 'rgba(16,6,7,0)')
      g.fillStyle = halo
      g.fillRect(0, 0, w, h)
      const disc = g.createRadialGradient(cx + core * 0.35, cy + core * 0.35, core * 0.2, cx, cy, core)
      disc.addColorStop(0, '#100607'); disc.addColorStop(0.72, '#1c0a1e'); disc.addColorStop(1, '#9D3ECD')
      g.fillStyle = disc
      g.beginPath(); g.arc(cx, cy, core, 0, 7); g.fill()
      const list = bodies.current
      const room = Math.min(w, h) / 2 - core - 34
      const wide = Math.min(1.75, (w / 2 - 60) / (core + room))
      const t = calm ? 0 : (now - t0) / 1000
      spots.current = []
      list.forEach((b, i) => {
        const r = core + 30 + (room * (i + 0.4)) / Math.max(list.length, 4)
        g.strokeStyle = b.id === hot ? 'rgba(233,202,239,.55)' : 'rgba(233,202,239,.13)'
        g.lineWidth = 1
        g.beginPath(); g.ellipse(cx, cy, r * wide, r, 0, 0, 7); g.stroke()
        const a = b.phase + t * (0.1 / Math.sqrt(1 + i))
        const x = cx + Math.cos(a) * r * wide
        const y = cy + Math.sin(a) * r
        spots.current.push({ id: b.id, x, y, r: b.size })
        let face = faces.current.get(b.id)
        if (!face) { face = new Image(); face.src = crewPicture(BigInt(b.id)); if (calm) face.onload = () => draw(0); faces.current.set(b.id, face) }
        g.save()
        g.beginPath(); g.arc(x, y, b.size, 0, 7)
        g.fillStyle = '#2a1238'; g.fill()
        g.clip()
        if (face.complete && face.naturalWidth) g.drawImage(face, x - b.size, y - b.size, b.size * 2, b.size * 2)
        g.restore()
        g.strokeStyle = b.id === hot ? '#FBEFF9' : b.share > 0 ? '#E9CAEF' : 'rgba(233,202,239,.45)'
        g.lineWidth = b.id === hot ? 2.5 : 1.5
        g.beginPath(); g.arc(x, y, b.size, 0, 7); g.stroke()
        if (i < 8 || b.id === hot) {
          g.font = `${b.id === hot ? 600 : 500} 13px 'Host Grotesk Variable', sans-serif`
          g.fillStyle = '#F6ECF5'
          g.textAlign = x > cx ? 'left' : 'right'
          g.fillText(b.name, x + (x > cx ? 1 : -1) * (b.size + 7), y + 4)
        }
      })
      if (!calm) raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    const hit = (e: PointerEvent | MouseEvent) => {
      const b = el.getBoundingClientRect()
      const x = e.clientX - b.left, y = e.clientY - b.top
      return spots.current.find((s) => Math.hypot(s.x - x, s.y - y) <= s.r + 6)?.id ?? null
    }
    const over = (e: PointerEvent) => { hot = hit(e); el.style.cursor = hot ? 'pointer' : ''; if (calm) draw(0) }
    const click = (e: MouseEvent) => { const id = hit(e); if (id) go(`/crews/${id}`) }
    const redraw = () => calm && draw(0)
    el.addEventListener('pointermove', over); el.addEventListener('click', click); addEventListener('resize', redraw)
    return () => { cancelAnimationFrame(raf); el.removeEventListener('pointermove', over); el.removeEventListener('click', click); removeEventListener('resize', redraw) }
  }, [ready, go])

  return (
    <div className="wrap">
      <div className="page-head"><h1>Map</h1><p>Every crew in orbit. The closer in, the higher its rank. The bigger the body, the more of all pledged liquidity it holds.</p></div>
      {!CREWS ? <NotYet what="The map" /> : loading ? <Loading rows={8} /> : !list.length ? <Empty title="Nothing in orbit yet"><Link href="/crews/new" className="btn btn-main">Found the first crew</Link></Empty> : (
        <>
          <MapFigures />
          <canvas ref={canvas} className="map" role="img" aria-label="Crews orbiting by rank. The same ranking follows as a list." />
          <ol className="map-list">{list.slice(0, 40).map((c) => (
            <li key={c.id.toString()}><Link href={`/crews/${c.id}`}><Emblem id={c.id} size={36} /><span>{c.name}</span><span className="num">{c.power == null ? '—' : `${amount(c.power, 18, 3)} ETH`}<small>{total > 0 ? `${(((c.power ?? 0) / total) * 100).toFixed(1)}%` : eth ? usd(0) : ''}</small></span></Link></li>
          ))}</ol>
        </>
      )}
    </div>
  )
}
