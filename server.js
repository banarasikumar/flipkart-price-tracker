\
    require('dotenv').config();
    const express = require('express');
    const fetch = require('node-fetch');
    const cheerio = require('cheerio');
    const cors = require('cors');
    const fs = require('fs');
    const path = require('path');
    const { v4: uuidv4 } = require('uuid');
    const puppeteer = require('puppeteer');
    const crypto = require('crypto');

    const app = express();
    app.use(cors());
    app.use(express.json({ limit: '2mb' }));

    // serve frontend static
    const PUBLIC_DIR = path.join(__dirname, 'public');
    if (fs.existsSync(PUBLIC_DIR)) app.use(express.static(PUBLIC_DIR));

    const SESS_DIR = path.join(__dirname, 'sessions');
    if (!fs.existsSync(SESS_DIR)) fs.mkdirSync(SESS_DIR, { recursive: true });

    const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || null;
    if (!ENCRYPTION_KEY) console.warn('ENCRYPTION_KEY not set. Sessions will be stored unencrypted on disk.');

    function encrypt(text) {
      if (!ENCRYPTION_KEY) return text;
      const key = Buffer.from(ENCRYPTION_KEY, 'base64');
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, encrypted]).toString('base64');
    }
    function decrypt(enc) {
      if (!ENCRYPTION_KEY) return enc;
      const buf = Buffer.from(enc, 'base64');
      const iv = buf.slice(0, 12);
      const tag = buf.slice(12, 28);
      const data = buf.slice(28);
      const key = Buffer.from(ENCRYPTION_KEY, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const out = Buffer.concat([decipher.update(data), decipher.final()]);
      return out.toString('utf8');
    }

    function saveSession(token, obj) {
      const file = path.join(SESS_DIR, token + '.json');
      const payload = JSON.stringify(obj, null, 2);
      const toWrite = ENCRYPTION_KEY ? encrypt(payload) : payload;
      fs.writeFileSync(file, toWrite, { mode: 0o600 });
    }
    function loadSession(token) {
      try {
        const file = path.join(SESS_DIR, token + '.json');
        if (!fs.existsSync(file)) return null;
        const raw = fs.readFileSync(file, 'utf8');
        const payload = ENCRYPTION_KEY ? decrypt(raw) : raw;
        return JSON.parse(payload);
      } catch (e) { console.error('loadSession error', e); return null; }
    }
    function deleteSession(token) {
      try { fs.unlinkSync(path.join(SESS_DIR, token + '.json')); } catch (e) {}
    }

    function extractRupeeNumbersFromText(text) {
      const rupeeRegex = /(?:₹|Rs\.?\s?)\s?([0-9,]+(?:\.[0-9]+)?)/g;
      const matches = [];
      let m;
      while ((m = rupeeRegex.exec(text)) !== null) {
        const raw = m[1].replace(/,/g, '');
        const value = parseFloat(raw);
        if (!Number.isNaN(value)) matches.push(value);
      }
      return matches;
    }
    function cleanText(s) { return (s || '').replace(/\s+/g, ' ').replace(String.fromCharCode(160), ' ').trim(); }

    // PUBLIC SCRAPE
    app.post('/api/scrape', async (req, res) => {
      try {
        const { url } = req.body;
        if (!url) return res.status(400).json({ error: 'missing url' });
        if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'invalid url' });

        const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow' });
        if (!r.ok) return res.status(500).json({ error: 'fetch failed', status: r.status });
        const html = await r.text();
        const $ = cheerio.load(html);

        let currentPrice = null, dealPrice = null;
        const jsonLd = [];
        $('script[type=\"application/ld+json\"]').each((i, el) => { try { const txt = $(el).contents().text(); if (txt) jsonLd.push(JSON.parse(txt)); } catch (e){} });
        for (const node of jsonLd.flat(Infinity)) {
          if (!node || typeof node !== 'object') continue;
          if (node.offers && node.offers.price) { currentPrice = parseFloat(String(node.offers.price)); break; }
          if (node.price) { currentPrice = parseFloat(String(node.price)); break; }
        }

        if (!currentPrice) {
          const priceText = cleanText($('div._30jeq3._16Jk6d').first().text() || $('div._30jeq3').first().text() || '');
          const nums = extractRupeeNumbersFromText(priceText);
          if (nums.length) currentPrice = nums[0];
        }

        const allText = cleanText($.root().text());
        const allNums = extractRupeeNumbersFromText(allText);
        if (allNums.length >= 2) {
          const sortedUnique = Array.from(new Set(allNums)).sort((a,b)=>a-b);
          if (sortedUnique.length >= 2) { dealPrice = sortedUnique[0]; if (!currentPrice) currentPrice = sortedUnique[1]; }
          else if (sortedUnique.length === 1) currentPrice = currentPrice || sortedUnique[0];
        } else if (allNums.length === 1) currentPrice = currentPrice || allNums[0];
        if (!currentPrice && allNums.length) currentPrice = allNums[0];

        const title = cleanText($('title').first().text() || $('meta[name=\"title\"]').attr('content') || 'Flipkart product');
        res.json({ title, url, currentPrice: currentPrice===null?null:Number(currentPrice), dealPrice: dealPrice===null?null:Number(dealPrice), foundPrices: allNums, scrapedAt: new Date().toISOString() });
      } catch (err) { console.error('scrape error', err); res.status(500).json({ error: String(err) }); }
    });

    // SAVE SESSION via cookie string (suitable for remote deployment)
    app.post('/api/save-session', (req, res) => {
      try {
        const { cookieString } = req.body;
        if (!cookieString) return res.status(400).json({ error: 'missing cookieString' });
        const sessionToken = uuidv4();
        saveSession(sessionToken, { cookieString, createdAt: new Date().toISOString() });
        res.json({ ok: true, sessionToken });
      } catch (e) { console.error(e); res.status(500).json({ error: String(e) }); }
    });

    // LOGOUT / DELETE SESSION
    app.post('/api/logout', (req, res) => {
      try {
        const { sessionToken } = req.body;
        if (!sessionToken) return res.status(400).json({ error: 'missing sessionToken' });
        deleteSession(sessionToken);
        res.json({ ok: true });
      } catch (e) { console.error(e); res.status(500).json({ error: String(e) }); }
    });

    // SCRAPE LOGGED (uses cookieString or puppeteer fallback)
    app.post('/api/scrape-logged', async (req, res) => {
      try {
        const { url, sessionToken } = req.body;
        if (!url) return res.status(400).json({ error: 'missing url' });
        if (!sessionToken) return res.status(400).json({ error: 'missing sessionToken' });

        const session = loadSession(sessionToken);
        if (!session) return res.status(404).json({ error: 'session not found' });

        let html = null;
        // if cookieString present, try fetch with cookies first
        if (session.cookieString) {
          try {
            const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Cookie': session.cookieString }, redirect: 'follow' });
            if (r.ok) html = await r.text();
          } catch (e) { console.warn('fetch-with-cookie failed', e); }
        }

        let usedPuppeteer = false;
        if (!html) {
          usedPuppeteer = true;
          const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox','--disable-setuid-sandbox'] });
          const page = await browser.newPage();
          await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
          if (session.cookies && Array.isArray(session.cookies)) {
            for (const c of session.cookies) {
              const cookie = Object.assign({}, c);
              if (cookie.expires === -1) delete cookie.expires;
              try { await page.setCookie(cookie); } catch (e) {}
            }
          } else if (session.cookieString) {
            // parse cookieString like "a=1; b=2"
            const parts = session.cookieString.split(';').map(p=>p.trim()).filter(Boolean);
            for (const p of parts) {
              const [name, ...rest] = p.split('=');
              const value = rest.join('=');
              try { await page.setCookie({ name, value, domain: '.flipkart.com' }); } catch(e) {}
            }
          }
          await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 }).catch(()=>{});
          await page.waitForTimeout(1200);
          html = await page.content();
          await browser.close();
        }

        if (!html) return res.status(500).json({ error: 'could not load page' });
        const $ = cheerio.load(html);
        const allText = cleanText($.root().text());
        const allNums = extractRupeeNumbersFromText(allText);
        let loggedPrice = null;
        if (allNums.length >= 1) {
          const sortedUnique = Array.from(new Set(allNums)).sort((a,b)=>a-b);
          loggedPrice = sortedUnique[0];
        }
        const title = cleanText($('title').first().text() || 'Flipkart product');
        res.json({ title, url, loggedPrice: loggedPrice===null?null:Number(loggedPrice), foundPrices: allNums, scrapedAt: new Date().toISOString(), usedPuppeteer });
      } catch (err) {
        console.error('scrape-logged error', err);
        res.status(500).json({ error: String(err) });
      }
    });

    // fallthrough to index.html for SPA if public exists
    app.get('*', (req, res) => {
      const index = path.join(PUBLIC_DIR, 'index.html');
      if (fs.existsSync(index)) return res.sendFile(index);
      res.status(404).send('Not found');
    });

    const PORT = process.env.PORT || 3000;
    app.listen(PORT, () => console.log('Server running on port', PORT));
