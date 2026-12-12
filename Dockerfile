# Builds the Laravel Go backend in backend/.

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
RUN mkdir -p storage/logs storage/framework storage/app && rm -f public/hot
ENV SERVER_HOST=0.0.0.0 \
    SERVER_PORT=8000 \
    TRUSTED_PROXIES=*
EXPOSE 8000
CMD ["./app"]
