FROM docker.io/library/node:24-alpine AS build
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
RUN npm test && npm run build && npm prune --omit=dev
FROM docker.io/library/node:24-alpine
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY package.json server.mjs store.mjs ./
COPY src/rules.ts src/
RUN mkdir data && chown node data
USER node
EXPOSE 3000
CMD ["node","server.mjs"]
