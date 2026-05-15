import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ChangeEvent, DashboardData, RunRoundResult } from './api';
import { addWatchedUrl, fetchDashboardData, fetchEventDiff, normalizeBaseUrl, runRound } from './api';
import './styles.css';

const DEFAULT_BACKEND_URL = import.meta.env.VITE_API_BASE_URL || 'https://competitor-pulse.eduardo-lalo1999.workers.dev';
const LS_BASE_URL = 'competitor-pulse.base-url';
const LS_TOKEN = 'competitor-pulse.demo-token';

const emptyData: DashboardData = {
  health: { status: 'unknown' },
  urls: [],
  events: [],
  stats: { total_urls: 0, total_scrapes: 0, total_changes: 0, total_llm_calls: 0 },
};

function App() {
  const [baseUrl, setBaseUrl] = useState(() => localStorage.getItem(LS_BASE_URL) || DEFAULT_BACKEND_URL);
  const [token, setToken] = useState(() => localStorage.getItem(LS_TOKEN) || import.meta.env.VITE_DEMO_TOKEN || '');
  const [data, setData] = useState<DashboardData>(emptyData);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [diffText, setDiffText] = useState<string | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Enter the demo token and connect to the Worker.');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [newUrl, setNewUrl] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [lastRun, setLastRun] = useState<RunRoundResult | null>(null);

  const config = useMemo(() => ({ baseUrl: normalizeBaseUrl(baseUrl), token }), [baseUrl, token]);
  const selectedEvent = useMemo(
    () => data.events.find((event) => event.id === selectedEventId) ?? data.events[0] ?? null,
    [data.events, selectedEventId],
  );

  const loadDashboard = useCallback(async (reason = 'Dashboard refreshed.') => {
    if (!token.trim()) {
      setError('A demo token is required for protected API endpoints.');
      setStatusMessage('Token missing. Health is public, but dashboard data needs X-Auth-Token.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const next = await fetchDashboardData(config);
      setData(next);
      setSelectedEventId((current) => current ?? next.events[0]?.id ?? null);
      setStatusMessage(reason);
      localStorage.setItem(LS_BASE_URL, config.baseUrl);
      localStorage.setItem(LS_TOKEN, token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown API error');
      setStatusMessage('Could not reach the Worker API. Check backend URL, CORS, and token.');
    } finally {
      setLoading(false);
    }
  }, [config, token]);

  useEffect(() => {
    if (!token.trim()) return;
    void loadDashboard('Connected to Worker API.');
    const id = window.setInterval(() => void loadDashboard('Auto-refreshed from Worker.'), 30_000);
    return () => window.clearInterval(id);
  }, [loadDashboard, token]);

  useEffect(() => {
    if (!selectedEvent || !token.trim()) {
      setDiffText(null);
      return;
    }

    let ignore = false;
    setDiffLoading(true);
    setDiffText(null);
    fetchEventDiff(config, selectedEvent)
      .then((text) => {
        if (!ignore) setDiffText(text);
      })
      .catch(() => {
        if (!ignore) setDiffText(null);
      })
      .finally(() => {
        if (!ignore) setDiffLoading(false);
      });

    return () => {
      ignore = true;
    };
  }, [config, selectedEvent, token]);

  async function handleConnect(event: React.FormEvent) {
    event.preventDefault();
    await loadDashboard('Connected to Worker API.');
  }

  async function handleAddUrl(event: React.FormEvent) {
    event.preventDefault();
    if (!newUrl.trim()) return;
    setLoading(true);
    setError(null);
    try {
      await addWatchedUrl(config, { url: newUrl, label: newLabel });
      setNewUrl('');
      setNewLabel('');
      await loadDashboard('URL added. It will be checked on the next run.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add URL');
      setStatusMessage('Add URL failed. Validate HTTPS URL and duplicate status.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRunNow() {
    setRunning(true);
    setError(null);
    try {
      const result = await runRound(config);
      setLastRun(result);
      await loadDashboard(`Manual run complete: ${result.checked} checked, ${result.changed} changed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Manual run failed');
      setStatusMessage('Manual run failed. Backend may be rate-limited or missing upstream tokens.');
    } finally {
      setRunning(false);
    }
  }

  return (
    <main>
      <section className="hero shell">
        <nav className="topbar" aria-label="Project navigation">
          <div className="brand-mark">CP</div>
          <span>Scalers 6 · ITESO</span>
          <span className="topbar-muted">Friday 15 May · 9:50 AM · T216</span>
        </nav>

        <div className="hero-grid">
          <div>
            <div className="eyebrow">Cloudflare Workers · Durable Objects · R2 · AI Gateway</div>
            <h1>CompetitorPulse Lite</h1>
            <p className="hero-copy">
              Presentation-ready control room for monitoring competitor pages, triggering Browser Run scrapes,
              and reviewing AI-generated change summaries without exposing demo secrets.
            </p>
            <div className="team-card">
              <span>Team Scalers 6</span>
              <strong>Carlos Cervantes · Eduardo García · Sebastián García-Moreno</strong>
            </div>
          </div>

          <form className="connection-panel" onSubmit={handleConnect}>
            <label htmlFor="base-url">Backend URL</label>
            <input id="base-url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://competitor-pulse.workers.dev" />
            <label htmlFor="demo-token">Demo token</label>
            <input id="demo-token" value={token} onChange={(event) => setToken(event.target.value)} type="password" placeholder="Stored only in this browser" />
            <button className="primary" type="submit" disabled={loading}>{loading ? 'Connecting…' : 'Connect'}</button>
            <p className="hint">Uses X-Auth-Token from localStorage or VITE_DEMO_TOKEN. Do not commit secrets.</p>
          </form>
        </div>
      </section>

      <section className="shell status-strip" aria-live="polite">
        <div className={`status-dot ${data.health.status === 'ok' ? 'ok' : ''}`} />
        <div>
          <strong>{statusMessage}</strong>
          <span>{config.baseUrl}</span>
        </div>
        {error ? <div className="error-pill">{error}</div> : <div className="success-pill">Worker health: {data.health.status}</div>}
      </section>

      <section className="shell metric-grid" aria-label="Dashboard stats">
        <Metric label="Monitored URLs" value={data.stats.total_urls} />
        <Metric label="Total scrapes" value={data.stats.total_scrapes} />
        <Metric label="Detected changes" value={data.stats.total_changes} />
        <Metric label="LLM summaries" value={data.stats.total_llm_calls ?? 0} />
      </section>

      <section className="shell action-grid">
        <form className="card add-card" onSubmit={handleAddUrl}>
          <div className="section-title">
            <span>Register target</span>
            <small>SSRF-safe HTTPS URLs only</small>
          </div>
          <label htmlFor="new-url">New monitored URL</label>
          <input id="new-url" value={newUrl} onChange={(event) => setNewUrl(event.target.value)} placeholder="https://vercel.com/pricing" />
          <label htmlFor="new-label">Label</label>
          <input id="new-label" value={newLabel} onChange={(event) => setNewLabel(event.target.value)} placeholder="Vercel pricing" />
          <button type="submit" disabled={loading || !token.trim()}>Add URL</button>
        </form>

        <div className="card run-card">
          <div className="section-title">
            <span>Manual Run Now</span>
            <small>Runs the synchronous demo scrape round</small>
          </div>
          <button className="primary large" onClick={handleRunNow} disabled={running || !token.trim()}>{running ? 'Running Browser Run…' : 'Run now'}</button>
          <button className="ghost" onClick={() => void loadDashboard('Dashboard refreshed.')} disabled={loading || !token.trim()}>Refresh</button>
          {lastRun ? <p className="run-result">Manual run complete: {lastRun.checked} checked · {lastRun.changed} changed · {lastRun.unchanged} unchanged</p> : <p className="hint">Polling refreshes every 30 seconds after connect.</p>}
        </div>
      </section>

      <section className="shell dashboard-grid">
        <div className="card">
          <div className="section-title">
            <span>Monitored URLs</span>
            <small>{data.urls.length} configured targets</small>
          </div>
          <div className="url-list">
            {data.urls.length === 0 ? <EmptyState text="No URLs yet. Add a pricing, changelog, or landing page to begin monitoring." /> : data.urls.map((item) => (
              <article className="url-row" key={item.id}>
                <div>
                  <strong>{item.label || hostname(item.url)}</strong>
                  <a href={item.url} target="_blank" rel="noreferrer">{item.url}</a>
                  <p>{item.latest_summary || 'No summary yet. First snapshot will appear after a run.'}</p>
                </div>
                <div className="row-meta">
                  <span className={`pill ${item.status === 'error' ? 'danger' : 'active'}`}>{item.status || 'active'}</span>
                  <small>{formatDate(item.last_scraped_at)}</small>
                </div>
              </article>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="section-title">
            <span>Recent events</span>
            <small>Summary + R2 snapshot evidence</small>
          </div>
          <div className="event-list">
            {data.events.length === 0 ? <EmptyState text="No change events yet. Initial snapshots will create the first evidence records." /> : data.events.map((event) => (
              <button className={`event-row ${selectedEvent?.id === event.id ? 'selected' : ''}`} key={event.id} onClick={() => setSelectedEventId(event.id)}>
                <span>{event.label || hostname(event.url)}</span>
                <strong>{event.summary || 'Change detected.'}</strong>
                <small>{formatDate(event.detected_at)} · {event.diff_size ?? 0} chars diff</small>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="shell card detail-card">
        <div className="section-title">
          <span>Event detail / diff</span>
          <small>{selectedEvent ? selectedEvent.id : 'Select an event'}</small>
        </div>
        {selectedEvent ? (
          <div className="detail-grid">
            <div>
              <h2>{selectedEvent.label || hostname(selectedEvent.url)}</h2>
              <a href={selectedEvent.url} target="_blank" rel="noreferrer">{selectedEvent.url}</a>
              <p className="summary-box">{selectedEvent.summary || 'Change detected. Summary unavailable.'}</p>
              <dl>
                <div><dt>Model</dt><dd>{selectedEvent.model_used || 'summary unavailable'}</dd></div>
                <div><dt>Detected</dt><dd>{formatDate(selectedEvent.detected_at)}</dd></div>
                <div><dt>Diff size</dt><dd>{selectedEvent.diff_size ?? 0} chars</dd></div>
              </dl>
            </div>
            <div className="evidence-box">
              <span>Snapshot evidence</span>
              <code>{selectedEvent.r2_key_prev || 'No previous snapshot (initial capture)'}</code>
              <code>{selectedEvent.r2_key_new || 'No R2 key returned'}</code>
              <pre>{diffLoading ? 'Loading diff endpoint…' : diffText || 'Diff endpoint not available in current Worker build; showing R2 snapshot keys and summary for demo traceability.'}</pre>
            </div>
          </div>
        ) : <EmptyState text="No event selected." />}
      </section>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <article className="metric-card"><span>{label}</span><strong>{value}</strong></article>;
}

function EmptyState({ text }: { text: string }) {
  return <div className="empty-state">{text}</div>;
}

function formatDate(value?: number | null) {
  if (!value) return 'Not run yet';
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function hostname(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export default App;
