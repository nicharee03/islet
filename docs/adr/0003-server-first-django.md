---
status: accepted
---

# Server-first with Django, DRF and PostgreSQL

Supersedes ADR-0001. Islet stores its data on a server: Django + Django REST Framework + PostgreSQL as the source of truth, with user accounts, and a React (TypeScript) client. We first chose local-first to avoid backend cost, but a real full-stack architecture is itself a goal of the project, partly for its portfolio value. Bolting sync onto a local-first app later would be harder than starting server-first.

## Consequences

- Offline use is not supported. The client is a regular web app, not an offline PWA.
- Personal data is held on the server, so authentication and per-user data isolation are required from day one.
- Export/import stays as a user feature, for data portability rather than backup.
