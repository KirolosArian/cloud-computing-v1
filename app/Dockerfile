FROM node:22-alpine

WORKDIR /app

COPY backend/package*.json ./backend/

WORKDIR /app/backend

RUN npm ci --omit=dev

COPY backend/ ./

COPY frontend/ /app/frontend/

EXPOSE 3000

USER node

CMD ["node", "server.js"]
