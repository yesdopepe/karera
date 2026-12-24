# ADR-0001: v1 architecture and service boundaries

**Status:** Accepted  
**Date:** 2026-12-02, embeddings changed for version 1

## Decision

Use a TypeScript-first application with one separate Python preference-learning service.

- Next.js owns web UI and server-side application/API composition.
- tRPC is the primary typed application API.
- PostgreSQL is the system of record.
- Embeddings are plain `real[]` columns, and the server compares them in Node. The plan was pgvector. Version 1 does without it, so any PostgreSQL 17 works.
- Drizzle owns TypeScript-side schema/migrations.
- Better Auth owns application authentication/session concerns.
- LangGraph.js owns agent/workflow orchestration and interrupt/resume.
- pg-boss runs durable background jobs in PostgreSQL.
- FastAPI exposes the Bayesian preference model and benchmark-compatible preference endpoints.
- Gmail is the first mail provider.
- Greenhouse/Lever are the only v1 ATS adapters.

## Why

This keeps the interactive product and workflow engine in one TypeScript runtime while isolating the research-heavy probabilistic preference model in Python, where numerical/scientific tooling is stronger.

## Consequences

- Cross-service contracts must be versioned.
- Shared IDs and JSON schemas must be stable.
- No Python service may directly perform user-visible side effects.
- Side effects flow through the TypeScript workflow/approval layer.
- The deployment must health-check both runtimes and PostgreSQL.
