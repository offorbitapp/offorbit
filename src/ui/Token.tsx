import { useEffect, useState } from 'react'

/** $OFFORBIT itself, launched on Pons on 27 December 2026. It is not one of the app's own contracts. */
export const TOKEN = '0x91c43b8AD613B530F5694E320DEC5670512b822f'
export const TOKEN_BUY = 'https://ponsfamily.com/launchpad/0x91c43b8ad613b530f5694e320dec5670512b822f'

/** Ticker, contract address with a copy button, and the buy link. */
export function TokenBar() {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1800)
    return () => clearTimeout(t)
  }, [copied])
  const copy = () => navigator.clipboard.writeText(TOKEN).then(() => setCopied(true), () => {})
  return (
    <div className="token-bar glass">
      <b>$OFFORBIT</b>
      <button type="button" className="token-ca num" onClick={copy} aria-label={`Copy the $OFFORBIT contract address ${TOKEN}`}>
        <span className="token-full">{TOKEN}</span><span className="token-short">{TOKEN.slice(0, 8)}…{TOKEN.slice(-6)}</span>
        <em aria-live="polite">{copied ? 'Copied' : 'Copy'}</em>
      </button>
      <a className="btn btn-main btn-small" href={TOKEN_BUY} target="_blank" rel="noreferrer">Buy on Pons</a>
    </div>
  )
}
