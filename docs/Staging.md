# Tree Hut engineering review • baseline ef0f9c52

This is a local development branch. Do not point it at production or deploy the candidate rules. The checkout includes original Firebase project identifiers and a production database target. No live migration or credential verification was performed.

## Immediate priority

Verify the effective Firestore rules for the exact database in the Firebase console or authorized deployment history. The reference source returned true from isAuthenticated and accepted null auth in ownership helpers. If active, restrict access urgently, preserve available audit records and rotate potentially exposed keys. Check provider usage, billing and account activity. Source alone cannot establish prior access. Do not send private keys or user documents to an AI tool.

### Isolated changes

- The timing contract accepts integer durationSeconds. Explicit values win over prompt text. Do not send a null field. Existing posts omit it and legacy parsing also recognizes TH6 beat notation. Unknown or incompatible explicit time is rejected. Admin import must map TH6 seconds to durationSeconds. Persist it independently of instruction text. Expose a number editor before staging operator testing. Changing text alone no longer changes a saved duration.
- The server only accepts the supplied personal provider headers for key selection. No scanning other accounts or automatic server-funded requests. fal uses a client per request. Server-funded and environment-key-only usage must wait for authorized billing policy. Legacy media fetches and tools missing personal headers can fail. Test these with mock credentials before rollout. User documents still contain legacy keys. Move to a private secret service and remove old fields after controlled migration.
- Vite no longer defines browser Gemini key constants. ENABLE_LEGACY_SEED defaults off. Existing embedded Omni skill content no longer forces a rewrite at every boot. Do not enable seeding against a shared database. Replace manual seed endpoints with authenticated admin migrations.
- The candidate rules require authentication and owner-only personal reads. They do not establish tenant isolation. The Express process uses the Firebase web client with no signed-in user. Protected server reads and writes, including admin skills, video operations and media persistence, can therefore fail under these rules. Keep the rules change separately reviewable. Never restore open access to solve a failed test.

## Review sequence for the next engineering branch

1. Supply a separate staging Firebase configuration for browser and server. Block unexpected project IDs on startup. Back up records under the owner's retention policy. Use synthetic data in emulators. Do not execute existing root test scripts against any live database.
2. Implement server verification of Firebase ID tokens with role and workspace checks. Remove UI-only demo identities from paid requests. Protect the proxy, media, admin, seed, polling and generation endpoints before switching server storage to an authorized service. Server SDKs bypass Firestore rules. Authorize each object and operation explicitly.
3. Deny cross-workspace reads and writes. Scope editor and admin roles, protect role assignments and freeze workspace ownership. Test signed-out, member, second workspace and admin cases in the emulator. Include personal get, denied collection listing, no role escalation, settings, campaign edits, media chunks, job recovery and template publication. Confirm personal key fallback never crosses accounts. Do not deploy until server, client and rule tests pass together.
4. Introduce an inactive structured catalog. Current customTemplates transports a browser-supplied list. Resolve trusted versions server-side. Add SKU, edition, rights, asset digest, role and slot order. Resolve TH6 previews separately. Do not route HappyWan or reference jobs to legacy endpoints. Preserve the existing agent and keep template editing separate.
5. Implement queue, recovery, authorization and the Agent Mode acceptance plan in Agent-Mode.md. Allow production rollout only after comparison against staging and explicit approval. Roll back by disabling the new workload and preserving receipts. Never roll back to permissive rules.

## Offline checks

Run npm ci --ignore-scripts then npm run lint and npm run build. Run node scripts/check-duration.mjs with the path to TH6 Jobs.json as the optional argument, then node scripts/check-handoffs.mjs. The latter isolates actual project functions with TypeScript and substitutes database, provider and HTTP dependencies. No paid call, UI session, Firebase rules evaluation or live provider acceptance is covered by these checks.

References • [Firebase ID token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens) · [Rules conditions](https://firebase.google.com/docs/firestore/security/rules-conditions) · [Emulator tests](https://firebase.google.com/docs/firestore/security/test-rules-emulator)

