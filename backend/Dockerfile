# The API with LibreOffice, which turns uploaded PowerPoints into classroom slides (see src/common/slides.service.ts)
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice-impress fonts-dejavu fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea fonts-noto-core openssl ca-certificates fontconfig \
    && rm -rf /var/lib/apt/lists/*
# The fonts Codiq decks use. A deck with a missing font gets a look-alike, which moves the text around
COPY assets/slide-fonts /usr/share/fonts/truetype/codiq
RUN fc-cache -f
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci && npx prisma generate
COPY . .
RUN npm run build
ENV NODE_ENV=production
# Migrations only apply what is missing, so running them on every start is safe
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main"]
