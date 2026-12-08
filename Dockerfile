# syntax=docker/dockerfile:1

FROM node:22-slim AS builder
WORKDIR /app

COPY ReLife/package.json ReLife/package-lock.json ./
RUN npm ci

COPY ReLife/app.json ReLife/tsconfig.json ReLife/firebase-applet-config.json ./
COPY ReLife/assets ./assets
COPY ReLife/src ./src

ENV CI=1
ENV EXPO_NO_TELEMETRY=1
RUN npx expo export --platform web

FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY ReLife/package.json ReLife/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY ReLife/server.js ./
COPY ReLife/src/services/gemini-spec.json ./src/services/gemini-spec.json
COPY --from=builder /app/dist ./dist

RUN chown -R node:node /app
USER node

EXPOSE 8080
CMD ["node", "server.js"]
