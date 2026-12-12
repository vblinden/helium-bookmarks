# Self-hosting image for the Helium Bookmarks sync server.
# Build from the repository root: docker build -f selfhost/Dockerfile .
# (compose.yaml does this for you.)

FROM node:24-alpine AS assets
WORKDIR /src
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY backend/ ./
RUN npm run build

FROM golang:1.27-alpine AS build
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 go build -o /out/app .

FROM alpine:3
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /srv
COPY --from=build /out/app ./app
COPY backend/public ./public
COPY --from=assets /src/public/build ./public/build
COPY selfhost/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN mkdir -p storage/logs storage/framework storage/app && rm -f public/hot \
 && chmod +x /usr/local/bin/entrypoint.sh
ENV SERVER_HOST=0.0.0.0 \
    SERVER_PORT=8000 \
    APP_NAME="Helium Bookmarks Sync" \
    APP_ENV=production \
    APP_DEBUG=false \
    DATABASE_URL=sqlite:storage/database.sqlite
EXPOSE 8000
ENTRYPOINT ["entrypoint.sh"]
CMD ["./app"]
