import { useQuery } from '@tanstack/react-query'
import { CandlestickSeries, HistogramSeries, LineSeries, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts'
import { useEffect, useRef, useState } from 'react'
import { isNative, ADDR } from '../chain/addresses.ts'
import { baseOf, poolPrice, quoteOf, type Pool } from '../chain/pools.ts'
import { Choice, Empty, Loading } from './bits.tsx'
import { get } from './data.ts'
import { amount, price } from './format.ts'

type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number }
const FRAMES = ['5m', '15m', '1h', '4h', '1d'].map((id) => ({ id, label: id }))
const SECONDS: Record<string, number> = { '5m': 300, '15m': 900, '1h': 3600, '4h': 14_400, '1d': 86_400 }
const LINES = [[20, '#B568DF'], [50, '#F0806A']] as const
type Stage = { chart: IChartApi; bars: ISeriesApi<'Candlestick'>; volume: ISeriesApi<'Histogram'>; lines: ISeriesApi<'Line'>[]; fresh: boolean }

const average = (rows: Candle[], n: number) => {
  let sum = 0
  return rows.flatMap((r, i) => { sum += r.close - (i >= n ? rows[i - n].close : 0); return i >= n - 1 ? [{ time: r.time as UTCTimestamp, value: sum / n }] : [] })
}

export function Candles({ pool, bare }: { pool: Pool; bare?: boolean }) {
  const [frame, setFrame] = useState('1h')
  const [averages, setAverages] = useState(false)
  const [over, setOver] = useState<Candle | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const stage = useRef<Stage | null>(null)
  const live = useRef<Candle | null>(null)
  const token = baseOf(pool).address
  const now = poolPrice(pool)
  const { data, error, isPending } = useQuery({
    queryKey: ['candles', pool.id, frame], refetchInterval: (q) => (q.state.error ? 15_000 : 60_000), retry: 1,
    queryFn: () => get<{ candles: Candle[] }>(`/api/candles?id=${pool.id}&frame=${frame}&token=${isNative(token) ? ADDR.weth : token}`),
  })
  const rows = data?.candles
  const some = !!rows?.length

  useEffect(() => {
    if (!box.current || !some) return
    const chart = createChart(box.current, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: '#B49FB0', fontFamily: "'Geist Mono Variable', monospace", fontSize: 11, attributionLogo: true },
      grid: { vertLines: { color: 'rgba(233,202,239,.035)' }, horzLines: { color: 'rgba(233,202,239,.07)' } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.24 } },
      timeScale: { borderVisible: false, timeVisible: frame !== '1d', secondsVisible: false, rightOffset: 4 },
      crosshair: { vertLine: { color: '#6d4a59', labelBackgroundColor: '#3a1a20' }, horzLine: { color: '#6d4a59', labelBackgroundColor: '#3a1a20' } },
      localization: { priceFormatter: price },
    })
    const bars = chart.addSeries(CandlestickSeries, { upColor: '#E9CAEF', wickUpColor: '#E9CAEF', downColor: '#D8452F', wickDownColor: '#D8452F', borderVisible: false })
    const volume = chart.addSeries(HistogramSeries, { priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false, priceFormat: { type: 'volume' } })
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } })
    const lines = LINES.map(([, color]) => chart.addSeries(LineSeries, { color, lineWidth: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false }))
    chart.subscribeCrosshairMove((e) => {
      const b = e.seriesData.get(bars) as Candle | undefined
      setOver(b ? { ...b, volume: (e.seriesData.get(volume) as { value: number } | undefined)?.value ?? 0 } : null)
    })
    stage.current = { chart, bars, volume, lines, fresh: true }
    return () => { chart.remove(); stage.current = null; live.current = null; setOver(null) }
  }, [some, frame])

  useEffect(() => {
    const s = stage.current
    if (!s || !rows?.length) return
    const min = Math.min(...rows.map((r) => r.low))
    s.bars.applyOptions({ priceFormat: { type: 'custom', formatter: price, minMove: Math.max(10 ** (Math.floor(Math.log10(min)) - 4), 1e-12) } })
    s.bars.setData(rows.map((r) => ({ time: r.time as UTCTimestamp, open: r.open, high: r.high, low: r.low, close: r.close })))
    s.volume.setData(rows.map((r) => ({ time: r.time as UTCTimestamp, value: r.volume, color: r.close >= r.open ? 'rgba(157,62,205,.55)' : 'rgba(178,42,38,.55)' })))
    LINES.forEach(([n], i) => s.lines[i].setData(averages ? average(rows, n) : []))
    if (s.fresh) { s.chart.timeScale().setVisibleLogicalRange({ from: rows.length - Math.min(rows.length, 130), to: rows.length + 4 }); s.fresh = false }
  }, [rows, some, frame, averages])

  // Finished candles come from GeckoTerminal. The one still forming follows the pool's own price.
  useEffect(() => {
    const s = stage.current
    const last = rows?.at(-1)
    if (!s || !last || !(now > 0)) return
    const time = Math.floor(Date.now() / 1000 / SECONDS[frame]) * SECONDS[frame]
    if (time < last.time) return
    const from = live.current?.time === time ? live.current : time === last.time ? last : { time, open: last.close, high: last.close, low: last.close, close: last.close, volume: 0 }
    const next = { ...from, close: now, high: Math.max(from.high, now, time === last.time ? last.high : 0), low: Math.min(from.low, now, time === last.time ? last.low : Infinity) }
    live.current = next
    s.bars.update({ time: time as UTCTimestamp, open: next.open, high: next.high, low: next.low, close: next.close })
  }, [now, rows, some, frame, averages])

  const shown = over ?? rows?.at(-1)
  const move = shown ? (shown.close / shown.open - 1) * 100 : 0
  const Head = (
    <header className="card-head">
      <h2>{baseOf(pool).symbol} in {quoteOf(pool).symbol}</h2>
      <div className="card-actions">
        <button type="button" className="toggle" aria-pressed={averages} onClick={() => setAverages(!averages)}>Averages</button>
        <Choice label="Candle size" value={frame} options={FRAMES} onChange={setFrame} />
      </div>
    </header>
  )
  const Body = (
    <div className="candles">
      {isPending ? <Loading rows={6} /> : error ? <Empty title="No candles right now">{error.message} The price above still comes straight from the pool.</Empty> : some ? (
        <>
          {shown && <p className="ohlc num">{([['O', shown.open], ['H', shown.high], ['L', shown.low], ['C', shown.close]] as const).map(([k, v]) => <span key={k}><i>{k}</i>{price(v)}</span>)}<span className={move >= 0 ? 'up' : 'down'}>{move >= 0 ? '+' : ''}{move.toFixed(2)}%</span><span><i>Vol</i>{amount(shown.volume, 18, 2)}</span>{averages && LINES.map(([n, c]) => <span key={n} style={{ color: c }}>{n} avg</span>)}</p>}
          <div ref={box} className="candles-in" />
        </>
      ) : <Empty title="No candles yet">GeckoTerminal starts drawing a new pool a few minutes after its first trades.</Empty>}
    </div>
  )
  if (bare) return <>{Head}{Body}</>
  return <section className="card">{Head}{Body}<p className="fine">Finished candles from GeckoTerminal. The last one follows the pool’s own price.</p></section>
}
