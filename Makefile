# Contributor tasks.
#
# Docker is the supported path: it is the only way to get PHP 8.3 with the
# pdo_sqlite/pdo_pgsql extensions, Node and a database without installing any of
# them. Every target below assumes `docker compose up -d` has been run once.

.PHONY: help up down ps logs migrate demo backup restore test test-backend test-frontend e2e fmt fmt-check

help: ## Show this help
	@grep -E '^[a-z-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}'

up: ## Start the stack (db, redis, migrate, api, queue, scheduler, ui)
	docker compose up -d

down: ## Stop the stack (keeps the volumes)
	docker compose down

ps: ## Show the container status
	docker compose ps

logs: ## Follow the API and worker logs
	docker compose logs -f --tail=50 backend queue-worker

migrate: ## Run the pending migrations
	docker compose exec backend php artisan migrate

demo: ## Seed a demo workspace (demo@workless.test / demo-workless)
	docker compose exec backend php artisan workless:demo

backup: ## Dump the database and the APP_KEY it was encrypted with into ./backups
	./scripts/backup.sh

restore: ## Restore a dump: make restore FILE=backups/workless-....dump
	@test -n "$(FILE)" || { echo "usage: make restore FILE=backups/workless-....dump"; exit 1; }
	./scripts/restore.sh "$(FILE)"

test-backend: ## Backend suite
	docker compose exec -T backend php artisan test

test-frontend: ## Types and lint
	cd frontend && npx tsc --noEmit && npm run lint

e2e: ## Browser smoke test (needs a free frontend build directory)
	cd frontend && npm run test:e2e

test: test-backend test-frontend ## What CI runs, minus the image build

fmt: ## Format the PHP code (same tool CI checks)
	docker compose exec -T backend ./vendor/bin/pint

fmt-check: ## Report formatting problems without writing
	docker compose exec -T backend ./vendor/bin/pint --test
