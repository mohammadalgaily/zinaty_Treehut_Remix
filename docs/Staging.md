# Tree Hut v1.2.0-stage

The dedicated Firebase project is treehut-staging-ksa on Spark. The default Firestore database is in me-central2. Only the verified staging owner can read and write their own studioWorkspaces document. Never deploy the repository's production-db configuration for staging. firestore.staging.rules is the owner-only template, with the email intentionally omitted. The separate firestore.rules file is for the multi-member emulator tests.

The Arabic workspace starts with local drafts. In Settings, configure the public Firebase web app identifier for this browser or supply VITE_TH_FIREBASE_WEB_KEY when building. Use Google sign-in from the approved app origin. Local guest and account data are separate. You can copy the guest draft into the account in Settings. Use Save to cloud and Restore deliberately. A newer cloud revision blocks stale writes. Export a backup before switching accounts. All local data is stored in browser storage on this device, including the local copies of signed-in drafts. Use a private browser profile on shared devices.

The production step only simulates the workflow. It stores selections, scheduled dates and review decisions. No original media, account secrets or paid generation requests are uploaded. Custom references retain hashes and metadata. Reattach originals before a future render. Automatic template choice is deterministic. Pricing is a user-entered estimate. The read-only skill viewer does not deploy changes. Original provider and legacy database screens remain isolated.

Use npm run lint, npm run build, node scripts/check-bulk.mjs, node scripts/check-planner.mjs, node scripts/check-preview.mjs. For the isolated owner test run the Auth and Firestore emulators on 127.0.0.1 ports 9584 and 8564 using demo-treehut-stage and a copy of firestore.staging.rules with OWNER_EMAIL replaced by owner@example.com. Run node scripts/check-cloud.mjs. Do not run the old database scripts against live data.

## Historical notes for v1.1.0-stage only


This branch is a review build. Do not publish it or run Firebase deploy. The existing firebase.json names production-db. Live security rules, billing, existing records and secrets are outside this build. The prior application remains in git at ab4ec02. The old server started workers and data initialization and accepted unauthenticated requests. Its provider routes are intentionally disconnected. Do not copy them back without server-side authorization, owner checks, secrets management and mock provider tests.

## What to check

Run npm ci, npm run lint, npm run build, node scripts/check-preview.mjs and node scripts/check-planner.mjs. Run node scripts/check-staging.mjs with the private TH6 directory as the argument to verify media and fixtures offline. Never run the historic root test scripts against a live database.

Run npm run dev with no staging variables for a self-contained planning preview. The visual marker is v1.1.0-stage. The landing screen opens Bulk Create in Arabic. Switch template-first or product-first, video model and input mode. Review the compiled prompts and ordered references, queue rows and export JSON locally. The release checker inspects a local manifest only. No account impersonation, production records, signed URLs, uploaded footage or provider requests. Catalog metadata and prompts are bundled and visible to everyone with access to this preview. Keep access restricted. No asset is granted usage approval by a hash match.

## Access tests

Start Firebase Auth emulator at 127.0.0.1 port 9584 and Firestore at 127.0.0.1 port 8564 with firestore.rules under demo-treehut-stage. Run node scripts/check-access.mjs. Use a fresh disposable instance and stop both after testing. The test creates synthetic users only. To use the signed UI locally also configure TH_STAGING_PROJECT and VITE_TH_STAGING_PROJECT to demo-treehut-stage and point FIREBASE_AUTH_EMULATOR_HOST and FIRESTORE_EMULATOR_HOST to the loopback endpoints above without protocols.

For an independent hosted staging environment use a new ID matching treehut-staging- followed by 3 to 13 lowercase letters, digits or hyphens. Set both project variables to the same ID, VITE_TH_FIREBASE_APP_ID and VITE_TH_FIREBASE_WEB_KEY from its web app. Use server-only Application Default Credentials scoped solely to that project. Enable Google login for the preview origin and install reviewed rules in the staging default database only. Never set emulator hosts for a hosted project. Use trusted provisioning for workspaceMembers/{uid} with active true, workspace treehut-sa and role editor or admin. No client can grant membership. Revoke membership immediately when disabling accounts.

In the signed app HappyWan opens the TH6 planner in either Bulk Create track. Drafts store validated selections under the verified owner. Other legacy tools that call providers are unavailable in this stage. Do not expose historical credentials in staging. Before any live rollout audit and rotate old provider keys, migrate user data, test real Google sign-in, tenant separation, uploads, provider queues and recovery in a separate hosted sandbox, then obtain production authorization.
