# Flipkart Price Tracker - Railway deployment ready

This package contains a simple Node.js + React (Vite) project that scrapes Flipkart product pages for prices and supports an optional logged-in check using saved session cookies or Puppeteer.

## What's included
- `server.js` - Express backend with endpoints:
  - `POST /api/scrape` - public scrape (no login)
  - `POST /api/scrape-logged` - uses saved session (cookies) or Puppeteer to load logged-in content
  - `POST /api/save-session` - save cookieString (if you choose)
  - `POST /api/logout` - remove saved session
  - Interactive local login endpoints are NOT enabled for remote deployments.

- `frontend/` - Vite + React frontend.
- `Dockerfile` - ready for Railway (installs Chromium deps and builds frontend).
- `Procfile` - for platforms that use Procfile.

## Auto-refresh settings
- The frontend is configured to auto-refresh every **60 minutes** by default. You can change this in the app UI.

## Deploying on Railway (quick)
1. Create a new project on Railway and connect your GitHub repo, or use the Railway CLI to deploy from this directory.
2. Railway will build the Dockerfile. Ensure environment variables are set:
   - `ENCRYPTION_KEY` (optional, base64 32 bytes) — used to encrypt saved sessions.
3. Expose port 3000 (the Dockerfile already does).
4. For Puppeteer usage on Railway, the Dockerfile includes common Chromium dependencies. Puppeteer may still need extra tuning; if you hit issues, consider running Puppeteer only locally.

## Important security notes
- Do **not** enable interactive, non-headless login on a remote server. If you need account-specific checks, prefer:
  1) Users paste their session cookie (server saves encrypted), or
  2) Run the app locally.
- Keep `ENCRYPTION_KEY` set in Railway env to secure session files.

## Running locally
1. `npm install`
2. `npm run dev` (dev mode) or `npm start` (production server)
3. Open `http://localhost:3000`

