# ── F1 Strategy Hub — CTF Challenge ─────────────────────────────────────────
FROM node:20-alpine

# Create app directory
WORKDIR /app

# Install dependencies first (layer cache)
COPY package*.json ./
RUN npm ci --omit=dev

# Copy application source
COPY . .

# Expose the app port
EXPOSE 3000

# Start the server
CMD ["node", "app.js"]
