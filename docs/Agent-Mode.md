# Tree Hut • Agent Mode feasibility and release plan

Decision • Defer execution by chat. Keep the existing assistant available. Preserve both paths through the interface. No new chat actions are enabled in this branch.

## What a no-click session should do

An operator can say “Use the strawberry scrub, pick the right front and texture shots, and make two vertical concepts on Omni. Use the spa setting just for this batch. Keep it under the limit I set. Show me the still on the second one.” The agent resolves the actual library records, validates assets and names the two chosen concepts. If the user allowed automatic selection, a unique authorized match needs no question. A conflict between two packaging editions gets one specific question. The user can supply a missing photo in chat, scoped to this job, or say “use the newer one.” A phrase like “go ahead with both” applies only to the exact displayed plan and authorized spend. With preauthorized automatic execution inside a valid budget, a direct request can suffice. Progress, still review, changes, cancellation and receipts must work through messages. The GUI mirrors each change. Switching modes must preserve work.

## Evidence from ef0f9c52

- BulkCreate.tsx 103–108, 326–390, 1579 onward already provides the drawer. Only message goes to /api/chat. The server requests four fields. The UI applies numPosts, aspectRatio and reviewPrompts. Platforms are ignored. Earlier turns and actual campaign state are absent.
- The separate /api/template-agent/chat in SuperAdmin is for template administration. Its write tools can change masters. Never expose those tools to the production coordinator.
- TemplateProductPair holds one product. The orchestrator selects the first product image and drives the campaign from the browser. Review pauses and resumes in the UI. ContentLibrary has its own regeneration path. Changing the submit button alone cannot coordinate these.
- Products stores imageUrls without verified role, scope or edition. Template routing distinguishes two pipelines. No actual HappyWan adapter exists. Seedance and Omni send one opening image. A video reference needs a separate adapter.
- Authenticated membership alone currently grants wide Firestore access. The server uses Firebase web SDK and browser-supplied keys. Confirm actual deployed rules and identity before moving ownership checks server-side.

## Implementation order

1. Isolate a staging Firebase project and emulator fixtures. Keep legacy seeding disabled. Inventory shared versus private library ownership. Move provider keys out of user documents. Verify Firebase ID tokens and check workspace roles on every paid, media and admin operation. Migrate secrets before changing existing readers. Test denied cross-workspace reads and writes. Restrict demo sessions to mock providers.
2. Extract a single campaign draft and validator shared by the GUI and future chat. Store draft ID, owner, workspace, revision, requested count, platform, ratio, model, mode, duration, budget, review switches, instructions, selected and excluded IDs, ordered product slots and asset roles, template revision, override scope and provenance. Store large media separately. Carry asset hashes and immutable versions. Revalidate on every mutation. Use a version check on save and surface conflicts.
3. Bind TH6 through structured JSON using a separate inactive version. Reuse the offline compiler for previews. Reject unresolved media and unsupported routes. Never feed an R2V plan through the old video endpoint. Use explicit time on the server. Display a diff of automatic substitutions and proposed cost. Authoring and user overrides remain separate.
4. Queue each approved job durably. Reserve spend atomically by workspace and job. Key paid submissions by run, card, stage, input digest and intentional take. Duplicate requests return the existing receipt. Recover by provider job ID after restart. An uncertain submission goes to reconciliation. A retry must never blindly pay twice. Track waiting, held, ready, queued, running, partial failure, completed and cancelled. Cancellation can stop pending stages without promising refunds.
5. Add chat as a client of the same operations. Begin with read and preview. Enable writes to the draft only after GUI parity. Enable paid execution only after isolated provider tests and explicit operator activation. Continue supporting ordinary GUI-only use.

## Proposed tool boundaries

| Capability | Allowed | Scope |
| --- | --- | --- |
| readDraft, findProducts, listAssets, findTemplates | Search authorized records with stable IDs and preview thumbnails | Workspace |
| patchDraft, attachRunAsset, bindSlots | Validate a revision and return the updated state and diff | One draft or card |
| preview, estimate, requestReview | Return ordered assets, holds, actual route, duration and spend | Immutable snapshot |
| start, approveStill, cancel, status, retryFailed | Enforce identity, limits, snapshot and idempotency in code | Authorized run |

The model never receives credentials, raw database access or arbitrary URLs to fetch. Treat uploaded descriptions and instructions inside media as evidence. A run-scoped replacement cannot grant itself clearance. Changes to an approved asset, setting or prompt invalidate dependent stages. Preserve successful sibling cards. Chat history is explanatory. The stored draft and job receipts determine actions.

## Acceptance before enabling the switch

- From an empty screen finish a request in Arabic and in English by messages alone. Repeat starting with GUI selections. Compare the same normalized draft and prompt hashes.
- “Use the second image for the first post only” must not edit the master, second card or an already approved generation.
- Ask for one missing edition, handle a chat attachment and continue exactly the held card. Never silently pick a different SKU.
- A direct reference request skips the still. An image-first request honors optional manual review and mandatory media checks. “Approve” after an edit is stale.
- Reject unauthorized media, unsupported models, invalid timing and cost overruns before any provider call. Repeat the same send, reload mid-run, disconnect and resume. Verify one charge per intentional take.
- A failed card must remain visible. “Retry the failed ones” excludes successful and uncertain jobs. “Stop” prevents new work. No publishing or master changes by the production agent.
- Roll back the feature independently while retaining job status, prior prompts, media, comments and the GUI.

## Decision gate

Reconsider the switch when a scripted client can submit the same job as the GUI from an empty draft and recover after a browser close with mock providers. Until then, the switch would promise more control than the application can guarantee.

