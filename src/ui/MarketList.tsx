import { useMemo, useState, type RefObject } from 'react'
import { Change, Choice, Loading, TokenIcon } from './bits.tsx'
import { useMarkets, type Market } from './data.ts'
import { price } from './format.ts'
import { useStars } from './stars.ts'
import { busy } from './tokens.ts'

export type Shelf = 'all' | 'stars' | 'stocks'
const SHELVES: { id: Shelf; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'stars', label: 'Starred' }, { id: 'stocks', label: 'Stocks' }]

export function useShelf() {
  const { data, isPending, error } = useMarkets()
  const stars = useStars()
  const [shelf, setShelf] = useState<Shelf>('all')
  const [text, setText] = useState('')
  const rows = useMemo(() => {
    const s = text.trim().toLowerCase()
    const all = data?.markets ?? []
    if (s) return all.filter((m) => [m.base.symbol, m.base.name, m.quote.symbol, m.base.address, m.id].some((v) => v.toLowerCase().includes(s)))
    return all.filter((m) => (shelf === 'stars' ? stars.has(m.id) : busy(m) && (shelf === 'all' || m.base.equity)))
  }, [data, shelf, text, stars])
  return { rows, shelf, setShelf, text, setText, isPending, error }
}

export function MarketList({ state, id, onPick, search }: { state: ReturnType<typeof useShelf>; id: string; onPick: (m: Market) => void; search: RefObject<HTMLInputElement | null> }) {
  const { rows, shelf, setShelf, text, setText, isPending, error } = state
  return (
    <aside className="tp shelf" aria-label="Markets">
      <input ref={search} value={text} onChange={(e) => setText(e.target.value)} placeholder="Search markets" aria-label="Search markets" spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter' && rows[0]) { onPick(rows[0]); e.currentTarget.blur() } if (e.key === 'Escape') { setText(''); e.currentTarget.blur() } }} />
      <Choice label="Which markets" value={shelf} options={SHELVES} onChange={setShelf} />
      <div className="shelf-rows">
        {isPending ? <Loading rows={9} /> : error ? <p className="fine">{error.message}</p> : !rows.length ? <p className="fine">{text ? 'Nothing matches.' : shelf === 'stars' ? 'Star a market to keep it here.' : 'Nothing here right now.'}</p> : rows.map((m) => (
          <button key={m.id} type="button" className={m.id === id ? 'on' : ''} aria-current={m.id === id} onClick={() => onPick(m)}>
            <TokenIcon symbol={m.base.symbol} logo={m.base.logo} size={26} />
            <span><b>{m.base.symbol}</b><small>{m.quote.symbol} · v{m.venue}{m.fee != null && ` · ${m.fee}%`}</small></span>
            <span className="num r">{m.priceUsd == null ? '—' : `$${price(m.priceUsd)}`}<small><Change x={m.change24h} /></small></span>
          </button>
        ))}
      </div>
    </aside>
  )
}
