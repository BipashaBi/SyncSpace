FROM golang:1.26-alpine AS build
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -o /server .

FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --chmod=0644 package.json worker.mjs crdt.mjs ./
COPY --from=build /server ./server
USER node
EXPOSE 8080
CMD ["./server"]
