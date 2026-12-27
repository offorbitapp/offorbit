import { TOKEN_BUY, TokenBar } from '../ui/Token.tsx'
import { Link } from 'wouter'
import { ADDR } from '../chain/addresses.ts'
import { CREWS, passPrice } from '../chain/crews.ts'
import { DEPLOYMENTS } from '../chain/deployments.ts'
import { DEFAULT_SLIPPAGE, MAX_STEPS, SHAPES } from '../chain/ladder.ts'
import { Addr } from '../ui/bits.tsx'
import { amount } from '../ui/format.ts'

/** The same switch as in LadderPanel: no section about something the build does not have. */
const PLANNER = import.meta.env.VITE_PLANNER === '1'
const TOC = [['ladders', 'Ladders'], ...(PLANNER ? [['planner', 'Ladder drafts']] : []), ['swaps', 'Swaps'], ['terminal', 'Terminal'], ['markets', 'Market list'], ['crews', 'Crews'], ['launch', 'Launch'], ['stats', 'Statistics'], ['risks', 'Risks'], ['contracts', 'Contracts'], ['token', '$OFFORBIT']]

export default function Docs() {
  return (
    <div className="wrap docs">
      <nav aria-label="On this page">{TOC.map(([id, t]) => <a key={id} href={`#${id}`}>{t}</a>)}</nav>
      <article>
        <h1>Docs</h1>
        <p className="lead">How OFFORBIT works, what each number means, and what can go wrong.</p>

        <h2 id="ladders">Ladders</h2>
        <p>A Uniswap position earns fees while the price is inside its range. A ladder splits one range into up to {MAX_STEPS} adjoining positions, so you can put more weight in some prices than others.</p>
        <p>You pick the lowest and highest price. Both are widened to the pool’s price grid, never narrowed. Steps above the current price hold only the token you are looking at. Steps below hold only the token it is priced in. The step holding the current price needs both, in a ratio Uniswap sets. Whatever that step cannot use is shared among its neighbours.</p>
        <dl>{SHAPES.map((s) => <div key={s.id}><dt>{s.label}</dt><dd>{s.line}</dd></div>)}</dl>
        <p>Core and Rim give the heaviest step ten times the weight of the lightest, measured by distance from the current price.</p>
        <p>The whole ladder is one transaction to Uniswap’s own position manager, and every NFT goes to your wallet. You can manage them on any Uniswap interface, with or without this site. If the pool price moves past your limit before the transaction lands, all of it reverts. The default limit is {DEFAULT_SLIPPAGE[3] / 100}% on v3 and {DEFAULT_SLIPPAGE[4] / 100}% on v4. On v4 a wider limit also leaves more of your deposit unused, because v4 asks for the most each step could need.</p>
        <p>Token approvals are for the amount you are depositing, not unlimited.</p>

        {PLANNER && <>
          <h2 id="planner">Ladder drafts</h2>
          <p>In the ladder panel you can write what you expect the price to do and have a model set the range, the steps and the shape. It is a draft and it can be wrong. It sets nothing else, you can change all of it, and nothing goes into a pool until you open the ladder yourself.</p>
          <p>Each request costs at most $0.01 in USDG, paid from your wallet to <a href="https://offrouter.org" target="_blank" rel="noreferrer">OffRouter</a>, which runs the model. You sign one transfer that can be used once and runs out after about a minute. If the connection drops, this site sends that same transfer again and does not ask for a second one. OffRouter says it returns the unused part to your wallet, in batches.</p>
          <p>OffRouter receives your sentence, the pair and its current price. It also sees which wallet paid and your IP address. The model runs in a sealed enclave. OffRouter’s gateway sees the text in memory while passing it on, and says it does not store it. The text is not encrypted end to end. It goes from your browser straight to OffRouter, not through OFFORBIT’s server.</p>
          <p>The receipt link opens OffRouter’s signed record of the call, which holds hashes and no text. When its format allows, this site checks that the receipt names the same request it sent. It does not check the signature or the enclave.</p>
        </>}

        <h2 id="swaps">Swaps</h2>
        <p>A swap goes through the one pool you are viewing, using Uniswap’s router. The quote comes from Uniswap’s quoter contract at the current block. “Against pool price” is the gap between your average price and the pool’s price, with the pool fee included. OFFORBIT does not search other pools for a better price.</p>

        <h2 id="terminal">Terminal</h2>
        <p>The terminal puts one pool on one screen. The price, the depth panel and the swap list are read from the pool itself, every few seconds. Candles, volume and trader counts come from GeckoTerminal.</p>
        <p>Depth shows how much sits in the pool between the current price and each price further out. These are not orders: Uniswap has no order book, only liquidity spread over a price range. A swap counts as a buy when the pool gave up the coin.</p>
        <p>Keys: <kbd>/</kbd> searches, <kbd>J</kbd> and <kbd>K</kbd> move through the market list, and <kbd>1</kbd> to <kbd>3</kbd> switch the lower panel.</p>

        <h2 id="markets">Market list</h2>
        <p>Volume, liquidity and candles come from GeckoTerminal, with DexScreener filling in volume and liquidity when it is busy. Prices on a market’s own page come from the pool. The list leaves out:</p>
        <ul>
          <li>Pools with under $5,000 of liquidity.</li>
          <li>v4 pools that run a hook contract, since a hook can change how trades and deposits behave.</li>
          <li>v4 pools Uniswap’s position manager has no record of.</li>
        </ul>
        <p>Pools with fewer than 10 traders in a day are hidden until you ask for them, because large volume from a few wallets is usually one party trading with itself.</p>
        <p>The “stock” mark is an on-chain check, not a list. Every stock token Robinhood issues is a proxy to one beacon contract, <Addr a="0xe10b6f6b275de231345c20d14ab812db62151b00" />. A token without that beacon does not get the mark, whatever its name says.</p>

        <h2 id="crews">Crews</h2>
        <p>Founding a crew costs gas only. The founder is captain and gets the first pass free. A wallet can be in one crew at a time, a crew has at most 32 members, and nobody can be added without signing for it themselves.</p>
        <p>A crew tagged <b>open</b> has no captain. Buy one pass and you can take command. OFFORBIT opens some crews itself so there are names to pick up, and their mottos say so.</p>
        <h3>Passes</h3>
        <p>Pass number n+1 costs n × 0.0001 ETH. Selling walks the same line back down. Every sale is paid from ETH the contract already holds, so a sale can always be paid.</p>
        <table className="table plain"><thead><tr><th scope="col">Passes that exist</th><th scope="col" className="r">Next pass</th><th scope="col" className="r">Buyer pays</th><th scope="col" className="r">Seller of the last one gets</th></tr></thead>
          <tbody>{[1n, 10n, 50n, 100n, 500n].map((n) => { const p = passPrice(n, 1n); const s = passPrice(n - 1n, 1n); return <tr key={n.toString()}><td className="num">{n.toString()}</td><td className="r num">{amount(p, 18, 6)}</td><td className="r num">{amount((p * 105n) / 100n, 18, 6)}</td><td className="r num">{n === 1n ? 'cannot be sold' : amount((s * 95n) / 100n, 18, 6)}</td></tr> })}</tbody></table>
        <p>Each trade carries 5%: 4% shared equally by the crew’s members at that moment, and 1% to the protocol. New members earn from the next trade on. Leaving or being removed never costs you what you already earned.</p>
        <p>A pass is a key to the log. It gives no ownership, no revenue and no vote. Buying one and selling it straight back loses about 10%.</p>
        <h3>Pledges and rank</h3>
        <p>A member can pledge up to 8 Uniswap positions. The NFT never moves and no approval is needed. A crew’s rank is the ETH and USDG currently inside its pledged positions. Other tokens are not counted, because anyone can make a token and set its price. A position that is sold stops counting at once, and anyone can clear it from the list.</p>
        <h3>The log</h3>
        <p>Members and pass holders can write entries of up to 280 bytes, one every five seconds. Entries are stored in the contract. They are public, permanent, and cannot be edited or removed by anyone.</p>
        <h3>If a crew empties</h3>
        <p>When the last member leaves, the crew has no captain and its 4% is waived. Any pass holder who is not in a crew can take command.</p>

        <h2 id="launch">Launch</h2>
        <p>One transaction creates a coin with a fixed supply and opens a Uniswap v3 pool holding at least 80% of it. The coin has no owner, no mint function, no transfer fee and no blocklist. The opening price is the ratio of the two amounts you seed.</p>
        <p>With the lock on, the launch contract holds the position and has no function that can withdraw it. Trading fees stay claimable by the launcher. With the lock off, the launcher holds the position and can remove the liquidity at any time. The board shows which one it is, read from the contract.</p>
        <p>The board also lists the meme coins OFFORBIT launched on <a href="https://ponsfamily.com" target="_blank" rel="noreferrer">ponsfamily.com</a>. Pons puts the whole supply of each into a Uniswap v4 pool and its locker keeps the position for good. The list comes from the Pons factory’s launch events, and market value and ETH bought in are read from each pool. They trade on Pons, because that pool runs Pons’s own fee contract.</p>

        <h2 id="stats">Statistics</h2>
        <p>Everything on the statistics page comes from the two OFFORBIT contracts: their current state, and the events they have written since the block they were deployed in. Coins launched also counts the ones OFFORBIT launched on Pons. The 24 hour figures count events by block time.</p>
        <p>Pledged liquidity uses the same rule as crew rank, so only ETH and USDG count. Pass volume is what buyers paid and sellers received before the 5%. Ladders and swaps go to Uniswap’s contracts directly, so they cannot be told apart from anyone else’s and are left out.</p>

        <h2 id="risks">Risks</h2>
        <ul>
          <li>A ladder can be worth less than simply holding the two tokens. That is how concentrated liquidity works, and fees may not make up for it.</li>
          <li>When price leaves your range you stop earning and hold only one side, often the one that fell.</li>
          <li>Coins launched here are made by strangers. A locked pool does not make a coin worth anything.</li>
          <li>The crews and launch contracts are covered by unit, invariant and mainnet-fork tests. They have not been audited by an outside firm.</li>
          <li>Tokenised stocks have their own terms and may be restricted where you live.</li>
          <li>OFFORBIT is independent. It is not run by Robinhood or Uniswap, and company logos belong to their owners.</li>
        </ul>

        <h2 id="contracts">Contracts</h2>
        <p>These run the app on Robinhood Chain, chain id 4663. None of them is the $OFFORBIT token.</p>
        <table className="table plain"><tbody>
          <tr><td>OFFORBIT Crews</td><td className="r">{CREWS ? <Addr a={CREWS} name={CREWS} /> : 'Not deployed yet'}</td></tr>
          <tr><td>OFFORBIT Launch</td><td className="r">{DEPLOYMENTS.launch.address ? <Addr a={DEPLOYMENTS.launch.address} name={DEPLOYMENTS.launch.address} /> : 'Not deployed yet'}</td></tr>
          {([['Uniswap v3 positions', ADDR.v3Positions], ['Uniswap v3 router', ADDR.v3Router], ['Uniswap v4 positions', ADDR.v4Positions], ['Uniswap universal router', ADDR.universalRouter], ['USDG', ADDR.usdg], ['WETH', ADDR.weth]] as const).map(([n, a]) => <tr key={a}><td>{n}</td><td className="r"><Addr a={a} name={a} /></td></tr>)}
        </tbody></table>

        <h2 id="token">$OFFORBIT</h2>
        <p>$OFFORBIT launched on <a href={TOKEN_BUY} target="_blank" rel="noreferrer">ponsfamily.com</a> on 27 December 2026. This is its only contract address:</p>
        <TokenBar />
        <p>Any other address using the name is not ours. The token is separate from the two app contracts above, and you do not need it to use anything on this site. Like any coin, it can go to zero.</p>
        <p><Link href="/terminal" className="btn btn-main">Open the terminal</Link></p>
      </article>
    </div>
  )
}
