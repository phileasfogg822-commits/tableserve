FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci || npm install
COPY . .
RUN npm run build
ENV PORT=8110 NODE_ENV=production
EXPOSE 8110
VOLUME ["/app/data"]
CMD ["node", "server/index.js"]
