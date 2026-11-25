# Imagen para Fly.io: Next.js (modo producción) + SQLite en un volumen persistente (/data).
FROM node:20-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 TZ=America/Bogota

# Herramientas para compilar better-sqlite3 si no hay binario precompilado.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --include=dev

COPY . .
# La compilación puede abrir la base: se usa una temporal que no llega a la imagen final.
RUN mkdir -p /tmp/build && DATABASE_PATH=/tmp/build/ahorro.db npm run build && rm -rf /tmp/build

ENV DATABASE_PATH=/data/ahorro.db BACKUP_DIR=/data/respaldos PORT=3000 HOSTNAME=0.0.0.0
EXPOSE 3000
CMD ["npm", "start"]
