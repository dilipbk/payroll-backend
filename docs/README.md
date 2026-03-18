# Payroll Backend Documentation

## Quick Start — Pick Your Role

**I'm a backend engineer** → [Backend Engineer Guide](./guides/backend-engineer.md)
Set up your dev environment, understand the architecture, add new entities and actions.

**I'm a frontend engineer** → [Frontend Engineer Guide](./guides/frontend-engineer.md)
TypeScript interfaces, auth flow, API client setup, building permission-aware UIs.

**I'm a QA engineer** → [QA Engineer Guide](./guides/qa-engineer.md)
Test matrices, validation rules catalog, edge cases, regression checklist.

**I'm an admin or stakeholder** → [Admin & Stakeholder Guide](./guides/admin-stakeholder.md)
Plain-English guide to users, roles, policies, and common scenarios.

**I'm new here / non-technical** → [Platform Overview](./platform-overview.md)
What this platform does, how the security model works, glossary of terms.

---

## All Documentation

### Guides (Role-Based Entry Points)

| Guide | Audience | Description |
|---|---|---|
| [Backend Engineer](./guides/backend-engineer.md) | Backend developers | Architecture, code conventions, adding entities, deployment |
| [Frontend Engineer](./guides/frontend-engineer.md) | Frontend developers | API consumption, TypeScript types, auth flow, permission-aware UIs |
| [QA Engineer](./guides/qa-engineer.md) | QA / Testers | Test matrices, validation rules, edge cases, regression checklist |
| [Admin & Stakeholder](./guides/admin-stakeholder.md) | Admins, managers, partners | Plain-English guide to system administration |

### Modules (Deep Dives)

| Module | Description |
|---|---|
| [Authentication](./modules/authentication.md) | Login, registration, JWT tokens, refresh rotation, account lockout, token blacklisting |
| [User Management](./modules/user-management.md) | User CRUD, soft delete, role assignment, effective policies |
| [Role Management](./modules/role-management.md) | Role CRUD, system role protection, policy assignment |
| [Policy Management](./modules/policy-management.md) | Policy CRUD, schema endpoint, condition presets, system policy protection |
| [ABAC Engine](./modules/abac-engine.md) | Policy evaluation, action registry, wildcards, conditions, field merging |
| [Rate Limiting](./modules/rate-limiting.md) | 6-tier rate limiting, Redis store, headers, fallback behavior |
| [Audit Logging](./modules/audit-logging.md) | Fire-and-forget audit trail, tracked events |
| [Infrastructure](./modules/infrastructure.md) | Error handling, validation, BaseRepository, seeding, token blacklisting, policy caching |

### References (Lookup Material)

| Reference | Description |
|---|---|
| [API Reference](./references/api-reference.md) | All 25 endpoints with request/response schemas |
| [Error Codes](./references/error-codes.md) | Every error type, status code, and response format |
| [Environment Variables](./references/environment-variables.md) | All 26 configuration variables with defaults |

---

## Documentation Maintenance

- **Source of truth**: The codebase is always authoritative. These docs describe behavior derived from source files.
- **When to update**: When adding endpoints, actions, policies, env vars, or changing validation rules.
- **Module docs**: Each covers one system area with role-tagged sections (Backend, Frontend, QA).
- **Reference docs**: Lookup-oriented — update when adding endpoints, error types, or env vars.
- **Cross-references**: All links are relative. When moving files, update links in both directions.
