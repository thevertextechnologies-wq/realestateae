# The WhatsApp server for a host that is always on (Railway, Render, a VPS). The CRM itself runs on Vercel.
# It takes no connections from outside. Give it DATABASE_URL, WHATSAPP_SECRET, OPENROUTER_API_KEY and ELEVENLABS_API_KEY.
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# Only a placeholder for "prisma generate", which does not connect.
RUN DATABASE_URL=postgresql://build@localhost/build DIRECT_URL=postgresql://build@localhost/build npm ci
COPY tsconfig.json ./
COPY src ./src
COPY whatsapp ./whatsapp
RUN chown -R node:node /app
USER node
CMD ["node", "--import", "tsx", "whatsapp/server.ts"]
