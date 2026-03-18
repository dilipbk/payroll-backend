# Platform Overview

## Table of Contents

- [What This Platform Does](#what-this-platform-does)
- [Core Capabilities](#core-capabilities)
- [Security Model](#security-model)
- [System Architecture](#system-architecture)
- [Module Overview](#module-overview)
- [Deployment](#deployment)
- [Glossary](#glossary)

---

## What This Platform Does

This platform is the backend engine for a payroll management system. It handles the foundational layer that every payroll system needs: knowing **who your users are**, **what they're allowed to do**, and **keeping a record of everything that happens**.

Think of it as the security and identity layer that sits beneath payroll-specific features like timesheets, salary calculations, and pay runs. Before any employee can submit a timesheet or a manager can approve a pay run, this platform ensures they are who they claim to be and have permission to do so.

---

## Core Capabilities

### User Management

Create and manage user accounts for your organization. Each user has a profile (name, email, contact information), login credentials, and one or more assigned roles. Users can be activated, deactivated, or soft-deleted — deactivated users are immediately locked out of the system, while soft-deleted users are hidden but recoverable.

### Role-Based Organization

Roles are named groups — like "Admin", "HR Manager", or "Auditor" — that you assign to users. Roles don't directly grant permissions. Instead, they serve as the bridge between users and policies. This separation means you can change what a role is allowed to do without touching individual user accounts.

### Policy-Driven Security

Policies are the heart of the system's access control. Each policy is a rule that either **allows** or **denies** specific actions. Policies can include conditions (like "only their own profile") and restrict which data fields are visible. This goes far beyond simple "admin or not" security — you can create nuanced rules like "HR managers can view and edit employee profiles, but cannot see salary information or change account status."

### Audit Trail

Every significant action — logins, user creation, role changes, policy modifications — is automatically recorded with who did it, what they did, when, and from where. This creates a tamper-evident history for compliance, troubleshooting, and accountability.

---

## Security Model

The platform uses **Attribute-Based Access Control (ABAC)**, a modern approach to security that goes beyond traditional role-based systems.

### The Building Analogy

Imagine a building where every door has a smart lock:

- **Users** are the people in the building, each carrying an ID badge.
- **Roles** are like department badges — "Engineering", "HR", "Finance".
- **Policies** are the rules programmed into each smart lock:
  - "Allow anyone with an Engineering badge to enter the engineering floor" (simple role-based rule)
  - "Allow anyone to enter their own office, but only their own" (condition-based rule)
  - "Deny entry to anyone whose badge is expired" (deny rule that overrides everything)
  - "Allow HR to view employee records, but hide salary fields" (field-restricted access)
- **Actions** are the specific things you can do — "open door", "view schedule", "modify record".

The key principle: **deny always wins**. If any rule says "deny," access is blocked, no matter how many other rules say "allow." This ensures that security restrictions cannot be accidentally bypassed by adding a permissive policy.

### Built-In Protections

The system comes with four pre-configured security policies:

1. **Admin Full Access** — The Admin role can do everything.
2. **Self Profile Read** — Every user can view their own profile.
3. **Self Profile Update** — Every user can update their own name, email, and contact info (but not their status or roles).
4. **Deny Inactive Users** — Deactivated accounts are immediately blocked from all actions, with the highest priority to ensure no other policy can override this.

These built-in policies are protected — they cannot be modified or deleted, ensuring the system always maintains baseline security.

---

## System Architecture

At a high level, the platform processes every request through a security pipeline:

```
Client Request
     │
     ▼
┌──────────────────┐
│   Rate Limiting   │  ← Prevents abuse (too many requests)
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│  Authentication   │  ← Verifies identity (who are you?)
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│  Authorization    │  ← Checks permissions (what can you do?)
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│  Business Logic   │  ← Performs the requested action
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│   Audit Logging   │  ← Records what happened
└────────┬─────────┘
         │
         ▼
     Response
```

The platform relies on three infrastructure components:

- **Application Server** — The Node.js process that runs the API.
- **Database (MongoDB)** — Stores users, roles, policies, and audit logs.
- **Cache (Redis)** — Speeds up permission checks, manages rate limiting, and handles token blacklisting. The system works without Redis (with reduced performance), but Redis is recommended for production.

---

## Module Overview

| Module | What It Does |
|---|---|
| **Authentication** | Handles login, registration, token management, account lockout, and logout. |
| **User Management** | Creates, updates, lists, and deactivates user accounts. Manages role assignments. |
| **Role Management** | Creates and manages named groups that users can be assigned to. |
| **Policy Management** | Creates and manages the security rules that control access. Includes a schema endpoint for building policy forms. |
| **ABAC Engine** | The core authorization logic that evaluates policies against each request. |
| **Rate Limiting** | Prevents abuse by limiting how many requests can be made in a time window. Six tiers from global to operation-specific. |
| **Audit Logging** | Records every significant action for accountability and compliance. |
| **Infrastructure** | Shared foundations: error handling, input validation, data access patterns, database seeding, token blacklisting, and policy caching. |

---

## Deployment

The platform is containerized using **Docker** for consistent deployment:

- **Application Container** — The Node.js API server.
- **MongoDB Container** — Document database (version 7), stores all persistent data.
- **Redis Container** — In-memory store (version 7), used for caching, rate limiting, and token management.

A single command (`docker-compose up`) starts all three components with proper networking between them.

For configuration, the platform uses environment variables — connection strings, security secrets, rate limits, and feature toggles are all controlled through a `.env` file. The platform validates all configuration on startup and refuses to start if required values are missing or invalid.

---

## Glossary

| Term | Definition |
|---|---|
| **User** | An individual with an account in the system. Has credentials, a profile, and assigned roles. |
| **Role** | A named group (e.g., "Admin", "HR Manager") assigned to users. Links users to policies. |
| **Policy** | A security rule with an effect (allow/deny), target actions, optional conditions, and optional field restrictions. |
| **Action** | A specific operation like "view user list" or "create a role." The system defines 19 actions across 3 resource areas. |
| **Condition** | An additional constraint on a policy, like "only when accessing your own profile." |
| **Field Restriction** | Limits which data fields are accessible. For example, restricting self-updates to name and email only. |
| **Access Token** | A short-lived credential (15 minutes) sent with each request to prove identity. |
| **Refresh Token** | A longer-lived credential (7 days) used to obtain a new access token without re-entering the password. |
| **ABAC** | Attribute-Based Access Control — the authorization model used by this platform. Evaluates policies based on user attributes, environment, and resource properties. |
| **Soft Delete** | Marking a record as deleted without permanently removing it. Can be recovered. |
| **System Entity** | A built-in role or policy that cannot be modified or deleted. Ensures core security behavior is preserved. |
| **Global Policy** | A policy that applies to all users regardless of their roles. Used for system-wide rules. |
| **Audit Log** | An immutable record of an action — who did it, what they did, when, and from where. |
| **Rate Limiting** | Restricting the number of requests a client can make in a time window to prevent abuse. |
| **Token Blacklist** | A list of invalidated access tokens (maintained in Redis). Tokens added on logout. |
| **Policy Cache** | A versioned Redis cache that stores evaluated policies to avoid repeated database queries. |
