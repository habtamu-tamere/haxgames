import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, type DepositInstructions, type DrawResult, type ManualDeposit, type Round, type WalletResponse } from './api';

type Tab = 'games' | 'wallet' | 'history' | 'admin';
type Game = Round['game'];

const gameMeta: Record<Game, { title: string; subtitle: string; icon: string; range: number; count: number }> = {
  lottery: { title: 'Lucky 5', subtitle: 'Pick 5 numbers · 1–35', icon: '✳', range: 35, count: 5 },
  bingo: { title: 'Bingo', subtitle: 'A new card, every round', icon: '▦', range: 0, count: 0 },
  keno: { title: 'Keno', subtitle: 'Pick up to 10 · 1–80', icon: '◉', range: 80, count: 10 }
};

function birr(santim: string | number): string {
  const value = typeof santim === 'string' ? BigInt(santim) : BigInt(santim);
  return `${value / 100n}.${String(value % 100n).padStart(2, '0')} ETB`;
}

function amountToSantim(value: string): number {
  const match = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) throw new Error('Enter a valid ETB amount with up to 2 decimal places.');
  const amount = BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Amount is too large.');
  return Number(amount);
}

function santimToInput(value: string): string {
  const amount = BigInt(value);
  return `${amount / 100n}.${String(amount % 100n).padStart(2, '0')}`;
}

function App() {
  const [tab, setTab] = useState<Tab>('games');
  const [game, setGame] = useState<Game>('lottery');
  const [rounds, setRounds] = useState<Round[]>([]);
  const [results, setResults] = useState<DrawResult[]>([]);
  const [wallet, setWallet] = useState<WalletResponse | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [depositAmount, setDepositAmount] = useState('100');
  const [depositMethod, setDepositMethod] = useState<'telebirr' | 'cbe'>('telebirr');
  const [activeDeposit, setActiveDeposit] = useState<DepositInstructions | null>(null);
  const [depositReceipt, setDepositReceipt] = useState('');
  const [depositReceiptUrl, setDepositReceiptUrl] = useState('');
  const [deposits, setDeposits] = useState<ManualDeposit[]>([]);
  const [withdrawAmount, setWithdrawAmount] = useState('100');
  const [destination, setDestination] = useState('');
  const [userName, setUserName] = useState('Player');
  const [dailyLimitSantim, setDailyLimitSantim] = useState('100000');
  const [isAdmin, setIsAdmin] = useState(false);
  const [bingoCard, setBingoCard] = useState<number[][] | null>(null);
  const [withdrawals, setWithdrawals] = useState<Array<{ id: string; userId: string; amountSantim: string; destination: string; status: string; createdAt: string }>>([]);
  const [adminDeposits, setAdminDeposits] = useState<Array<ManualDeposit & { userId: string; receiptText: string | null; receiptUrl: string | null; reviewedBy: string | null }>>([]);
  const [roundPrice, setRoundPrice] = useState('10');
  const [roundClose, setRoundClose] = useState('');

  const activeRounds = useMemo(() => rounds.filter((round) => round.game === game), [rounds, game]);
  const currentRound = activeRounds.find((round) => round.state === 'open');

  async function refresh(): Promise<void> {
    const [nextRounds, nextWallet, profile, nextResults, nextDeposits] = await Promise.all([
      api<Round[]>('/api/games/rounds'),
      api<WalletResponse>('/api/wallet'),
      api<{ firstName: string; isAdmin: boolean; dailyLimitSantim: string }>('/api/me'),
      api<DrawResult[]>('/api/games/results'),
      api<ManualDeposit[]>('/api/deposits')
    ]);
    setRounds(nextRounds);
    setWallet(nextWallet);
    setResults(nextResults);
    setDeposits(nextDeposits);
    const resumeDeposit = nextDeposits.find((deposit) => deposit.status === 'awaiting_receipt' && Date.parse(deposit.expiresAt) > Date.now());
    if (resumeDeposit?.destination) setActiveDeposit(resumeDeposit as DepositInstructions);
    else setActiveDeposit((current) => current && Date.parse(current.expiresAt) > Date.now() ? current : null);
    setUserName(profile.firstName);
    setIsAdmin(profile.isAdmin);
    setDailyLimitSantim(profile.dailyLimitSantim);
  }

  useEffect(() => {
    refresh().catch((error: unknown) => setMessage(error instanceof Error ? error.message : 'Unable to load your account.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => setSelected([]), [game]);

  function toggleNumber(number: number): void {
    setSelected((current) => current.includes(number)
      ? current.filter((value) => value !== number)
      : current.length < gameMeta[game].count ? [...current, number].sort((a, b) => a - b) : current);
  }

  async function buyEntry(): Promise<void> {
    if (!currentRound) return;
    if (game === 'lottery' && selected.length !== gameMeta[game].count || game === 'keno' && selected.length === 0) {
      setMessage(game === 'lottery' ? 'Choose 5 numbers to continue.' : 'Choose at least one number to continue.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const result = await api<{ card?: number[][] }>('/api/games/rounds/' + currentRound.id + '/entries', {
        method: 'POST',
        body: JSON.stringify({ selections: selected })
      });
      setMessage(result.card ? 'Bingo card reserved. Good luck!' : 'Entry confirmed. Good luck!');
      setBingoCard(result.card ?? null);
      setSelected([]);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not purchase entry.');
    } finally { setBusy(false); }
  }

  async function beginDeposit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const amountSantim = amountToSantim(depositAmount);
      if (amountSantim < 5000) throw new Error('Minimum deposit is 50 ETB.');
      const result = await api<DepositInstructions>('/api/deposits', {
        method: 'POST',
        body: JSON.stringify({ amountSantim, method: depositMethod })
      });
      setActiveDeposit(result);
      setDepositReceipt('');
      setDepositReceiptUrl('');
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not start deposit request.');
    } finally { setBusy(false); }
  }

  async function submitDepositReceipt(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!activeDeposit) return;
    setBusy(true);
    setMessage('');
    try {
      await api(`/api/deposits/${activeDeposit.id}/receipt`, {
        method: 'POST',
        body: JSON.stringify({
          receiptText: depositReceipt,
          ...(depositReceiptUrl.trim() ? { receiptUrl: depositReceiptUrl.trim() } : {})
        })
      });
      setMessage('Receipt submitted. Your deposit is pending admin verification; your balance will update after approval.');
      setActiveDeposit(null);
      setDepositReceipt('');
      setDepositReceiptUrl('');
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not submit receipt.');
      await refresh();
    } finally { setBusy(false); }
  }

  async function withdraw(): Promise<void> {
    setBusy(true);
    setMessage('');
    try {
      const amountSantim = amountToSantim(withdrawAmount);
      if (amountSantim < 1000) throw new Error('Withdrawal minimum is 10 ETB.');
      await api('/api/withdrawals', { method: 'POST', body: JSON.stringify({ amountSantim, destination }) });
      setMessage('Withdrawal request submitted for manual review.');
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not request withdrawal.');
    } finally { setBusy(false); }
  }

  async function loadAdmin(): Promise<void> {
    try {
      const [nextWithdrawals, nextDeposits] = await Promise.all([
        api<typeof withdrawals>('/api/admin/withdrawals'),
        api<typeof adminDeposits>('/api/admin/deposits')
      ]);
      setWithdrawals(nextWithdrawals);
      setAdminDeposits(nextDeposits);
    }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Could not load admin data.'); }
  }

  async function createAdminRound(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    try {
      const opensAt = new Date();
      const closesAt = new Date(roundClose);
      if (!Number.isFinite(closesAt.getTime()) || closesAt <= opensAt) throw new Error('Choose a future close time.');
      const drawAt = new Date(closesAt.getTime() + 60000);
      await api('/api/admin/games/rounds', {
        method: 'POST',
        body: JSON.stringify({ game, ticketPriceSantim: amountToSantim(roundPrice), opensAt: opensAt.toISOString(), closesAt: closesAt.toISOString(), drawAt: drawAt.toISOString() })
      });
      setMessage(`${gameMeta[game].title} round created.`);
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not create round.'); }
    finally { setBusy(false); }
  }

  async function processWithdrawal(id: string, status: 'approved' | 'rejected' | 'paid'): Promise<void> {
    try {
      await api(`/api/admin/withdrawals/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      await loadAdmin();
      setMessage(`Withdrawal ${status}.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not update withdrawal.'); }
  }

  async function reviewDeposit(id: string, status: 'approved' | 'rejected'): Promise<void> {
    try {
      await api(`/api/admin/deposits/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      await loadAdmin();
      await refresh();
      setMessage(status === 'approved' ? 'Deposit verified and wallet credited.' : 'Deposit rejected; wallet was not credited.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not review deposit.'); }
  }

  useEffect(() => {
    if (tab === 'admin' && isAdmin) void loadAdmin();
  }, [tab, isAdmin]);

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="LuckyDraw home"><span className="brand-mark">L</span><span>lucky<span className="brand-light">draw</span></span></a>
        <div className="profile-chip"><span className="online-dot" />{userName}</div>
      </header>

      <section className="welcome">
        <div>
          <p className="eyebrow">YOUR NEXT MOMENT</p>
          <h1>Small picks.<br /><span>Big possibilities.</span></h1>
          <p className="welcome-copy">Your games, your pace. Play thoughtfully.</p>
        </div>
        <div className="balance-card">
          <div className="balance-label"><span>◈</span> WALLET BALANCE</div>
          <strong>{wallet ? birr(wallet.balanceSantim) : '—'}</strong>
          <button className="link-button" onClick={() => setTab('wallet')}>Manage wallet <span>↗</span></button>
        </div>
      </section>

      <nav className="tabbar" aria-label="Main navigation">
        {(['games', 'wallet', 'history', ...(isAdmin ? ['admin' as const] : [])] as const).map((value) => (
          <button key={value} className={tab === value ? 'tab active' : 'tab'} onClick={() => setTab(value)}>
            {value === 'games' ? '◈' : value === 'wallet' ? '▤' : value === 'history' ? '◷' : '⌘'} {value[0]!.toUpperCase() + value.slice(1)}
          </button>
        ))}
      </nav>

      {message && <div className="notice" role="status"><span>✦</span>{message}<button aria-label="Dismiss" onClick={() => setMessage('')}>×</button></div>}
      {loading ? <div className="loading">Loading your game space<span> · · ·</span></div> : null}
      {!loading && !window.Telegram?.WebApp?.initData && <div className="notice info">Open LuckyDraw inside Telegram to sign in securely. Browser sessions are not supported.</div>}

      {!loading && tab === 'games' && (
        <section className="content-grid">
          <div className="game-column">
            <div className="section-heading"><div><p className="eyebrow">CHOOSE YOUR GAME</p><h2>Find your kind of fun</h2></div><span className="round-count">{activeRounds.length} ROUNDS</span></div>
            <div className="game-tabs">
              {(Object.keys(gameMeta) as Game[]).map((key) => (
                <button key={key} className={game === key ? 'game-tab selected' : 'game-tab'} onClick={() => setGame(key)}>
                  <span>{gameMeta[key].icon}</span><b>{gameMeta[key].title}</b><small>{gameMeta[key].subtitle}</small>
                </button>
              ))}
            </div>

            {currentRound ? (
              <article className="round-card">
                <div className="round-top"><div><span className="live-pill"><i /> OPEN NOW</span><span className="round-id">ROUND #{currentRound.id.slice(-6).toUpperCase()}</span></div><div className="ticket-price">{birr(currentRound.ticketPriceSantim)}<small> per entry</small></div></div>
                <h3>{gameMeta[game].title} round is open</h3>
                <p className="muted">Closes {new Date(currentRound.closesAt).toLocaleString()}</p>
                <div className="commitment"><span>FAIR DRAW COMMITMENT</span><code>{currentRound.seedCommitment.slice(0, 24)}…</code></div>
                {game === 'bingo' ? <div className="bingo-preview" aria-hidden="true">{Array.from({ length: 25 }, (_, index) => <span key={index} className={index === 12 ? 'free' : ''}>{index === 12 ? 'FREE' : '·'}</span>)}</div> :
                  <><div className="selection-label"><span>SELECT YOUR NUMBERS</span><small>{selected.length} / {gameMeta[game].count} selected</small></div>
                    <div className="number-grid">{Array.from({ length: gameMeta[game].range }, (_, index) => index + 1).map((number) =>
                      <button key={number} className={selected.includes(number) ? 'number selected' : 'number'} onClick={() => toggleNumber(number)}>{number}</button>)}</div></>}
                {bingoCard && game === 'bingo' && <div className="bingo-preview user-card">{bingoCard.flat().map((number, index) => <span key={index} className={number === 0 ? 'free' : ''}>{number === 0 ? 'FREE' : number}</span>)}</div>}
                <button className="primary-button wide" disabled={busy || game === 'lottery' && selected.length !== 5 || game === 'keno' && selected.length === 0} onClick={() => void buyEntry()}>
                  {busy ? 'Please wait…' : `Enter for ${birr(currentRound.ticketPriceSantim)} →`}
                </button>
              </article>
            ) : <div className="empty-card"><span className="empty-icon">◷</span><h3>No open rounds just yet</h3><p>Check back soon for the next draw.</p></div>}
            <p className="fine-print">Games are for entertainment. Set a limit, take breaks, and never play with money you can’t afford to lose.</p>
          </div>

          <aside className="side-column">
            <section className="side-card next-card"><p className="eyebrow">UP NEXT</p><h3>Round schedule</h3>
              {activeRounds.length === 0 ? <p className="muted">Upcoming rounds will appear here.</p> : activeRounds.slice(0, 4).map((round) =>
                <div className="schedule-row" key={round.id}><span className="schedule-dot" /><div><b>{round.state === 'open' ? 'Open for entries' : 'Scheduled'}</b><small>{new Date(round.opensAt).toLocaleString()}</small></div></div>)}
            </section>
            <section className="side-card responsible"><div className="responsible-icon">♡</div><div><h3>Play at your pace</h3><p>You can set a daily spend limit from your wallet at any time.</p><button className="text-button" onClick={() => setTab('wallet')}>Set a limit <span>→</span></button></div></section>
            <section className="side-card result-card"><p className="eyebrow">RECENT DRAWS</p><h3>Published results</h3>{results.filter((result) => result.game === game).length === 0 ? <p className="muted">Results will appear after the first draw.</p> : results.filter((result) => result.game === game).slice(0, 3).map((result) => <div className="draw-result" key={result.roundId}><div className="draw-result-top"><b>{gameMeta[result.game].title}</b><small>{new Date(result.drawAt).toLocaleDateString()}</small></div><div className="draw-numbers">{result.numbers.map((number, index) => <span key={`${number}-${index}`}>{number}</span>)}</div><details><summary>Verify published seed</summary><small>Pool: <code>{birr(result.poolSantim)}</code></small><small>Commitment (SHA-256): <code>{result.seedCommitment}</code></small><small>Revealed seed: <code>{result.seedReveal}</code></small></details></div>)}</section>
          </aside>
        </section>
      )}

      {!loading && tab === 'wallet' && <section className="wallet-layout">
        <div className="wallet-main">
          <p className="eyebrow">YOUR FUNDS</p><h2>Wallet</h2>
          <section className="wallet-balance"><span>AVAILABLE BALANCE</span><strong>{wallet ? birr(wallet.balanceSantim) : '—'}</strong><small>Amounts are held in Ethiopian Birr (ETB).</small></section>
          <div className="wallet-forms">
            {!activeDeposit ? <form className="form-card" onSubmit={(event) => void beginDeposit(event)}>
              <p className="eyebrow">ADD FUNDS</p><h3>Deposit by bank transfer</h3>
              <label>Amount (ETB)<input inputMode="decimal" type="number" min="50" step="0.01" value={depositAmount} onChange={(event) => setDepositAmount(event.target.value)} required /></label>
              <label>Choose transfer method<select value={depositMethod} onChange={(event) => setDepositMethod(event.target.value as 'telebirr' | 'cbe')}>
                <option value="telebirr">Telebirr</option><option value="cbe">Commercial Bank of Ethiopia (CBE)</option>
              </select></label>
              <button className="primary-button" disabled={busy}>Start deposit request →</button>
              <small>Minimum deposit: 50 ETB. After you transfer, submit the SMS/receipt within 10 minutes. Wallet credit requires admin verification.</small>
            </form> : <section className="form-card deposit-instructions">
              <div className="deposit-step-heading"><span className="deposit-step">1</span><div><p className="eyebrow">DEPOSIT REQUEST STARTED</p><h3>Send your transfer</h3></div></div>
              <p className="deposit-amount">{birr(activeDeposit.amountSantim)}</p>
              <div className="deposit-destination"><small>SEND VIA {activeDeposit.method === 'telebirr' ? 'TELEBIRR' : 'CBE'}</small><strong>{activeDeposit.destination}</strong><button type="button" onClick={() => { void navigator.clipboard?.writeText(activeDeposit.destination); setMessage('Account number copied.'); }}>Copy number</button></div>
              <p className="deposit-warning">Send the exact amount to this account. This request expires in <DepositCountdown expiresAt={activeDeposit.expiresAt} onExpire={() => { setActiveDeposit(null); setMessage('Deposit request expired. Start a new request to try again.'); }} />.</p>
              <form className="receipt-form" onSubmit={(event) => void submitDepositReceipt(event)}>
                <div className="deposit-step-heading"><span className="deposit-step">2</span><div><p className="eyebrow">SUBMIT WITHIN 10 MINUTES</p><h3>Paste your transfer proof</h3></div></div>
                <label>Telebirr SMS or CBE receipt text<textarea value={depositReceipt} onChange={(event) => setDepositReceipt(event.target.value)} minLength={8} maxLength={4000} rows={5} placeholder="Paste the full confirmation SMS or receipt details…" required /></label>
                <label>Receipt link (optional)<input type="url" inputMode="url" value={depositReceiptUrl} onChange={(event) => setDepositReceiptUrl(event.target.value)} placeholder="https://…" /></label>
                <button className="primary-button" disabled={busy}>Submit receipt for review</button>
                <small>Submitting proof does not credit your wallet automatically. An admin checks the transfer first.</small>
              </form>
              <button type="button" className="cancel-deposit" onClick={() => setActiveDeposit(null)}>Cancel this request</button>
            </section>}
            <form className="form-card" onSubmit={(event) => { event.preventDefault(); void withdraw(); }}><p className="eyebrow">CASH OUT</p><h3>Request withdrawal</h3><label>Amount (ETB)<input inputMode="decimal" type="number" min="10" step="0.01" value={withdrawAmount} onChange={(event) => setWithdrawAmount(event.target.value)} required /></label><label>Bank / mobile money account<input value={destination} onChange={(event) => setDestination(event.target.value)} minLength={5} maxLength={100} required /></label><button className="secondary-button" disabled={busy}>Request manual review</button><small>Withdrawals are reviewed and paid manually by the operator.</small></form>
          </div>
          <section className="history-card deposit-history"><p className="eyebrow">DEPOSIT ACTIVITY</p><h3>Your deposit requests</h3>{deposits.length === 0 ? <p className="muted">No deposit requests yet.</p> : deposits.map((deposit) => <div className="transaction-row" key={deposit.id}><div><b>{birr(deposit.amountSantim)} · {deposit.method === 'telebirr' ? 'Telebirr' : 'CBE'}</b><small>{deposit.createdAt ? new Date(deposit.createdAt).toLocaleString() : ''}</small></div><span className={`deposit-status ${deposit.status}`}>{deposit.status.replaceAll('_', ' ')}</span></div>)}</section>
        </div>
        <aside className="side-card"><p className="eyebrow">RESPONSIBLE PLAY</p><h3>Set your daily limit</h3><p className="muted">A limit helps you decide ahead of time how much to spend on entries each day.</p><LimitForm dailyLimitSantim={dailyLimitSantim} onSaved={setMessage} /></aside>
      </section>}

      {!loading && tab === 'history' && <section className="history-card"><p className="eyebrow">AUDITABLE WALLET ACTIVITY</p><h2>Recent transactions</h2>{!wallet?.transactions.length ? <p className="muted">Your wallet transactions will show up here.</p> : wallet.transactions.map((transaction) => <div className="transaction-row" key={transaction.id}><div><b>{transaction.kind.replaceAll('_', ' ')}</b><small>{new Date(transaction.createdAt).toLocaleString()}</small></div><strong className={transaction.amountSantim.startsWith('-') ? 'negative' : 'positive'}>{transaction.amountSantim.startsWith('-') ? '−' : '+'}{birr(transaction.amountSantim.replace('-', ''))}</strong></div>)}</section>}

      {!loading && tab === 'admin' && isAdmin && <section className="admin-layout">
        <form className="form-card admin-form" onSubmit={(event) => void createAdminRound(event)}><p className="eyebrow">ROUND MANAGEMENT</p><h3>Create a game round</h3><label>Game<select value={game} onChange={(event) => setGame(event.target.value as Game)}><option value="lottery">Lucky 5</option><option value="bingo">Bingo</option><option value="keno">Keno</option></select></label><label>Entry price (ETB)<input type="number" min="0.01" step="0.01" value={roundPrice} onChange={(event) => setRoundPrice(event.target.value)} required /></label><label>Entries close at<input type="datetime-local" value={roundClose} onChange={(event) => setRoundClose(event.target.value)} required /></label><button className="primary-button" disabled={busy}>Create round</button></form>
        <div className="admin-panels"><section className="history-card"><p className="eyebrow">DEPOSIT VERIFICATION</p><h2>Receipt requests</h2>{adminDeposits.filter((item) => item.status === 'pending_review').length === 0 ? <p className="muted">No receipts awaiting review.</p> : adminDeposits.filter((item) => item.status === 'pending_review').map((item) => <article className="admin-deposit" key={item.id}><div className="transaction-row"><div><b>{birr(item.amountSantim)} · {item.method === 'telebirr' ? 'Telebirr' : 'CBE'}</b><small>User {item.userId} · {item.submittedAt ? new Date(item.submittedAt).toLocaleString() : ''}</small></div></div><pre>{item.receiptText}</pre>{item.receiptUrl && <a href={item.receiptUrl} target="_blank" rel="noreferrer noopener">Open receipt link ↗</a>}<div className="actions"><button onClick={() => void reviewDeposit(item.id, 'approved')}>Verify & credit wallet</button><button onClick={() => void reviewDeposit(item.id, 'rejected')}>Reject</button></div></article>)}</section>
          <section className="history-card"><p className="eyebrow">PAYOUT OPERATIONS</p><h2>Withdrawal requests</h2>{withdrawals.length === 0 ? <p className="muted">No withdrawals awaiting review.</p> : withdrawals.map((item) => <div className="transaction-row withdrawal-row" key={item.id}><div><b>{birr(item.amountSantim)} · {item.status}</b><small>{item.destination} · {new Date(item.createdAt).toLocaleString()}</small></div>{item.status === 'requested' && <div className="actions"><button onClick={() => void processWithdrawal(item.id, 'approved')}>Approve</button><button onClick={() => void processWithdrawal(item.id, 'rejected')}>Reject</button></div>}{item.status === 'approved' && <button onClick={() => void processWithdrawal(item.id, 'paid')}>Mark paid</button>}</div>)}</section></div>
      </section>}

      <footer><span>LUCKYDRAW <i>•</i> PLAY THOUGHTFULLY</span><span>Fairness commitment published before each draw</span></footer>
    </main>
  );
}

function DepositCountdown({ expiresAt, onExpire }: { expiresAt: string; onExpire: () => void }) {
  const [remainingMs, setRemainingMs] = useState(() => Math.max(0, Date.parse(expiresAt) - Date.now()));
  useEffect(() => {
    const update = (): void => setRemainingMs(Math.max(0, Date.parse(expiresAt) - Date.now()));
    const timer = window.setInterval(update, 1000);
    update();
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  useEffect(() => {
    if (remainingMs === 0) onExpire();
  }, [remainingMs, onExpire]);
  const totalSeconds = Math.ceil(remainingMs / 1000);
  return <strong className="countdown">{Math.floor(totalSeconds / 60)}:{String(totalSeconds % 60).padStart(2, '0')}</strong>;
}

function LimitForm({ dailyLimitSantim, onSaved }: { dailyLimitSantim: string; onSaved: (message: string) => void }) {
  const [limit, setLimit] = useState(() => santimToInput(dailyLimitSantim));
  const [busy, setBusy] = useState(false);
  useEffect(() => setLimit(santimToInput(dailyLimitSantim)), [dailyLimitSantim]);
  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    try {
      const amount = amountToSantim(limit);
      if (amount < 1000) throw new Error('Limit must be at least 10 ETB.');
      await api('/api/me/responsible-gaming-limit', { method: 'PATCH', body: JSON.stringify({ dailyLimitSantim: amount }) });
      onSaved('Your daily entry limit was updated.');
    } catch (error) { onSaved(error instanceof Error ? error.message : 'Unable to update limit.'); }
    finally { setBusy(false); }
  }
  return <form className="limit-form" onSubmit={(event) => void save(event)}><label>Daily limit (ETB)<input type="number" min="10" step="0.01" value={limit} onChange={(event) => setLimit(event.target.value)} /></label><button className="secondary-button" disabled={busy}>{busy ? 'Saving…' : 'Save limit'}</button></form>;
}

export default App;
