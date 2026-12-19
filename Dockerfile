# Image upload server for Cloud Run
FROM node:24-slim

ENV NODE_ENV=production
WORKDIR /app

# Dependencies first, so a code change doesn't reinstall them
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY app ./app

# Run as the image's unprivileged user, not root
USER node

# Cloud Run sets PORT (8080 by default); app/index.js listens on it
EXPOSE 8080
CMD ["node", "app/index.js"]
