# Architecture

How Islet's code is organised and the principles it follows. Domain vocabulary lives in [`GLOSSARY.md`](../GLOSSARY.md), and significant decisions are recorded in [`adr/`](adr/).

## System shape

Islet is a **full-stack monorepo** containing a **modular monolith**:

- One Django + DRF backend (`apps/api`), deployed as a single unit. It is split internally into domain-based Django apps with clear boundaries.
- One React + TypeScript single-page app (`apps/web`), served from the same origin as the API (ADR-0003).
- One PostgreSQL database.

There are no microservices, message buses or separate deployables. Module boundaries inside the monolith give most of the benefits at a fraction of the operational cost.

## Repository structure

Directories are created only when an implementation issue needs them. The tree below shows the structure as agreed. Entries marked *(planned)* don't exist yet, and the issue named next to each one will create it.

```
.
├── apps/
│   ├── api/                 Django + DRF backend (uv)
│   │   ├── config/          Project settings, root URLs, WSGI/ASGI
│   │   └── <domain app>/    One Django app per domain area (see below)
│   └── web/                 React + TypeScript SPA (Vite)
│       └── src/
│           ├── app/         App shell: root component, routing, providers
│           ├── features/    One folder per feature (see below)
│           └── shared/      Feature-independent UI, infrastructure and styles
├── e2e/                     Playwright cross-app journeys
├── docs/
│   ├── architecture.md      This document
│   └── adr/                 Architecture decision records
├── compose.yaml             Local development environment
├── .github/                 CI/CD workflows, Dependabot             (#8, #10, #30)
├── .editorconfig, .gitattributes   Shared editor and line-ending settings
└── GLOSSARY.md              Domain language
```

The repository root holds anything that spans both apps: end-to-end tests, documentation, ADRs, Docker Compose, CI/CD workflows and shared development configuration. Each app keeps its own Dockerfile, dependency manifest and tool configuration next to its code.

## Backend (`apps/api`)

### Domain apps

The backend is organised into cohesive, domain-based Django apps, so each app owns one area of the domain. The expected apps, each introduced by the issue that first needs it:

| App           | Owns                                                                      | Introduced by |
| ------------- | ------------------------------------------------------------------------- | ------------- |
| `health`      | The health check                                                          | #8            |
| `accounts`    | Users, sign-in, profile (including time zone)                             | #9            |
| `tracking`    | Trackers, Templates, Stages, Fields, Items, Tasks, Notes, Outcomes, Stage changes | #11     |
| `progression` | Milestones                                                                | #20           |
| `world`       | Saved World state, such as Island arrangement                             | #27           |
| `portability` | Export and import                                                         | #29           |
| `email_import` | The Gmail connection, and later Suggestions from email (ADR-0005)        | #36           |

Some apps depend on others; for example, `progression` reacts to events in `tracking`. These dependencies only run one way, from one app to another app's public functions, never into another app's internals, and there are no import cycles. If two apps keep needing each other's internals, the boundary is in the wrong place.

### Inside an app

Follow Django and DRF conventions, and add a module only once there's code for it:

| Module                       | Responsibility                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------ |
| `models.py`                  | Persistence, constraints, and query methods on custom QuerySets/Managers        |
| `services.py`                | Business logic: operations that change state and enforce domain rules, such as moving an Item or recording a Milestone. Plain functions, run inside transactions where needed. |
| `serializers.py`             | API input validation and output shapes. No business rules.                     |
| `permissions.py`             | Object-level access rules                                                      |
| `views.py`                   | Thin HTTP handlers: authenticate, validate with a serializer, call a service, return a response |
| `urls.py`                    | The app's routes, included from `config/urls.py`                               |
| `tests/`                     | The app's tests                                                                |

Rules:
- **Views stay thin.** Domain rules live in services, so they're the same whether they're reached from the API, the admin, a management command or import.
- **Data belongs to its user by default.** Every endpoint requires authentication (a global DRF default), and every queryset is filtered to the signed-in user. Each endpoint has a test proving one user can't reach another's data.
- **No repository layer, DTO layer or dependency-injection framework.** Django's ORM already is the persistence abstraction.

## Frontend (`apps/web`)

### Structure

- `app/`: the application shell, holding the root component, routing and global providers.
- `features/<feature>/`: everything one feature needs, kept together: components, hooks, API calls, types, styles and tests. Each feature corresponds to one area of the product, such as `trackers`, `items`, `upcoming` or `world`.
- `shared/`: code that doesn't belong to any one feature, such as UI primitives, the API client and design tokens. It is enforced by lint that `shared/` never imports from `features/` or `app/`.

A feature uses `shared/` freely. If two features need the same code, it moves to `shared/`, rather than one feature importing another feature's internals.

### Conventions

- Component files and their CSS Modules use PascalCase (`HealthStatus.tsx`, `HealthStatus.module.css`). Other modules use camelCase. Tests sit next to the code they test (`*.test.ts(x)`).
- All styling uses the design tokens in `shared/styles/tokens.css`, never raw colours or sizes, so themes can be added later.
- **API types come from the OpenAPI schema.** drf-spectacular generates the schema from the backend, and TypeScript types are generated from it. CI fails if the generated types are out of date. Request and response types are never written by hand. Regenerate them with `manage.py spectacular` (to `apps/api/openapi.yaml`) and `npm run api:types`, and call the API through the typed client in `shared/api/client.ts`.

## World

The World is a projection of tracking data. It's split into four parts that only depend in one direction:

```
tracking data + Milestones
        │
        ▼
1. Domain calculations     pure functions: Item tier, Island tier, Clusters, Outcome features
        │
        ▼
2. World description       pure, render-ready data: Islands, Zones, objects, positions, tiers
        │
        ▼
3. Theme assets            the theme definition: which pre-rendered images and design tokens each kind of element uses
        │
        ▼
4. DOM/CSS renderer        React components that draw the description, using the assets
```

- Parts 1 and 2 never import rendering code, and get unit tests.
- The renderer (part 4) never reads Trackers, Items or Milestones directly. It only receives a world description.
- To switch to PixiJS, only part 4 is replaced. No renderer interface is built in advance: the world description is the contract, and that's enough.

Whether the renderer is DOM/CSS is still provisional until the performance prototype (#21) is decided.

## Engineering principles

These are applied pragmatically, and framework conventions win over custom patterns.

- **SOLID, DRY, KISS, YAGNI.** Prefer the simplest design that fully solves today's problem. Remove duplication once there are three copies, not before.
- **Nothing speculative.** No empty directories, placeholder modules, unused abstractions, or boilerplate for features that haven't been built.
- **Separation of concerns, high cohesion, low coupling**, through the domain apps, the feature folders and the World parts described above.
- **Type safety end to end.** mypy in strict mode with django-stubs, TypeScript in strict mode, and API types generated from OpenAPI.
- **Secure by default.** Authentication is required by default, data is scoped to its user, input is validated at the API boundary, secrets only come from the environment, and CodeQL and Dependabot run on the repo.
- **Accessible by default.** Conventional views carry the same information as the World, are fully keyboard-operable, and use semantic HTML.
- **Testing is risk-based** (see the README): API integration tests against PostgreSQL first, unit tests only for complex logic, component tests for meaningful behaviour, and Playwright for critical journeys.
- **Dependencies are added only when they clearly earn their place.**
