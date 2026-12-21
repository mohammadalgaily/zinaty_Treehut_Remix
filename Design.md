# Treehutshea - UI/UX Architecture & Technical Choices

This document outlines the UI/UX choices, design systems, and backend bug fixes applied to the Treehutshea Ad Production Automation platform.

## 1. Unified Fixed & Top Navigation Systems

### Problem addressed
* **Scrolling Fatigue**: In the Multi-Step "Bulk Create" wizard, a large catalog of products (or long list of generated ideas) forced users to scroll to the very bottom of the view to click "Next", "Sabiq (Back)", "Bulk Upload (CSV)", or "Generate".
* **CSS Fixed Position Quirks**: Using `fixed` positioning inside animated Framer Motion containers (`<motion.div>`) triggers modern browser behavior where the `transform` context overrides the viewport alignment. This caused the "fixed" bottom panel to render statically under the scrolled fold rather than float.

### Architectural Solution
We implemented a **Dual-Action Navigation System** to resolve this permanently:
1. **Header-Level Panel Bars**: Every step (Steps 1 to 4) now includes an elegant, high-contrast control bar nested directly at the top of the step card. This card features descriptive subtitles (e.g. "تم تحديد N منتج") alongside fully interactive, context-aware buttons like **Upload Bulk CSV**, **Next**, **Previous**, and **Generate Media**.
2. **Fixed Bottom Floating Bar**: Retained as a fallback with highly robust z-index handling to offer secondary controls for quick access as soon as the user finishes custom modifications.

---

## 2. Dynamic Video Delivery Recovery & ID Sanitization

### Problem addressed
* **400 Invalid Interaction Name Errors**: The Google GenAI SDK internally appends the resource path prefix `interactions/` when executing `.interactions.get(id)` or URL-encodes the slash character, converting `interactions/v1_<id>` into `interactions/interactions%2Fv1_<id>`. This caused video status polling and background dynamic recovery mechanisms to fail with `404` or `400` errors.

### Solution Design
We introduced a robust global sanitization utility function, `getCleanInteractionId(id)`, inside `server.ts`:
```typescript
function getCleanInteractionId(id: string): string {
  let clean = id;
  if (clean.startsWith('interactions/')) {
    clean = clean.substring('interactions/'.length);
  } else if (clean.startsWith('interactions-')) {
    clean = clean.substring('interactions-'.length);
  }
  if (clean.includes('interactions%2F')) {
    clean = clean.replace(/.*interactions%2F/, '');
  }
  if (clean.includes('interactions/')) {
    clean = clean.replace(/.*interactions\//, '');
  }
  return clean;
}
```
This utility automatically strips any redundant prefixes and extracts the pure unique interaction ID, guaranteeing faultless interaction retrieval under all conditions.

---

## 3. Product Library Seeding Safeguards

### Problem addressed
* **Unexpected Products in Library**: Both `BulkCreate.tsx` and `Products.tsx` contained automatic "mock database seeding" scripts. If the database was empty, these scripts automatically created three demo Arabic skincare products. The user interpreted this as a security issue or cross-tenant database leakage.

### Solution Design
We removed the auto-seeding blocks completely from:
* `src/pages/BulkCreate.tsx`
* `src/pages/Products.tsx`

Now, the database remains completely pristine and under user control. If the database is empty, the application handles it gracefully as an expected "empty state" rather than auto-populating mock entities.

---

## 4. Paradigm 1: Dynamic Collapsible Navigation Rail

### Problem addressed
* **Space Optimization on Desktops**: A fixed-width (256px) sidebar takes up valuable layout real estate on small-to-medium desktop screens, reducing the space available for complex dashboards, tables, and media creation timelines.
* **Responsive Visual Hierarchy**: Sidebar items must adapt cleanly across all devices—retaining maximum capability and structural beauty on desktop while translating into a mobile-first accessible flow on handhelds.

### Architectural Solution
We implemented **Paradigm 1 (Dynamic Collapsible Navigation Rail)** in `src/components/Layout.tsx`:
1. **Dynamic Collapsed State**: A spring-animated `motion.aside` width transition (`80px` to `256px`) with settings persisted in `localStorage` to respect the user's view preferences across sessions.
2. **RTL Edge Trigger**: Positioned a smooth-rotating absolute chevron toggle on the left edge of the right-sidebar to facilitate dynamic, tactile collapsible manipulation.
3. **Smart Hover Tooltips**: Designed interactive translucent tooltips featuring custom slide animations and right-pointing indicators (using `fixed` viewport positioning to eliminate overflow clipping) to display Arabic navigation titles instantly on hover when collapsed.
4. **Scrollbar Best Practices & RTL Alignment**: Eliminates native OS scrollbars (`no-scrollbar` class with `-webkit-scrollbar: none` & `scrollbar-width: none`) so no thick, unpolished browser scrollbar renders on the RTL left border. Features compact item padding (`py-2.5`) to maximize vertical fit and pins the user account footer at the bottom (`shrink-0 mt-auto`).
5. **Adaptive Mobile Drawer**: Integrated a full-screen sliding menu drawer using Framer Motion's `AnimatePresence` triggered via an elegant sticky header, keeping the app completely WCAG 2.1 AA accessible on mobile screens.

---

## 5. Dual-Pipeline Architecture (Gemini Omni Flash 1.2 & Seedance 2.5) & Generation Timestamp System

### Problem addressed
* **Multi-Model Template Coexistence**: Supporting both **Gemini Omni Flash 1.2 (`gemini-omni-1.2-flash`)** (26 templates, up to 15s durations at 720p via Interactions API) and **Seedance 2.5** (26 templates with 12–28s multi-shot durations) requires strict model-based template routing and preserving the uploaded Seedance 2.5 templates verbatim in Firestore without legacy overrides.
* **Permanent Media Storage & Generation Time Sorting**: Generated videos and images must be stored permanently in chunked Firestore storage (`firestore_media_storage`) and track exact generation timestamps (`imageGeneratedAt`, `videoGeneratedAt`) so users can view and sort assets in the Content Library by generation date and time.

### Architectural Solution
1. **Verbatim 26-Template Seeding & Isolation**: `server.ts` parses `/public/assets/aistudio/Tree_Hut_Seedance25_Import_e33df8b8.csv` verbatim and seeds all 26 `SD25-01`..`SD25-26` templates into `seedanceTemplates` tagged with `group: 'seedance'`, keeping them isolated from the 26 Gemini Omni Flash 1.2 templates (`group: 'omni'`).
2. **Gemini Omni Flash 1.2 Upgrade (`gemini-omni-1.2-flash`)**: `/api/generate-video` invokes `ai.interactions.create` with `model: 'gemini-omni-1.2-flash'` and `response_format: { type: 'video', aspect_ratio, duration: '${omniDurationSec}s', resolution: '720p' }`, automatically extracting target durations from prompt text (`3s` to `15s` in 1-second increments, defaulting to `10s`) and normalizing any legacy `gemini-omni-flash-preview` records seamlessly.
3. **Unified Agentic Adaptation**: `/api/generate-seedance-prompts` routes strictly to the selected model's 26-template pool and allows the AI Director agent to adapt product variables for the specific generation run while preserving each template's target duration and shot plan timestamps.
3. **Flexible Trigger Workflows**: Supports both two-stage generation (opening image first, then video generation in Content Library / Calendar) and optional one-step automatic video generation in Bulk Create (`autoGenerateVideo`).
4. **Generation Timestamps & Sorting**: Every generated image and video records `imageGeneratedAt` and `videoGeneratedAt` in ISO format, displayed with `tabular-nums` in the Content Library and sortable by newest/oldest generation time.

---

## 6. Template Governance, Split Feedback Telemetry, Version History & Roadmap Architecture

### Architectural Capabilities
1. **Multi-Stage Template Control & Template-First Mode (`RM-01`)**:
   - **Step 1 Mode Switcher**: Users can toggle between **Product-First Mode** (Select Products -> Configure Campaign) and **Template-First Mode** (Select 1 or more Templates -> Pair with Products for ad production or template testing). Users can also select templates inside `SuperAdmin` and launch directly into `BulkCreate` in Template-First Mode.
   - **Step 2 Template Selection Modes**: In Product-First Mode, users can choose between **Auto AI Pick**, **Selected Template Pool** (`allowedTemplateIds`), or **Per-Post Template Assignment** (`preferredTemplateId`).
   - **Step 3 Per-Card Override**: Each prompt card in Step 3 includes an inline template switcher and re-adaptation trigger.
   - **Strict Image-to-Video Coupling in Content Library**: Applying a new template in the Content Library Edit Modal adapts both `imagePrompt` and `videoPrompt` together and forces regenerating the Opening Image (`T=0`) before video regeneration is permitted, preventing visual/physical mismatch between the opening frame and motion script.
2. **Template Usage Tracking & Split Image/Video Ratings (`RM-02`)**:
   - Every generated post stores `templateId`, `templateName`, and `templateCode` and increments `usageCount` + `lastUsedAt` on the corresponding template in `seedanceTemplates`.
   - Content Library cards and feedback modals capture **separate 1–5 star ratings, structured diagnostic tags, and comments** for the **Opening Image (`T=0`)** (`imageRating`, `imageFeedbackTags`, `imageFeedback`) and the **Generated Video** (`videoRating`, `videoFeedbackTags`, `videoFeedback`), syncing aggregated averages (`imageAvgRating`, `videoAvgRating`, `ratedPostsCount`) to `seedanceTemplates`.
3. **Enriched Template Explorer & Version History/Restore (`RM-03`)**:
   - `src/lib/templateUtils.ts` parses structured metadata (`templateCode`, `targetDurationSec`, `shotCount`, `requiredVariables`, and separated `parsedImagePrompt` / `parsedVideoPrompt` preview blocks).
   - Every manual edit or AI Smart Fix in `SuperAdmin` automatically snapshots the previous template state into `versionHistory` and increments `version`, enabling 1-click restoration of any prior version.
4. **Standardized Roadmap Architecture (`ROADMAP.md` & `RM-04` / `RM-05`)**:
   - Phase 2 capabilities—**Multimodal Quality & Prompt Adherence Analysis (`RM-04`)** and **Feedback-Driven Iterative Template Optimization (`RM-05`)**—are documented in `/ROADMAP.md` and rendered in `SuperAdmin` and `ContentLibrary` as inactive preview components with standardized `قريباً — خارطة الطريق (Roadmap Future Feature)` badges.

