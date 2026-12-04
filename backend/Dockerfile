# Build from the repository root:  docker build -f backend/Dockerfile -t tenderninja-backend .
FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-venv python3-pip ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# gem_bid_reader: reads GeM bid PDFs (EMD, turnover, experience, MSE ...) for /api/tenders/:id/details
COPY gem_bid_reader/requirements-runtime.txt ./gem_bid_reader/requirements-runtime.txt
RUN python3 -m venv /app/gem_bid_reader/.venv \
  && /app/gem_bid_reader/.venv/bin/pip install --no-cache-dir -r /app/gem_bid_reader/requirements-runtime.txt
COPY gem_bid_reader/bid_reader ./gem_bid_reader/bid_reader

# Node.js backend
COPY backend/package*.json ./backend/
RUN cd /app/backend && npm ci
COPY backend ./backend
RUN cd /app/backend && npm run build && npm prune --omit=dev

WORKDIR /app/backend
ENV NODE_ENV=production
ENV BID_READER_DIR=/app/gem_bid_reader
EXPOSE 4000

CMD ["node", "dist/index.js"]
