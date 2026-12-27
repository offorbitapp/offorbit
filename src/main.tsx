import '@fontsource-variable/host-grotesk'
import '@fontsource-variable/geist-mono'
import './styles.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Component, StrictMode, Suspense, lazy, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Link, Route, Router, Switch } from 'wouter'
import Landing from './pages/Landing.tsx'
import { Empty, Loading } from './ui/bits.tsx'
import { travel } from './ui/Curtain.tsx'
import { Shell } from './ui/Shell.tsx'
import { TxProvider } from './ui/tx.tsx'
import { WalletProvider } from './ui/wallet.tsx'

const pages = {
  terminal: () => import('./pages/Terminal.tsx'), dashboard: () => import('./pages/Dashboard.tsx'), stats: () => import('./pages/Stats.tsx'),
  markets: () => import('./pages/Markets.tsx'), market: () => import('./pages/Market.tsx'), positions: () => import('./pages/Positions.tsx'),
  crews: () => import('./pages/Crews.tsx'), crew: () => import('./pages/Crew.tsx'), map: () => import('./pages/OrbitMap.tsx'),
  launch: () => import('./pages/Launch.tsx'), docs: () => import('./pages/Docs.tsx'),
}
const Terminal = lazy(pages.terminal)
const Dashboard = lazy(pages.dashboard)
const Stats = lazy(pages.stats)
const Markets = lazy(pages.markets)
const Market = lazy(pages.market)
const Positions = lazy(pages.positions)
const Crews = lazy(pages.crews)
const NewCrew = lazy(() => pages.crews().then((m) => ({ default: m.NewCrew })))
const Crew = lazy(pages.crew)
const OrbitMap = lazy(pages.map)
const Launch = lazy(pages.launch)
const Docs = lazy(pages.docs)
// Fetch the other pages once this one has settled, so moving between them never shows a loader.
addEventListener('load', () => setTimeout(() => { for (const p of Object.values(pages)) p().catch(() => {}) }, 2500))

const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 3000, retry: 2, refetchOnWindowFocus: false, structuralSharing: false } } })

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    if (!this.state.error) return this.props.children
    return <div className="wrap"><Empty title="This page stopped working"><p>{this.state.error.message}</p><button type="button" className="btn btn-main" onClick={() => location.reload()}>Reload</button></Empty></div>
  }
}

// Glass surfaces catch the light where the pointer is. One listener serves all of them.
addEventListener('pointermove', (e) => {
  const el = e.target instanceof Element ? e.target.closest<HTMLElement>('.btn, .glass') : null
  if (!el) return
  const r = el.getBoundingClientRect()
  el.style.setProperty('--mx', `${e.clientX - r.left}px`)
  el.style.setProperty('--my', `${e.clientY - r.top}px`)
}, { passive: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <Router aroundNav={(navigate, to, options) => travel(to, () => navigate(to, options))}><WalletProvider><TxProvider><Shell><Boundary>
        <Suspense fallback={<div className="wrap"><Loading rows={8} /></div>}>
          <Switch>
            <Route path="/" component={Landing} />
            <Route path="/dashboard" component={Dashboard} />
            <Route path="/terminal/:id?">{(p) => <Terminal id={p.id} />}</Route>
            <Route path="/stats" component={Stats} />
            <Route path="/markets" component={Markets} />
            <Route path="/markets/:id">{(p) => <Market id={p.id} />}</Route>
            <Route path="/positions" component={Positions} />
            <Route path="/crews" component={Crews} />
            <Route path="/crews/new" component={NewCrew} />
            <Route path="/crews/:id">{(p) => <Crew key={p.id} id={p.id} />}</Route>
            <Route path="/map" component={OrbitMap} />
            <Route path="/launch" component={Launch} />
            <Route path="/docs" component={Docs} />
            <Route><div className="wrap"><Empty title="Nothing at this address"><Link href="/" className="btn btn-main">Go home</Link></Empty></div></Route>
          </Switch>
        </Suspense>
      </Boundary></Shell></TxProvider></WalletProvider></Router>
    </QueryClientProvider>
  </StrictMode>,
)
