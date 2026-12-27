import { TokenBar } from './Token.tsx'
import { motion } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'wouter'
import { EXPLORER } from '../chain/addresses.ts'
import { Btn, Mark } from './bits.tsx'
import { Curtain } from './Curtain.tsx'
import { useBlock } from './data.ts'
import { count, short } from './format.ts'
import { useWallet } from './wallet.tsx'

type Item = readonly [href: string, name: string]
const NAV: Item[] = [
  ['/dashboard', 'Dashboard'], ['/terminal', 'Terminal'], ['/markets', 'Markets'], ['/positions', 'Positions'], ['/crews', 'Crews'], ['/map', 'Map'], ['/launch', 'Launch'], ['/stats', 'Statistics'], ['/docs', 'Docs'],
]
// A phone has room for four and a menu.
const FIRST = NAV.filter(([href]) => ['/dashboard', '/terminal', '/markets', '/crews'].includes(href))
const REST = NAV.filter((x) => !FIRST.includes(x))

/** Links in a row with one pane of light that slides to whichever you point at, and rests on the current page. */
function GlassNav({ className, label, id, on, items, children }: { className: string; label: string; id: string; on: (href: string) => boolean; items: Item[]; children?: ReactNode }) {
  const [over, setOver] = useState<string | null>(null)
  const lit = over ?? items.find(([href]) => on(href))?.[0]
  return (
    <nav className={className} aria-label={label} onPointerLeave={() => setOver(null)}>
      {items.map(([href, name]) => (
        <Link key={href} href={href} className={on(href) ? 'on' : ''} aria-current={on(href) ? 'page' : undefined} onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOver(href) }}>
          {lit === href && <motion.i layoutId={id} className="pane" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
          <span>{name}</span>
        </Link>
      ))}
      {children}
    </nav>
  )
}

function BlockChip() {
  const { data, isError } = useBlock()
  return (
    <span className={`block${isError ? ' block-off' : ''}`} title="Latest block on Robinhood Chain">
      <i /> {isError ? 'Chain unreachable' : data ? count(data) : 'Connecting'}
    </span>
  )
}

function WalletPicker() {
  const { picking, setPicking, options, connect } = useWallet()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (picking) ref.current?.showModal()
    else ref.current?.close()
  }, [picking])
  return (
    <dialog ref={ref} className="picker" onClose={() => setPicking(false)} onClick={(e) => e.target === ref.current && setPicking(false)}>
      <div className="picker-in">
        <header><h2>Connect a wallet</h2><button type="button" className="icon-btn" aria-label="Close" onClick={() => setPicking(false)}>×</button></header>
        {options.length ? (
          <ul>
            {options.map((o) => (
              <li key={o.rdns}><button type="button" onClick={() => connect(o).catch(() => {})}>{o.icon ? <img src={o.icon} alt="" width="28" height="28" /> : <Mark size={28} />}{o.name}</button></li>
            ))}
          </ul>
        ) : (
          <p>No wallet found in this browser. Install a browser wallet that supports custom networks, or open this page inside your wallet app’s own browser.</p>
        )}
        <small>Connecting only shares your address. Every transaction is checked before you sign it.</small>
      </div>
    </dialog>
  )
}

function WalletButton() {
  const { address, setPicking, disconnect } = useWallet()
  if (!address) return <Btn kind="main" small onClick={() => setPicking(true)}><span>Connect<span className="wide-only"> wallet</span></span></Btn>
  return (
    <details className="me">
      <summary className="btn btn-line btn-small">{short(address)}</summary>
      <div>
        <Link href="/positions">Your positions</Link>
        <a href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer">View on explorer</a>
        <button type="button" onClick={disconnect}>Disconnect</button>
      </div>
    </details>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  const [at] = useLocation()
  // The terminal keeps its place while you move between markets.
  const desk = at === '/terminal' || at.startsWith('/terminal/')
  const path = desk ? '/terminal' : at
  const home = path === '/'
  useEffect(() => {
    scrollTo(0, 0)
    document.querySelectorAll('details[open].me, details[open].more').forEach((d) => d.removeAttribute('open'))
  }, [path])
  const on = (href: string) => path === href || path.startsWith(`${href}/`)
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className={`top glass${home ? ' top-home' : ''}`}>
        <Link href="/" className="brand" aria-label="OFFORBIT home"><Mark /><span>OFFORBIT</span></Link>
        <GlassNav className="nav" label="Main" id="nav-pane" on={on} items={NAV} />
        <div className="top-end"><BlockChip /><WalletButton /></div>
      </header>
      <main id="main" key={path} className={home ? 'main-home' : desk ? 'main main-term' : 'main'}>{children}</main>
      <Curtain />
      <footer className="foot" hidden={desk}>
        <div className="foot-in">
          <div>
            <p className="foot-brand"><Mark size={26} /><strong>OFFORBIT</strong><span className="ticker num">$OFFORBIT</span></p>
            <div className="foot-links">
              <a className="btn btn-glass btn-small" href="https://x.com/offorbitapp" target="_blank" rel="noreferrer"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.7 3h3.2l-7 8 8.2 10h-6.4l-5-6.2L4.900 21H1.700l7.500-8.600L1.300 3h6.600l4.500 5.700zm-1.100 16.100h1.800L7 4.800H5.100z" /></svg>@offorbitapp</a>
              <a className="btn btn-glass btn-small" href="https://github.com/offorbitapp" target="_blank" rel="noreferrer"><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.500a10.500 10.500 0 0 0-3.300 20.500c.5.100.7-.2.7-.5v-1.900c-2.900.6-3.500-1.300-3.500-1.300-.5-1.200-1.200-1.600-1.200-1.600-1-.6.1-.6.1-.6 1 .1 1.600 1.100 1.600 1.100.9 1.600 2.500 1.100 3.100.9.1-.7.4-1.100.7-1.400-2.300-.3-4.800-1.200-4.800-5.200 0-1.100.4-2.100 1.100-2.800-.1-.3-.5-1.300.1-2.800 0 0 .9-.3 2.900 1.100a10 10 0 0 1 5.200 0c2-1.400 2.900-1.100 2.900-1.100.6 1.500.2 2.500.1 2.800.7.7 1.100 1.700 1.100 2.800 0 4-2.500 4.900-4.800 5.200.4.300.7 1 .7 1.900v2.900c0 .3.2.6.7.5A10.500 10.500 0 0 0 12 1.500z" /></svg>GitHub</a>
            </div>
            {!home && <TokenBar />}
            <p className="legal">© 2026 Orbitum Adventic Lab LLC</p>
          </div>
          <nav className="foot-nav" aria-label="Footer">{NAV.map(([href, name]) => <Link key={href} href={href}>{name}</Link>)}</nav>
        </div>
        <div className="bands" aria-hidden="true"><i /><i /><i /><i /><i /></div>
      </footer>
      <GlassNav className="tabs glass" label="Main, phone" id="tabs-pane" on={on} items={FIRST}>
        <details className="more"><summary className={REST.some(([href]) => on(href)) ? 'on' : ''}>More</summary><div>{REST.map(([href, name]) => <Link key={href} href={href} aria-current={on(href) ? 'page' : undefined}>{name}</Link>)}</div></details>
      </GlassNav>
      <WalletPicker />
    </>
  )
}
