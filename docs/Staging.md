# Tree Hut v1.1.0-stage

This branch is a review build. Do not publish it or run Firebase deploy. The existing firebase.json names production-db. Live security rules, billing, existing records and secrets are outside this build. The prior application remains in git at ab4ec02. The old server started workers and data initialization and accepted unauthenticated requests. Its provider routes are intentionally disconnected. Do not copy them back without server-side authorization, owner checks, secrets management and mock provider tests.

## What to check

Run npm ci, npm run lint, npm run build, node scripts/check-preview.mjs and node scripts/check-planner.mjs. Run node scripts/check-staging.mjs with the private TH6 directory as the argument to verify media and fixtures offline. Never run the historic root test scripts against a live database.

Run npm run dev with no staging variables for a self-contained planning preview. The visual marker is v1.1.0-stage. The landing screen opens Bulk Create in Arabic. Switch template-first or product-first, video model and input mode. Review the compiled prompts and ordered references, queue rows and export JSON locally. The release checker inspects a local manifest only. No account impersonation, production records, signed URLs, uploaded footage or provider requests. Catalog metadata and prompts are bundled and visible to everyone with access to this preview. Keep access restricted. No asset is granted usage approval by a hash match.

## Access tests

Start Firebase Auth emulator at 127.0.0.1 port 9584 and Firestore at 127.0.0.1 port 8564 with firestore.rules under demo-treehut-stage. Run node scripts/check-access.mjs. Use a fresh disposable instance and stop both after testing. The test creates synthetic users only. To use the signed UI locally also configure TH_STAGING_PROJECT and VITE_TH_STAGING_PROJECT to demo-treehut-stage and point FIREBASE_AUTH_EMULATOR_HOST and FIRESTORE_EMULATOR_HOST to the loopback endpoints above without protocols.

For an independent hosted staging environment use a new ID matching treehut-staging- followed by 3 to 13 lowercase letters, digits or hyphens. Set both project variables to the same ID, VITE_TH_FIREBASE_APP_ID and VITE_TH_FIREBASE_WEB_KEY from its web app. Use server-only Application Default Credentials scoped solely to that project. Enable Google login for the preview origin and install reviewed rules in the staging default database only. Never set emulator hosts for a hosted project. Use trusted provisioning for workspaceMembers/{uid} with active true, workspace treehut-sa and role editor or admin. No client can grant membership. Revoke membership immediately when disabling accounts.

In the signed app HappyWan opens the TH6 planner in either Bulk Create track. Drafts store validated selections under the verified owner. Other legacy tools that call providers are unavailable in this stage. Do not expose historical credentials in staging. Before any live rollout audit and rotate old provider keys, migrate user data, test real Google sign-in, tenant separation, uploads, provider queues and recovery in a separate hosted sandbox, then obtain production authorization.
