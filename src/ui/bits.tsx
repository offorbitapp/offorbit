import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { useState } from 'react'
import { addressUrl } from '../chain/addresses.ts'
import { short } from './format.ts'
import { useWallet } from './wallet.tsx'

export { Mark } from './Mark.tsx'

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'main' | 'line' | 'quiet' | 'hot'; small?: boolean }
export const Btn = ({ kind = 'line', small, className = '', ...p }: BtnProps) => (
  <button type="button" className={`btn btn-${kind}${small ? ' btn-small' : ''} ${className}`} {...p} />
)

/** A button that asks for a wallet first when there is none. */
export function WalletBtn({ children, ...p }: BtnProps) {
  const { address, setPicking } = useWallet()
  if (address) return <Btn {...p}>{children}</Btn>
  return <Btn kind={p.kind} small={p.small} className={p.className} onClick={() => setPicking(true)}>Connect wallet</Btn>
}

export function Field({ label, hint, error, children, right }: { label: string; hint?: ReactNode; error?: string | null; right?: ReactNode; children: ReactNode }) {
  return (
    <label className={`field${error ? ' field-bad' : ''}`}>
      <span className="field-top"><span>{label}</span>{right}</span>
      {children}
      {(error || hint) && <small>{error || hint}</small>}
    </label>
  )
}
export const NumInput = (p: InputHTMLAttributes<HTMLInputElement>) => (
  <input inputMode="decimal" autoComplete="off" spellCheck={false} placeholder="0.0" className="num" {...p} />
)

export function Choice<T extends string | number>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="choice" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  )
}

export const Row = ({ k, children, title }: { k: ReactNode; children: ReactNode; title?: string }) => (
  <div className="kv" title={title}><dt>{k}</dt><dd>{children}</dd></div>
)

export const Addr = ({ a, name }: { a: string; name?: string }) => (
  <a className="addr" href={addressUrl(a)} target="_blank" rel="noreferrer" title={a}>{name ?? short(a)}</a>
)

export function TokenIcon({ symbol, logo, size = 28 }: { symbol: string; logo?: string | null; size?: number }) {
  const [bad, setBad] = useState(false)
  return (
    <span className="tok" style={{ width: size, height: size, fontSize: size * 0.36 }} aria-hidden="true">
      {symbol === 'ETH' ? <svg viewBox="0 0 32 32" width={size} height={size}><circle cx="16" cy="16" r="16" fill="#627EEA" /><g fill="#fff"><path fillOpacity=".6" d="M16.5 4v8.870l7.500 3.350z" /><path d="M16.500 4 9 16.220l7.500-3.350z" /><path fillOpacity=".6" d="M16.500 21.970v6.030L24 17.620z" /><path d="M16.500 28v-6.030L9 17.620z" /><path fillOpacity=".2" d="m16.500 20.570 7.500-4.350-7.500-3.350z" /><path fillOpacity=".6" d="m9 16.220 7.500 4.350v-7.700z" /></g></svg>
        : <>{[...symbol].slice(0, 2).join('')}{logo && !bad && <img src={logo} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} />}</>}
    </span>
  )
}

export const Equity = () => (
  <span className="equity" title="Issued by Robinhood: this token's proxy points at Robinhood's stock-token beacon on chain">
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.4 4.8 9 10 3.2" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>stock
  </span>
)

export const Change = ({ x }: { x: number | null | undefined }) =>
  x == null ? <span className="dim">—</span> : (
    <span className={x > 0 ? 'up' : x < 0 ? 'down' : 'dim'}>{x > 0 ? '▲' : x < 0 ? '▼' : ''} {Math.abs(x).toFixed(Math.abs(x) >= 100 ? 0 : 2)}%</span>
  )

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="empty"><h3>{title}</h3>{children && <div>{children}</div>}</div>
)
export const Loading = ({ rows = 5 }: { rows?: number }) => (
  <div className="skel" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <i key={i} style={{ animationDelay: `${i * 70}ms` }} />)}</div>
)

const CREW_PICTURES = 30
/** A crew's picture. The first thirty crews each have their own; later ones take turns with the same set. */
export const crewPicture = (id: number | bigint) => `/crews/${((Number(id) - 1) % CREW_PICTURES) + 1}.webp`
export const Emblem = ({ id, size = 40 }: { id: number | bigint; size?: number }) => <img className="emblem" src={crewPicture(id)} width={size} height={size} alt="" loading="lazy" decoding="async" />
