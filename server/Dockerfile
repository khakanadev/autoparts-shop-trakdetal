# Сборка в два этапа: в первом компилируем TypeScript, во втором - только то, что нужно для запуска
FROM node:22-slim AS build
WORKDIR /srv/server
# Сначала зависимости (слой кэшируется, пока не меняется package-lock.json), потом код
COPY server/package.json server/package-lock.json ./
RUN npm ci
COPY server/ ./
COPY db /srv/db
COPY exchange /srv/exchange
RUN npm run build

FROM node:22-slim
WORKDIR /srv/server
ENV NODE_ENV=production DB_DIR=/srv/db
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /srv/server/dist ./dist
COPY db /srv/db
COPY exchange /srv/exchange
EXPOSE 3000
CMD ["node", "dist/server.js"]
