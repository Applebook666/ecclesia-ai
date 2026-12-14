# Expense management readiness

This branch introduces an expense register for USD amounts stored as integer cents.
Finance, owner and administrator roles can record expenses. Only a different active
owner or administrator can approve or reject a pending expense. Finance-access roles
can mark approved expenses paid with a reference; this records an external payment
and never initiates a transfer. Rejected and paid records are terminal. A submitter
cannot change original details; incorrect submissions must be rejected and entered
again. The event trail is append-only for application roles.

## Validation
- `npm ci && npm test` runs input validation and a real PostgreSQL/WASM migration
  integration suite exercising authenticated and anonymous roles, tenant separation,
  self-approval, invalid transitions, audit integrity and amount constraints.
- The isolated database reproduces the existing auth/church contract and the live
  `private.has_church_role` helper, because the repository does not contain a full
  initial Supabase schema snapshot. It does not validate all production grants,
  extensions, REST behavior or deployment configuration.
- `npm run lint`, `npx tsc --noEmit`, and `npm run build` are release gates.

## Before deployment
1. Review the migration and apply it to a disposable Supabase staging database
   with the full baseline schema; run security advisors and regression tests.
2. Verify through actual signed-in accounts: finance submitter, separate owner or
   administrator, another church, and suspended/unauthorized staff. Test the full
   UI lifecycle, repeated submissions, payment references and empty/error states.
3. Check preview environment configuration, backups and migration history before
   merging to the integration or production branch. Never run this migration on
   production as part of preview builds.

Receipt uploads, budget allocations, general ledger integration, refunds/voids of
paid expenses and bank reconciliation are outside this first increment.
