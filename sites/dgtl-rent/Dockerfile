# Two stages so three.js (the only dependency, and a dev-time one — build.js
# vendors the four files it needs into dist/) never reaches the runtime image.
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY build.js ./
COPY public ./public
RUN node build.js

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080 LEADS_FILE=/data/leads.jsonl
# No package install: serve.js and lib/ are dependency-free by design.
COPY serve.js ./
COPY lib ./lib
COPY --from=build /app/dist ./dist
# The lead file is the only durable state. /data is a named volume in
# docker-compose.yml — without it, every redeploy silently discards the list.
RUN mkdir -p /data && chown -R node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=4s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:8080/api/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
CMD ["node", "serve.js"]
