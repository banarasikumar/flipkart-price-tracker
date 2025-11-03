FROM node:18-slim

# install dependencies required by puppeteer/chromium
RUN apt-get update && apt-get install -y         ca-certificates         fonts-liberation         libasound2         libatk1.0-0         libatk-bridge2.0-0         libc6         libcairo2         libdbus-1-3         libexpat1         libfontconfig1         libgcc1         libgdk-pixbuf2.0-0         libglib2.0-0         libgtk-3-0         libnspr4         libnss3         libx11-6         libx11-xcb1         libxcb1         libxcomposite1         libxcursor1         libxdamage1         libxext6         libxfixes3         libxi6         libxrandr2         libxrender1         libxss1         libxtst6         lsb-release         wget         unzip         && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json* ./
COPY server.js .
COPY frontend ./frontend

# install server deps
RUN npm install --no-audit --no-fund

# build frontend
RUN cd frontend && npm install --no-audit --no-fund && npm run build

# copy built frontend to public folder
RUN mkdir -p public && cp -r frontend/dist/* public/ || true

EXPOSE 3000
ENV NODE_ENV=production
CMD ["node","server.js"]
