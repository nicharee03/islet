# Islet

A gamified productivity and tracking app that shows real-life progress as a world of miniature floating islands. Its first use is tracking job applications.

- Architecture: [`docs/architecture.md`](docs/architecture.md)
- Domain language: [`GLOSSARY.md`](GLOSSARY.md)
- Architecture decisions: [`docs/adr/`](docs/adr/)

## Stack

| Area     | Tools                                                                  |
| -------- | ---------------------------------------------------------------------- |
| Backend  | Python 3.13, Django, Django REST Framework, PostgreSQL, uv             |
| Frontend | React, TypeScript, Vite                                                |
| Quality  | Ruff, mypy + django-stubs, pytest-django + pytest-cov, ESLint, Prettier, Vitest + React Testing Library, Playwright |
| API      | drf-spectacular (OpenAPI + Swagger UI), openapi-typescript             |
| Tooling  | Docker Compose, GitHub Actions                                         |

## Project structure

A full-stack monorepo with a modular monolith backend. See [`docs/architecture.md`](docs/architecture.md) for the structure and principles.

```
apps/api/    Django + DRF backend (uv)
apps/web/    React + TypeScript frontend (Vite)
e2e/         Playwright end-to-end journeys (both apps)
docs/        Architecture and ADRs
compose.yaml Local development environment
```

## Running locally

With Docker:

```sh
docker compose up --build
```

- App: http://localhost:5173. The Vite dev server proxies `/api` to Django, so the browser only ever talks to one origin.
- API: http://localhost:8000/api/health/
- API docs (Swagger UI, development only without a staff sign-in): http://localhost:5173/api/docs/
- Emails, such as password reset links, are printed to the API's console: `docker compose logs api`.

#9 replaced Django's built-in user model with `accounts.User`. A database created before that can't be migrated: delete it with `docker compose down -v`.

Without Docker, you need PostgreSQL running locally with the database, user and password all set to `islet`:

```sh
# API
cd apps/api
uv sync
DJANGO_DEBUG=true uv run python manage.py migrate
DJANGO_DEBUG=true uv run python manage.py runserver

# web, in a second terminal
cd apps/web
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
| `DATABASE_URL` | empty | Managed PostgreSQL's URL, e.g. `postgres://user:pass@host:5432/db?sslmode=require`. Wins over the `POSTGRES_*` variables |
| `DJANGO_CSRF_TRUSTED_ORIGINS` | empty | Comma-separated, e.g. `https://islet.example.com` |
| `PORT`, `WEB_CONCURRENCY` | `8000`, `2` | Production image: the port gunicorn listens on, and its worker count |
| `DJANGO_EMAIL_BACKEND` | console backend       | Production sets SMTP (#10)                |
| `DJANGO_DEFAULT_FROM_EMAIL` | `Islet <noreply@localhost>` |                     |
| `DJANGO_AUTH_THROTTLE_RATE` | `20/min`         | Per-IP limit on sign-in, sign-up and password reset |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | empty | Gmail for Email import. Empty means it's off |
| `ANTHROPIC_API_KEY` | empty | Claude, which reads matching emails for Email import. Empty means **Check email** says it isn't set up |
| `EMAIL_IMPORT_MODEL` | `claude-haiku-5-5` | The Claude model Email import uses |
| `GOOGLE_REDIRECT_URI` | `http://localhost:5173/api/email/gmail/callback/` | Must match the OAuth client |

### Connecting Gmail locally

Email import reads Gmail through your own Google OAuth client in Testing mode (see ADR-0005).

1. In the Google Cloud console, create a project and enable the **Gmail API**.
2. Set up the **OAuth consent screen**: External, publishing status **Testing**, add the scope `https://www.googleapis.com/auth/gmail.readonly`, and add each Gmail address that may connect as a **test user** (at most 100).
3. Create an **OAuth client ID** of type **Web application**, with the authorised redirect URI `http://localhost:5173/api/email/gmail/callback/`.
4. Copy `.env.example` to `.env` (git-ignored) and fill in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then restart with `docker compose up -d --build`.
5. In Islet, open **Profile → Email import**, agree to the notice and choose **Connect Gmail**.

In Testing mode, Google expires the connection after 7 days. Islet then shows **Reconnect Gmail**.

To read email, also set `ANTHROPIC_API_KEY` in `.env` to a key from the [Claude Console](https://platform.claude.com/), then restart. On a Tracker whose Template has email hints (Job Applications does), **Check email** reads new matching emails from the last 30 days, or since the last check, and lists each new Item it finds as a Suggestion to accept, edit or reject. Each email costs one Claude request; emails the Template's skip rules match never reach Claude.

## Deployment

Production is one Docker image, built from the root [`Dockerfile`](Dockerfile): it builds the React app, and Django (gunicorn, as a non-root user) serves it together with the API. Static files are served by WhiteNoise. Each start runs migrations, then gunicorn.

CI's `image` job builds that image on every PR, runs `manage.py check --deploy` against production settings, and starts it against PostgreSQL to check the health endpoint and the app.

To set up a host (any that runs a Dockerfile, e.g. Render, Railway or Fly.io):

1. Create managed PostgreSQL and a web service from this repo's root `Dockerfile`.
2. Set these environment variables on the service: `DATABASE_URL`, `DJANGO_SECRET_KEY` (a long random string), `DJANGO_ALLOWED_HOSTS` and `DJANGO_CSRF_TRUSTED_ORIGINS` (the app's domain). Optional: SMTP (`DJANGO_EMAIL_BACKEND` and its settings), Gmail (`GOOGLE_*`, with `GOOGLE_REDIRECT_URI` on the deployed domain) and `ANTHROPIC_API_KEY`.
3. Set the health check path to `/api/health/`.
4. Deploy from `main`, only after CI passes (on Render: **Auto-Deploy: After CI Checks Pass**).

With `DJANGO_DEBUG` off, the app redirects to HTTPS, sets secure cookies and sends HSTS. `/api/health/` is exempt from the redirect for the host's own checks.

## Quality checks

CI runs all of these on every pull request and on every push to `main`.

```sh
# API (needs PostgreSQL: tests never use SQLite)
cd apps/api
export DJANGO_DEBUG=true
uv run ruff check . && uv run ruff format --check .
uv run mypy .
uv run pytest            # with coverage
uv run python manage.py spectacular --validate --fail-on-warn --file openapi.yaml

# web
cd apps/web
npm run lint && npm run format:check
npm run api:types        # regenerate src/shared/api/schema.d.ts from ../api/openapi.yaml
npm run typecheck
npm run test:coverage

# end-to-end (needs Docker: starts the stack with Docker Compose, or reuses a running one)
cd e2e
npm ci && npx playwright install chromium
npx playwright test
```

Templates, such as Job Applications, are data files in `apps/api/tracking/template_files/`. A new Tracker copies its Template, so editing a file only affects Trackers created afterwards. Every file is validated by the test suite.

An Item's `values` are keyed by Field ID (ADR-0004), and the API checks each one against its Field's type. A value's shape follows its Field's type:
- text, long text, link and single choice values are strings
- a number is a JSON number
- a date is `"YYYY-MM-DD"`
- a multiple choice value is a list of strings
- money is `{"amount": "85000.00", "currency": "GBP"}`, where the amount is a string so no precision is lost and has at most 2 decimal places

Sending `null` clears a value.

After changing an API endpoint, regenerate both the schema and the TypeScript types and commit them. CI fails if either is out of date.

## Security checks

- **Dependabot** (`.github/dependabot.yml`) opens update PRs every week for `apps/api` (uv), `apps/web` and `e2e` (npm) and GitHub Actions. Minor and patch updates are grouped into one PR per ecosystem. Security updates arrive as soon as an advisory is published.
- **CodeQL** (`.github/workflows/codeql.yml`) scans Python and JavaScript/TypeScript on every PR to `main`, on pushes to `main` and weekly. Findings show under the repo's Security → Code scanning tab and as PR annotations.

Triage:

- **Dependabot PR**: it runs the full CI like any other PR. When CI is green and the changelog has no breaking change you care about, review and merge it. For a major update, read the release notes, then fix the code on the Dependabot branch or close the PR with a comment saying why. Security updates come first.
- **CodeQL alert**: fix it in a normal issue branch. If it's a false positive or the risk doesn't apply, dismiss it in the Security tab with the reason, so the decision is recorded.

## Testing strategy

Testing is risk-based: test risky logic close to where it lives, test behaviour rather than implementation, and avoid covering the same thing twice.

- **API integration tests** (pytest-django against PostgreSQL): the main way backend behaviour is tested.
- **Backend unit tests**: only for complex domain logic that would be clumsy to test through the API.
- **Vitest** + React Testing Library: for meaningful interface behaviour, not markup.
- **Playwright** (`e2e/`): for critical user journeys only, against the full stack in Docker Compose.
