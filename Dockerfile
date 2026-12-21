# The Baize table server, with the game page, for Google Cloud Run (or any container host).
# Built and deployed by "Deploy the table server to Cloud Run" (.github/workflows/cloudrun.yml).
# Build the page and the server first, then the image:
#   npm ci && npm run build && npm run server:build
#   docker build -t baize . && docker run -p 8080:8080 baize
# Cloud Run names the port in PORT. BAIZE_REST_MINUTES closes a table's live link after
# that long with no play, so a forgotten tab doesn't keep the server billed.

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY server-dist/baize-server.mjs ./baize-server.mjs
COPY dist ./public
ARG VERSION=dev
RUN echo "$VERSION" > VERSION
USER node
EXPOSE 8080
CMD ["node", "baize-server.mjs", "--static", "public"]
