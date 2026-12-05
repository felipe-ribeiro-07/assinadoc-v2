FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src

RUN mkdir -p /app/storage/uploads /app/storage/signed /app/storage/sessions

ENV NODE_ENV=production
ENV PORT=3001
ENV STORAGE_ROOT=/app/storage

EXPOSE 3001

CMD ["node", "src/server.js"]
