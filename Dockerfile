FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV PORT=3000 DB_PATH=/data/data.sqlite
RUN mkdir -p /data
EXPOSE 3000
CMD ["node", "--experimental-sqlite", "--no-warnings", "src/server.js"]
