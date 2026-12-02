# Passport retirement

`/api/passport` is intentionally a small HTTP 410 compatibility handler. Every method, query and body action ends there, before authentication, billing, evidence processing or data access. Vercel has no alternate Passport rewrite. There is no server-side share/export API; those operations were browser-only. Trade recap is separate.

Ask Cova's workspace-only snapshot (`ask-cova-data-v2`) excludes archived plans, reviews and rewards. Older snapshots and plans requesting these sources are rejected rather than interpreted as empty history. An already-open old app may need to reload.

## Database release gate

Removing the app alone does **not** revoke PostgREST access. The original migration granted authenticated owners table reads and `passport_save_plan` execution; the service role also had snapshot/commit access. `supabase/migrations/20261201010000_retire_passport_access.sql` revokes the table and function privileges for API roles. Apply it only through a separately approved database release. No data is migrated, deleted or rewritten. The database owner retains access for authorized privacy work, and existing account-deletion foreign keys remain in force. Previously downloaded images and old local copies cannot be recalled.

## Local verification

`npm run test:passport-retirement` exercises the deployed-format API and workspace handlers with no external transport, and the migration in disposable in-memory PostgreSQL. The database test seeds historical records under the old grants and verifies permissions, unchanged records and the existing owner-deletion cascade. It never connects to a target project.
