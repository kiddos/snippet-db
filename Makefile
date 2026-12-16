.PHONY: all build build-web build-go test dev clean

all: build

build: build-web build-go

build-web:
	cd web && npm run build

build-go:
	go build -ldflags="-s -w" -o snippet-db ./cmd/snippet-db

test:
	go test -v ./...

dev:
	go run ./cmd/snippet-db --db ./snippets.db --port 8080

clean:
	rm -f snippet-db
	rm -rf internal/web/dist/*
	touch internal/web/dist/.gitkeep
