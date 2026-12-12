# Islet

A gamified productivity and tracking app that shows real-life progress as a world of miniature floating islands. Its first use is tracking job applications.

- Domain language: [`GLOSSARY.md`](GLOSSARY.md)
- Architecture decisions: [`docs/adr/`](docs/adr/)

## Stack

| Area     | Tools                                                                  |
| -------- | ---------------------------------------------------------------------- |
| Backend  | Python 3.13, Django, Django REST Framework, PostgreSQL, uv             |
| Frontend | React, TypeScript, Vite                                                |
| Quality  | Ruff, mypy + django-stubs, pytest-django + pytest-cov, ESLint, Prettier, Vitest |
| Tooling  | Docker Compose, GitHub Actions                                         |

## Project structure

```
.
├── backend/              Django project (managed with uv)
│   ├── config/           Project settings and URL routing
│   └── core/             Cross-cutting endpoints such as the health check
│       └── tests/
├── frontend/             React + TypeScript app (Vite)
│   └── src/
│       ├── api/          API client functions
│       ├── components/   Reusable UI components
│       └── styles/       Design tokens and global styles
├── docs/adr/             Architecture decision records
├── compose.yaml          Local development environment
└── .github/workflows/    CI
```

## Running locally

With Docker:

```sh
docker compose up --build
```

- App: http://localhost:5173. The Vite dev server proxies `/api` to Django, so the browser only ever talks to one origin.
- API: http://localhost:8000/api/health/

Without Docker, you need PostgreSQL running locally with the database, user and password all set to `islet`:

```sh
# backend
cd backend
uv sync
DJANGO_DEBUG=true uv run python manage.py migrate
DJANGO_DEBUG=true uv run python manage.py runserver

# frontend, in a second terminal
cd frontend
npm ci
npm run dev
```

## Configuration

Settings come from environment variables:

| Variable               | Default               | Notes                                     |
| ---------------------- | --------------------- | ----------------------------------------- |
| `DJANGO_DEBUG`         | `false`               | Set to `true` for local development and tests |
| `DJANGO_SECRET_KEY`    | none                  | Required when `DJANGO_DEBUG` isn't `true` |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated                           |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | `islet` |                    |
| `POSTGRES_HOST`, `POSTGRES_PORT` | `localhost`, `5432` |                             |

## Quality checks

CI runs all of these on every pull request and on every push to `main`.

```sh
# backend (needs PostgreSQL: tests never use SQLite)
cd backend
export DJANGO_DEBUG=true
uv run ruff check . && uv run ruff format --check .
uv run mypy .
uv run pytest            # with coverage

# frontend
cd frontend
npm run lint && npm run format:check
npm run typecheck
npm run test:coverage
```

## Testing strategy

Testing is risk-based: test risky logic close to where it lives, test behaviour rather than implementation, and avoid covering the same thing twice.

- **API integration tests** (pytest-django against PostgreSQL): the main way backend behaviour is tested.
- **Backend unit tests**: only for complex domain logic that would be clumsy to test through the API.
- **Vitest** (+ React Testing Library from #9): for meaningful interface behaviour, not markup.
- **Playwright** (from #9): for critical user journeys only.
