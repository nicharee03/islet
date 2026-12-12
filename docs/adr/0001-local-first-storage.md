---
status: superseded by ADR-0003
---

# Local-first storage, built so sync can be added later

Islet is a single-user tool, and job-search data is personal, so the MVP stores all data on the user's device with no backend and no accounts. This keeps the MVP cheap to build and run, and private by default. The cost is that clearing browser data loses everything, so export and import are required. Every record carries a stable ID and timestamps, so a sync layer can be added later without migrating the data model.
