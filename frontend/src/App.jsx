import React, { useEffect, useState } from 'react';

function extractFirstUrlFromText(text) {
  if (!text) return null;
  const urlRegex = /(https?:\/\/[^\s]+)/i;
  const m = text.match(urlRegex);
  return m ? m[0].replace(/[()"'<>]/g, '') : null;
}

function prettyINR(n) {
  if (n === null || n === undefined) return '-';
  return '₹' + n.toLocaleString('en-IN');
}

export default function App() {
  const [input, setInput] = useState('');
  const [tracking, setTracking] = useState(() => {
    try { return JSON.parse(localStorage.getItem('tracked') || '[]'); } catch (e) { return []; }
  });
  const [loadingId, setLoadingId] = useState(null);

  // Login/session
  const [sessionToken, setSessionToken] = useState(() => localStorage.getItem('sessionToken') || null);

  // Auto-refresh defaults: enabled with 60 minutes
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(() => JSON.parse(localStorage.getItem('autoRefreshEnabled') || 'true'));
  const [autoRefreshMinutes, setAutoRefreshMinutes] = useState(() => Number(localStorage.getItem('autoRefreshMinutes') || 60));
  const [skipLoggedChecksDuringAuto, setSkipLoggedChecksDuringAuto] = useState(() => JSON.parse(localStorage.getItem('skipLoggedChecksDuringAuto') || 'true'));

  useEffect(() => { localStorage.setItem('tracked', JSON.stringify(tracking)); }, [tracking]);
  useEffect(() => { localStorage.setItem('sessionToken', sessionToken || ''); }, [sessionToken]);
  useEffect(() => { localStorage.setItem('autoRefreshEnabled', JSON.stringify(autoRefreshEnabled)); }, [autoRefreshEnabled]);
  useEffect(() => { localStorage.setItem('autoRefreshMinutes', String(autoRefreshMinutes)); }, [autoRefreshMinutes]);
  useEffect(() => { localStorage.setItem('skipLoggedChecksDuringAuto', JSON.stringify(skipLoggedChecksDuringAuto)); }, [skipLoggedChecksDuringAuto]);

  async function scrapeUrl(url) {
    const res = await fetch('/api/scrape', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
    if (!res.ok) throw new Error('Failed to scrape');
    return res.json();
  }
  async function scrapeLogged(url, token) {
    const res = await fetch('/api/scrape-logged', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, sessionToken: token }) });
    if (!res.ok) return null;
    return res.json();
  }

  async function handleAdd() {
    const url = extractFirstUrlFromText(input.trim());
    if (!url) return alert('No URL found in the pasted text');
    if (tracking.some(t => t.url === url)) { setInput(''); return alert('This product is already in your tracking list'); }
    setLoadingId(url);
    try {
      const data = await scrapeUrl(url);
      const item = {
        id: Date.now().toString(),
        url: data.url,
        title: data.title,
        currentPrice: data.currentPrice,
        dealPrice: data.dealPrice,
        loggedPrice: null,
        lastChecked: data.scrapedAt
      };
      if (sessionToken) {
        try {
          const loggedResp = await scrapeLogged(url, sessionToken);
          if (loggedResp && loggedResp.loggedPrice) item.loggedPrice = loggedResp.loggedPrice;
        } catch (e) { console.warn('logged scrape failed', e); }
      }
      setTracking(prev => [item, ...prev]);
      setInput('');
    } catch (e) {
      alert('Could not fetch product. See console for details');
      console.error(e);
    } finally { setLoadingId(null); }
  }

  async function handleRefresh(id, options = {}) {
    const item = tracking.find(t => t.id === id);
    if (!item) return;
    const { skipLogged = false } = options;
    setLoadingId(id);
    try {
      const data = await scrapeUrl(item.url);
      let loggedPrice = item.loggedPrice || null;
      if (sessionToken && !skipLogged) {
        try {
          const logged = await scrapeLogged(item.url, sessionToken);
          if (logged && typeof logged.loggedPrice !== 'undefined') loggedPrice = logged.loggedPrice;
        } catch (e) { console.warn('logged refresh failed', e); }
      }
      setTracking(prev => prev.map(p => p.id === id ? {
        ...p,
        title: data.title || p.title,
        currentPrice: data.currentPrice,
        dealPrice: data.dealPrice,
        loggedPrice,
        lastChecked: data.scrapedAt
      } : p));
    } catch (e) {
      console.error('Refresh failed', e);
    } finally { setLoadingId(null); }
  }

  function handleRemove(id) { if (!confirm('Remove this product from tracking?')) return; setTracking(prev=>prev.filter(p=>p.id!==id)); }

  // refreshAll with stagger
  async function refreshAll() {
    if (!tracking.length) return;
    for (let i=0;i<tracking.length;i++){
      const item = tracking[i];
      try { await handleRefresh(item.id, { skipLogged: skipLoggedChecksDuringAuto }); } catch (e){ console.warn('auto refresh failed for', item.url, e); }
      await new Promise(r=>setTimeout(r, 1500));
    }
  }

  useEffect(() => {
    if (!autoRefreshEnabled) return;
    const intervalMs = Math.max(1, Number(autoRefreshMinutes)) * 60_000;
    refreshAll().catch(e=>console.warn('initial auto refresh failed', e));
    const id = setInterval(()=>{ refreshAll().catch(e=>console.warn('scheduled auto refresh failed', e)); }, intervalMs);
    return ()=>clearInterval(id);
  }, [autoRefreshEnabled, autoRefreshMinutes, skipLoggedChecksDuringAuto, tracking]);

  // session endpoints (save cookie string)
  async function saveSession(cookieString) {
    try {
      const res = await fetch('/api/save-session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cookieString }) });
      const json = await res.json();
      if (!res.ok) return alert('Could not save session: '+(json.error||'unknown'));
      setSessionToken(json.sessionToken);
      alert('Session saved. Logged checks will use this session.');
      // optionally refresh all
      setTimeout(()=>{ refreshAll(); }, 700);
    } catch (e) { console.error('saveSession failed', e); alert('saveSession failed'); }
  }

  async function removeSession() {
    if (!sessionToken) return;
    await fetch('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionToken })});
    setSessionToken(null);
    localStorage.removeItem('sessionToken');
    alert('Session removed');
  }

  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-2xl font-semibold mb-4">Flipkart Price + WOW DEAL Tracker</h1>

      <div className="bg-white p-4 rounded shadow mb-6">
        <div className="mb-2 text-sm">Auto-refresh settings</div>
        <div className="flex items-center gap-3">
          <label className="text-sm">Auto-refresh</label>
          <input type="checkbox" checked={autoRefreshEnabled} onChange={e=>setAutoRefreshEnabled(e.target.checked)} />
          <label className="text-sm ml-3">Every</label>
          <input type="number" min="1" value={autoRefreshMinutes} onChange={e=>setAutoRefreshMinutes(Number(e.target.value))} className="w-20 ml-2 p-1 border rounded" /> <span className="text-sm">minutes</span>
        </div>
        <div className="mt-2 text-xs">
          <label><input type="checkbox" checked={skipLoggedChecksDuringAuto} onChange={e=>setSkipLoggedChecksDuringAuto(e.target.checked)} /> Skip logged (Puppeteer) checks during auto-refresh (recommended)</label>
        </div>
        <div className="mt-2 text-xs text-slate-500">Recommended: 60 minutes for public checks, 360+ minutes (6h) for logged checks.</div>
      </div>

      <div className="bg-white p-4 rounded shadow mb-6">
        <label className="block text-sm text-slate-600">Paste Flipkart product link or text containing the link</label>
        <textarea value={input} onChange={e=>setInput(e.target.value)} rows={3} className="w-full border rounded p-2 mt-2" placeholder="Paste product share text like: Take a look at this... https://dl.flipkart.com/s/abcd123" />
        <div className="flex gap-2 mt-3">
          <button onClick={handleAdd} disabled={!!loadingId} className="px-4 py-2 bg-blue-600 text-white rounded">{loadingId ? 'Adding...' : 'Add to tracking'}</button>
          <button onClick={()=>{ setInput(''); }} className="px-4 py-2 border rounded">Clear</button>
        </div>
      </div>

      <div className="space-y-4">
        {tracking.length === 0 && <div className="text-slate-600">No products being tracked. Add a product above.</div>}
        {tracking.map(item => (
          <div key={item.id} className="bg-white p-4 rounded shadow flex justify-between items-center">
            <div>
              <div className="font-medium">{item.title}</div>
              <div className="text-sm text-slate-600">{item.url}</div>
              <div className="mt-2 flex gap-4 items-center">
                <div>Price: <span className="font-semibold">{prettyINR(item.currentPrice)}</span></div>
                <div>WOW/Deal: <span className="font-semibold">{prettyINR(item.dealPrice)}</span></div>
                <div>Logged: <span className="font-semibold">{prettyINR(item.loggedPrice)}</span></div>
                <div className="text-xs text-slate-500">Last: {item.lastChecked ? new Date(item.lastChecked).toLocaleString() : '-'}</div>
              </div>
            </div>
            <div className="flex flex-col items-end gap-2">
              <button onClick={()=>handleRefresh(item.id)} className="px-3 py-1 border rounded">{loadingId === item.id ? 'Refreshing...' : 'Refresh'}</button>
              <a href={item.url} target="_blank" rel="noreferrer" className="text-sm text-blue-600">Open</a>
              <button onClick={()=>handleRemove(item.id)} className="text-sm text-red-600">Remove</button>
            </div>
          </div>
        ))}
      </div>

      <footer className="mt-6 text-xs text-slate-500">Note: This scrapes Flipkart pages. Flipkart may block automated requests; this server tries to set a browser-like user-agent but scraping can fail or return incomplete results. Use responsibly.</footer>
    </div>
  );
}
