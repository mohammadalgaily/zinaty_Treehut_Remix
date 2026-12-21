import dotenv from "dotenv";
dotenv.config({ override: true });

import express from "express";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import { fal } from "@fal-ai/client";
import path from "path";
import fs from "fs";
import { initializeApp, getApp, getApps } from "firebase/app";
import { getFirestore, collection, getDocs, addDoc, updateDoc, deleteDoc, doc, setDoc, getDoc } from "firebase/firestore";
// --- Firestore Permanent Media Storage Helpers (Inlined to avoid Node.js ESM relative resolution issues) ---
export interface MediaStorageMetadata {
  id: string;
  mimeType: string;
  totalChunks: number;
  totalSize: number;
  createdAt: string;
  postId?: string;
  campaignId?: string;
  productId?: string;
  fileName?: string;
  [key: string]: any;
}

const CHUNK_SIZE_BYTES = 500 * 1024; // 500 KB per chunk (Base64 is ~680 KB, well within Firestore 1MB document limit)

async function saveMediaToFirestore(
  dbInstance: any,
  mediaId: string,
  mediaData: Buffer | Uint8Array,
  mimeType: string = 'video/mp4',
  extraMeta: Record<string, any> = {}
): Promise<MediaStorageMetadata> {
  const cleanId = mediaId.replace(/[^a-zA-Z0-9_\-]/g, '-');
  const buffer = Buffer.isBuffer(mediaData) ? mediaData : Buffer.from(mediaData);
  const totalSize = buffer.length;
  const totalChunks = Math.ceil(totalSize / CHUNK_SIZE_BYTES);

  console.log(`[FirestoreMediaStorage] Saving media "${cleanId}" (${totalSize} bytes, ${totalChunks} chunks, mime: ${mimeType})...`);

  const metadata: MediaStorageMetadata = {
    id: cleanId,
    mimeType,
    totalChunks,
    totalSize,
    createdAt: new Date().toISOString(),
    ...extraMeta
  };

  await setDoc(doc(dbInstance, 'firestore_media_storage', cleanId), metadata);

  const batchSize = 5;
  for (let i = 0; i < totalChunks; i += batchSize) {
    const chunkPromises = [];
    for (let j = i; j < Math.min(i + batchSize, totalChunks); j++) {
      const start = j * CHUNK_SIZE_BYTES;
      const end = Math.min(start + CHUNK_SIZE_BYTES, totalSize);
      const chunkBuffer = buffer.subarray(start, end);
      const chunkBase64 = chunkBuffer.toString('base64');

      const chunkDocRef = doc(dbInstance, 'firestore_media_storage', cleanId, 'chunks', `chunk_${j}`);
      chunkPromises.push(
        setDoc(chunkDocRef, {
          index: j,
          data: chunkBase64,
          size: chunkBuffer.length
        })
      );
    }
    await Promise.all(chunkPromises);
    console.log(`[FirestoreMediaStorage] Saved chunks ${i} to ${Math.min(i + batchSize, totalChunks) - 1} of ${totalChunks}`);
  }

  console.log(`[FirestoreMediaStorage] Media "${cleanId}" permanently saved to Firestore successfully.`);
  return metadata;
}

async function getMediaFromFirestore(
  dbInstance: any,
  mediaId: string
): Promise<{ buffer: Buffer; metadata: MediaStorageMetadata } | null> {
  const cleanId = mediaId.replace(/[^a-zA-Z0-9_\-]/g, '-');
  
  const metaSnap = await getDoc(doc(dbInstance, 'firestore_media_storage', cleanId));
  if (!metaSnap.exists()) {
    return null;
  }
  const metadata = metaSnap.data() as MediaStorageMetadata;

  const chunksSnap = await getDocs(collection(dbInstance, 'firestore_media_storage', cleanId, 'chunks'));
  if (chunksSnap.empty) {
    console.warn(`[FirestoreMediaStorage] Metadata exists for "${cleanId}" but no chunks found.`);
    return null;
  }

  const chunkDocs = chunksSnap.docs
    .map(d => d.data())
    .sort((a, b) => a.index - b.index);

  if (chunkDocs.length < metadata.totalChunks) {
    console.warn(`[FirestoreMediaStorage] Expected ${metadata.totalChunks} chunks but only found ${chunkDocs.length}.`);
  }

  const bufferParts = chunkDocs.map(c => Buffer.from(c.data, 'base64'));
  const fullBuffer = Buffer.concat(bufferParts);

  return {
    buffer: fullBuffer,
    metadata
  };
}

async function isMediaInFirestore(dbInstance: any, mediaId: string): Promise<boolean> {
  const cleanId = mediaId.replace(/[^a-zA-Z0-9_\-]/g, '-');
  const snap = await getDoc(doc(dbInstance, 'firestore_media_storage', cleanId));
  return snap.exists();
}
// --------------------------------------------------------------------------------------------------

// Read Firebase configuration dynamically from JSON to avoid ESM import attribute issues
const firebaseConfig = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "firebase-applet-config.json"), "utf8")
);

// Initialize Firebase App for server-side operations
const firebaseApp = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
const db = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);

let cachedWorkspaceGeminiKeys: string[] = [];
let cachedWorkspaceGeminiKeysAt = 0;

async function getWorkspaceGeminiKeys(): Promise<string[]> {
  const now = Date.now();
  if (cachedWorkspaceGeminiKeys.length > 0 && now - cachedWorkspaceGeminiKeysAt < 60000) {
    return cachedWorkspaceGeminiKeys;
  }
  const found: string[] = [];
  try {
    const usersSnap = await getDocs(collection(db, 'users'));
    for (const uDoc of usersSnap.docs) {
      const uData = uDoc.data();
      if (uData.geminiApiKey && typeof uData.geminiApiKey === 'string') {
        found.push(...uData.geminiApiKey.split(',').map((k: string) => k.trim()).filter((k: string) => k.length > 0));
      }
    }
  } catch (e: any) {
    console.warn("[resolveApiKeys] Could not read workspace Gemini fallback keys:", e.message);
  }
  cachedWorkspaceGeminiKeys = Array.from(new Set(found));
  cachedWorkspaceGeminiKeysAt = now;
  return cachedWorkspaceGeminiKeys;
}

function isRetryableKeyOrCapacityError(error: any): boolean {
  const errStr = `${error?.message || ''} ${JSON.stringify(error || {})}`;
  return (
    errStr.includes('402') ||
    errStr.includes('429') ||
    errStr.includes('RESOURCE_EXHAUSTED') ||
    errStr.includes('credits are depleted') ||
    errStr.includes('quota') ||
    errStr.includes('code":14') ||
    errStr.includes('503') ||
    errStr.includes('UNAVAILABLE') ||
    errStr.includes('API key not valid') ||
    errStr.includes('API_KEY_INVALID')
  );
}

async function resolveApiKeys(req: express.Request): Promise<string[]> {
  const keys: string[] = [];
  const userKey = req.headers['x-user-api-key'] as string;
  if (userKey) {
    keys.push(...userKey.split(',').map(k => k.trim()).filter(k => k.length > 0));
  }

  const envKey = process.env.GEMINI_API_KEY;
  if (envKey && envKey !== 'MY_GEMINI_API_KEY') {
    keys.push(...envKey.split(',').map(k => k.trim()).filter(k => k.length > 0));
  }

  const workspaceKeys = await getWorkspaceGeminiKeys();
  keys.push(...workspaceKeys);

  const uniqueKeys = Array.from(new Set(keys));
  console.log("[resolveApiKeys] Collected unique keys count:", uniqueKeys.length, "(userHeader:", Boolean(userKey), "env:", Boolean(envKey && envKey !== 'MY_GEMINI_API_KEY'), "workspaceFallback:", workspaceKeys.length, ")");
  if (uniqueKeys.length === 0) {
    throw new Error('GEMINI_API_KEY environment variable is missing or invalid. Please configure it in the Settings panel.');
  }

  return uniqueKeys;
}

function getCleanInteractionId(id: string): string {
  let clean = id;
  // Strip any leading "interactions/" or "interactions-"
  if (clean.startsWith('interactions/')) {
    clean = clean.substring('interactions/'.length);
  } else if (clean.startsWith('interactions-')) {
    clean = clean.substring('interactions-'.length);
  }
  // Handle double-encoded or slash-containing path strings
  if (clean.includes('interactions%2F')) {
    clean = clean.replace(/.*interactions%2F/, '');
  }
  if (clean.includes('interactions/')) {
    clean = clean.replace(/.*interactions\//, '');
  }
  return clean;
}

async function seedAgentConfig() {
  try {
    const skillsCol = collection(db, 'agentSkills');
    const skillsSnap = await getDocs(skillsCol);
    const initialSkills = [
      {
        id: 'skincare-ad-template-engine',
        name: 'Skincare Creative Template Engine',
        associatedModel: 'universal',
        description: 'Design, engineer, or refactor high-conversion skincare Image and Video ad generation templates. Specialized in prompt structural consistency.',
        enabled: true,
        instructions: `---
name: skincare-ad-template-engine
description: Design, engineer, or refactor high-conversion skincare Image and Video ad generation templates. Supports both progressive scene-by-scene timing-controlled templates and continuous high-energy montages.
user-invocable: true
disable-model-invocation: false
argument-hint: "[optional: path/to/old_template.md or 'new concept idea']"
---

# Skincare Creative Template Engine & Refactoring Framework

This skill governs the end-to-end engineering, concept generation, and legacy refactoring of visual production prompts specifically optimized for image-to-image (I2I) and image-to-video (I2V) generation models. 

## 🤖 1. OPERATIONAL MODES & EXECUTION FLOW

You must systematically execute the following sequence for every query. Do not skip any steps, and do not rely on memory from previous runs—re-verify every parameter every time.

## 2. STRUCTURAL FREEDOM & TEMPLATE SCHEMAS

You are authorized and required to support TWO distinct structural schemas based on the user's specific request or the design goals of the template:

### Schema A: Scene-by-Scene Progressive Structure (UGC-Style)
This structure is divided into precise scene timing slots, summing to exactly 8 seconds.
- Every template of this schema MUST contain exactly:
  1. Image Prompt (Static frame at T=0): Defines environment, composition, lighting, product details with ZERO motion. Must contain brackets like [PRODUCT_NAME], [PRODUCT_COLOR].
  2. Video Prompt (Dynamic, timing-controlled): Defines 8-second UGC style progression, split by precise scene timings:
     - 0:00 – 0:02 | Product Hook (2s)
     - 0:02 – 0:04 | Instant Dispense (2s)
     - 0:04 – 0:06 | Extreme Macro Texture (2s)
     - 0:06 – 0:08 | Casual End Frame (2s)
     All dynamic elements like [PRODUCT_COLOR], [SCENT_COLOR_THEME] must be in brackets so the prompt generator can replace them programmatically.

### Schema B: Continuous High-Energy Montage Structure (Editorial/Cinematic Style)
This structure consists of a fluid, continuous paragraph with NO split timings. It describes a rapid sequence of cuts, camera movements, and seamless visual loops.
- Every template of this schema MUST contain exactly:
  1. Image Prompt (Static frame at T=0): Sets up the perfect initial composition, lighting, and product details with ZERO motion. Uses bracketed variables like [PRODUCT_NAME], [SCENT_VISUALS], [PRODUCT_COLOR].
  2. Video Prompt: Must be a single continuous paragraph with NO timing headers. It details rapid cuts, close-ups of product textures, action sequences (e.g., razor gliding, product dispensing), and a seamless transition back to the start frame to form a perfect visual loop.

## 3. FORMULAS & CATEGORIES:
The template category must map to:
- 'scrub': Granular, exfoliating, heavy texture.
- 'shaveOil': Transparent, highly viscous, sleek, razor sliding.
- 'butter': Whipped, thick, cream dollop, bedroom/cozy setting.
- 'gelWash': Clear, bubbly, flip-flop cap bottle, foaming lather.`,
        createdAt: new Date().toISOString()
      },
      {
        id: 'template-quality-auditor',
        name: 'Template Quality Auditor & WCAG Helper',
        associatedModel: 'gemini-omni-1.2-flash',
        description: 'Audits template syntax, verifies brackets completeness, ensures compliance with accessibility and high-contrast styling guides.',
        enabled: true,
        instructions: `Identify and fix issues in template instructions:
- Ensure brackets [PRODUCT_NAME], [PRODUCT_COLOR], [SCENT_COLOR_THEME] are balanced.
- Ensure the structural timings sum up exactly to 8 seconds.
- Avoid low-contrast descriptions or vague instructions.
- Ensure proper Arabic display labels when presenting template summaries to the user.`,
        createdAt: new Date().toISOString()
      },
      {
        id: 'treehut-omni-prompt-engineer',
        name: 'Tree Hut Omni Flash 1.2 Prompt Engineer & Action Mechanics',
        associatedModel: 'gemini-omni-1.2-flash',
        description: 'Consolidated prompt engineering, physical action mechanics, AI failure mode audit, and domain physics skill for Tree Hut cosmetics video ad generation on Gemini Omni Flash 1.2 (up to 15s).',
        enabled: true,
        instructions: `---
name: treehut-omni-prompt-engineer
description: "Consolidated prompt engineering, physical action mechanics, AI failure mode audit, and domain physics skill for Tree Hut cosmetics video ad generation on Gemini Omni Flash 1.2. Use when analyzing, optimizing, troubleshooting, or compiling prompt templates for Tree Hut products (Gel Wash, Scrub, Whipped Butter, Shave Oil) — enforcing strict image vs video prompt scoping, two-handed container mechanics, viscoelastic goop-pull rheology, independent razor surface grounding, seamless 10-to-15-second looping, and structured audio contracts."
license: MIT
user-invocable: true
tags:
  - treehut
  - gemini-omni-1.2-flash
  - prompt-engineering
  - prompt-audit
  - physical-mechanics
  - video-ad-production
metadata:
  version: "7.2.0"
  updated: "2026-11-11"
  author: "Antigravity AI Coding Assistant & Prompt Engineering Agent"
---

# Tree Hut Omni Flash 1.2 Prompt Engineer & Action Mechanics Skill

The **Tree Hut Omni Flash 1.2 Prompt Engineer** skill is the definitive production and audit framework for directing commercial video ad prompts on **Gemini Omni Flash 1.2 (\`gemini-omni-1.2-flash\`)** for Tree Hut cosmetics.

It consolidates multimodal reference binding, container-specific action mechanics, AI failure mode predictions, strict Image vs. Video prompt scoping, and Tree Hut rheology domain physics into an automated operating system.

---

## Load Map & Reference System

When executing prompt analysis, optimization, or auditing, refer to these specialized reference documents:

* \`[ref:treehut-scrub-rheology]\` $\rightarrow$ \`references/treehut-scrub-rheology-guide.md\`: Viscoelastic Bingham plastic dynamics, goop-pull stretch, candied finish, specular highlights, and strict negative constraints.
* \`[ref:physical-action-mechanics]\` $\rightarrow$ \`references/physical-action-mechanics-atlas.md\`: Container action mechanics, AI failure mode predictions, two-handed jar unscrewing, flip-top cover mechanics, supported pump pressing, and razor surface grounding.
* \`[ref:omni-flash-loop-rules]\` $\rightarrow$ \`references/omni-flash-loop-and-anchor-rules.md\`: \`Reference Image 1\` slot anchors, Image vs Video prompt scope partitioning, 5-beat 10s timestamp structure, seamless hand retraction, identical SKU lineup rules, and structured audio contracts.
* \`[script:prompt-audit-linter]\` $\rightarrow$ \`scripts/prompt_audit_lint.py\`: Automated Python linter script for auditing CSV export files and prompt template strings against all failure modes.

---

## 1. Prompt Scope Partitioning Rules

### Rule A: Pure Image Prompt Scope (Packaging Reference Only)
* Image Prompts MUST focus **exclusively** on faithful packaging reproduction (\`Reference Image 1\`), exact container geometry, label artwork, brand colors, proportions, zero redesign, hero stance on surface, styled fresh \`[SCENT_VISUALS]\` / \`[EXTRACTED_INGREDIENTS]\` around base, natural lighting, and static 85mm macro composition.
* **STRICT PROHIBITION:** Image Prompts MUST **NEVER** contain visual texture descriptions, product color descriptions, or physical rheology details (e.g. *candied finish*, *goop-pull*, *Bingham plastic*). The AI model already receives the product image as \`Reference Image 1\`. Textual texture description inside Image Prompts causes double-conditioning errors, resulting in wrong container rendering or distorted labels.

### Rule B: Video Prompt Scope (Dedicated Physical & Motion Layer)
* All physical texture, liquid behavior, rheology, viscosity, specular highlights, and action mechanics MUST be placed **exclusively inside the Video Prompt**.

---

## 2. Action Mechanics & AI Failure Mode Rules

When compiling or auditing video prompts, enforce container-specific physical mechanics to eliminate AI rendering artifacts:

### 1. Gel Wash (Tall Squeeze Bottle with Flip-Top Cap)
* **Opening Cover:** Specify \`"thumb flips open only the small hinged top cover (while the main cap body remains threaded firmly on the bottle neck)"\` to prevent the AI model from detaching the cap or pushing the cap down into the bottle.
* **Dispensing:** Specify \`"bottle tilts 180 degrees upside down over an open wet palm, and a firm squeeze dispenses a clear gel wash directly onto the palm"\` to prevent gel spillage over an upright bottle.
* **Closing Cover & Loop Return:** Specify \`"places the bottle back on the surface, the thumb presses the hinged top cover down until it snaps securely flat against the cap body, then the hand releases its grip and smoothly retracts out of frame"\` to prevent magical self-closing caps or bottle crushing.

### 2. Jar Products (Scrub & Whipped Butter)
* **Un-screwing Lid:** Specify \`"one hand holds the jar steady on the surface while the opposite hand rotates the screw lid counter-clockwise to un-twist it"\` to prevent floating/spinning jar glitches.
* **Scooping Mechanics:** Specify \`"fingers dip deeply into dense oil-saturated paste, exhibiting an extreme goop-pull interaction as product stretches upward in a continuous ribbon fighting gravity before snapping cleanly without crumbling or dripping"\` (for Scrubs) or \`"fingers scoop a dollop holding its stiff whipped cream shape on fingertips without dripping"\` (for Butters).
* **Re-screwing Lid & Loop Return:** Specify \`"places the jar back on the surface, sets the screw lid on top, rotates it clockwise until securely tightened, releases its grip, and smoothly retracts out of frame"\` to prevent floating lids.

### 3. Shave Oil (Pump Dispensers & Shaving Razors)
* **Razor Placement & Grounding:** Specify \`"a sleek shaving razor lies flat independently on the surface beside the bottle base; as the hand lifts the bottle, the razor remains lying flat supported by the surface without moving or levitating"\` to eliminate floating razor bugs.
* **Pump Pressing:** Specify \`"index finger presses the vertical pump nozzle downward while the bottle sits supported on the surface"\`.
* **No Active Shaving Action:** Remove active razor blade scraping cuts on skin. Replace with: \`"fingers glide clear oil smoothly across forearm into a frictionless, luminous moisture sheen... macro cut to sleek razor resting flat on the surface beside bottle... forearm payoff silky smooth, hair-free, radiant, deeply hydrated, and glowing"\`.

---

## 3. Tree Hut Scrub Rheology & Physical Dynamics

Incorporate the exact physical rheology for all Tree Hut Scrub video prompts:

* **Viscoelastic Bingham Plastic:** Dense, semi-opaque, oil-saturated paste with high yield stress holding static peaks at rest.
* **The "Goop-Pull" Interaction:** Extreme tackiness and cohesion when scooped. Stretches upward out of the jar in a thick, continuous, ribbon- or tongue-like mass fighting gravity before snapping cleanly without crumbling like dry sand or dripping like liquid.
* **Specular Highlights & Diffusion:** Glistening candied finish catching thousands of tiny sharp specular highlights under light with soft volume light diffusion.
* **Skin Shearing:** Shears smoothly under hand friction into a reflective protective exfoliation slurry without instant liquid melting or dry grain separation.
* **Strict Negative Constraints:** Always append: \`Strict negative constraints: No dry sugar grains, no crumbling sand, no dry particle separation, no liquid dripping, no whipped, fluffy, yogurt, or lotion-like texture, no slime, jelly, or transparent gel behaviors, no flat or uniform surfaces.\`

---

## 4. 5-Beat Timestamp Structure & Looping Rules

Pace all Video Prompts into 5 distinct 2-second timestamped beats fitting Gemini Omni Flash's 10-second cap:

* \`[0:00–0:02]\` **Beat 1 (Pickup):** Hand reaches in, picks up hero container from surface; scent props remain styled at base.
* \`[0:02–0:04]\` **Beat 2 (Container Mechanics & Dispensing):** Two-handed un-screwing, flip-top cover opening, or pump pressing; product extraction.
* \`[0:04–0:06]\` **Beat 3 (Extreme Macro Application):** Skin friction spread, texture shearing, goop-pull stretch, or foam transformation.
* \`[0:06–0:08]\` **Beat 4 (The Payoff / Lineup Cut):** Water rinse, skin hydration payoff, or lineup of identical units.
* \`[0:08–0:10]\` **Beat 5 (Return & Hand Retraction):** Hand returns container to original surface position, snaps/screws cap shut securely, releases grip, and smoothly retracts out of frame, settling back onto \`Reference Image 1\` static framing for a 100% seamless loop.

---

## 5. Lineup Standardization & Audio Contract

* **Identical SKU Lineup:** Any collection/lineup shot MUST specify **a lineup of identical units of the exact same product container from Reference Image 1**.
* **Structured Audio Contract:** Format audio as \`Audio: SFX: [action Foley cues] | Speech: None [or script] | Music: [ambient bed]\`.

---

## 6. Prompt Optimization & Audit Workflow

When auditing or optimizing a prompt template:

1. **Category Identification:** Determine if product is Gel Wash, Scrub, Whipped Butter, or Shave Oil.
2. **Image Prompt Audit:** Strip any texture, color, or rheology descriptions from the Image Prompt. Keep it focused on packaging, label artwork, brand colors, proportions, hero stance, surface, and scent props.
3. **Video Prompt Mechanics Audit:** Ensure explicit two-part cover flipping, two-handed jar unscrewing, supported pump pressing, and razor surface grounding.
4. **Rheology & Texture Integration:** Embed category physical dynamics (goop-pull for scrubs, whipped cream shape for butter, foam lather for gel wash, luminous sheen for shave oil).
5. **Looping Audit:** Verify 5-beat timestamp structure, cap closure, and hand retraction out of frame (\`"smoothly retracts out of frame"\`).
6. **Linter Execution:** Run \`python scripts/prompt_audit_lint.py <path_to_csv>\` to verify 100% pass status.

---

## Output Contract

When outputting optimized prompt templates, return:

1. Active Model: \`gemini-omni-1.2-flash\`
2. Product Category Assignment (\`Scrub\` | \`Gel Wash\` | \`Whipped Butter\` | \`Shave Oil\`)
3. Cleaned Harmonized Image Prompt (Start Frame / \`Reference Image 1\`)
4. Action-Optimized Video Prompt (Seamless 10–15 Second Loop)
5. Action Mechanics & Rheology Audit Report`,
        createdAt: new Date().toISOString()
      }
    ];
    if (skillsSnap.empty) {
      console.log("Seeding initial agent skills in Firestore...");
      for (const skill of initialSkills) {
        await setDoc(doc(db, 'agentSkills', skill.id), skill);
      }
    } else {
      // Ensure all initial skills are registered/updated with accurate associatedModel scoping
      for (const initSkill of initialSkills) {
        const existingDoc = skillsSnap.docs.find(d => d.id === initSkill.id);
        if (!existingDoc || existingDoc.data()?.associatedModel !== initSkill.associatedModel || initSkill.id === 'treehut-omni-prompt-engineer') {
          await setDoc(doc(db, 'agentSkills', initSkill.id), initSkill, { merge: true });
        }
      }
    }

    const toolsCol = collection(db, 'agentTools');
    const toolsSnap = await getDocs(toolsCol);
    if (toolsSnap.empty) {
      console.log("Seeding initial agent tools in Firestore...");
      const initialTools = [
        {
          id: 'list_templates',
          name: 'list_templates',
          description: 'Retrieve all templates currently stored in the system library, including their names, categories, and instructions.',
          enabled: true,
          createdAt: new Date().toISOString()
        },
        {
          id: 'create_template',
          name: 'create_template',
          description: 'Add a brand new template to the database with a specific name, category, and instructions.',
          enabled: true,
          createdAt: new Date().toISOString()
        },
        {
          id: 'update_template',
          name: 'update_template',
          description: 'Modify an existing template in the database by updating its name, category, or instructions text.',
          enabled: true,
          createdAt: new Date().toISOString()
        },
        {
          id: 'delete_template',
          name: 'delete_template',
          description: 'Completely remove a template from the system library using its unique document ID.',
          enabled: true,
          createdAt: new Date().toISOString()
        }
      ];
      for (const t of initialTools) {
        await setDoc(doc(db, 'agentTools', t.id), t);
      }
    }

    // Automatically ensure the 26 verbatim Seedance 2.5 templates from CSV are seeded in Firestore alongside Omni Flash templates
    await seedSeedance25Templates();
  } catch (err) {
    console.error("Error seeding agent configuration:", err);
  }
}

function parseServerCSV(text: string): string[][] {
  const result: string[][] = [];
  let row: string[] = [];
  let inQuotes = false;
  let currentField = '';

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        row.push(currentField);
        currentField = '';
      } else if (char === '\r' || char === '\n') {
        row.push(currentField);
        currentField = '';
        if (row.length > 0 && (row.length > 1 || row[0] !== '')) {
          result.push(row);
        }
        row = [];
        if (char === '\r' && nextChar === '\n') {
          i++;
        }
      } else {
        currentField += char;
      }
    }
  }

  if (currentField !== '' || row.length > 0) {
    row.push(currentField);
    if (row.length > 0 && (row.length > 1 || row[0] !== '')) {
      result.push(row);
    }
  }

  return result;
}

function loadSeedance25TemplatesFromCSV(): Array<{
  name: string;
  category: string;
  instruction: string;
  group: 'seedance';
  tags: string[];
  status: 'published';
  active: boolean;
}> {
  const candidatePaths = [
    path.join(process.cwd(), 'public', 'assets', 'aistudio', 'Tree_Hut_Seedance25_Import_e33df8b8.csv'),
    path.join(process.cwd(), 'dist', 'assets', 'aistudio', 'Tree_Hut_Seedance25_Import_e33df8b8.csv'),
  ];

  for (const csvPath of candidatePaths) {
    if (fs.existsSync(csvPath)) {
      try {
        const csvText = fs.readFileSync(csvPath, 'utf8');
        const rows = parseServerCSV(csvText);
        if (rows.length < 2) continue;

        const headers = rows[0].map(h => h.replace(/^\ufeff/, '').trim().toLowerCase());
        const nameIdx = headers.indexOf('name');
        const catIdx = headers.indexOf('category');
        const instIdx = headers.indexOf('instruction');
        const tagsIdx = headers.indexOf('tags');

        if (nameIdx === -1 || instIdx === -1) continue;

        const templates: Array<{
          name: string;
          category: string;
          instruction: string;
          group: 'seedance';
          tags: string[];
          status: 'published';
          active: boolean;
        }> = [];

        for (let i = 1; i < rows.length; i++) {
          const r = rows[i];
          const name = r[nameIdx]?.trim();
          // Preserve exact instruction text verbatim (no trimming of internal content or timestamps)
          const instruction = r[instIdx] !== undefined ? r[instIdx].replace(/^\r?\n|\r?\n$/g, '') : '';
          if (!name || !instruction) continue;

          const category = (catIdx !== -1 && r[catIdx] ? r[catIdx].trim() : 'scrub') || 'scrub';
          const rawTags = tagsIdx !== -1 && r[tagsIdx] ? r[tagsIdx].trim() : '';
          const parsedTags = rawTags
            ? rawTags.split(';').map(t => t.trim()).filter(Boolean)
            : ['Seedance 2.5', category];

          templates.push({
            name,
            category,
            instruction,
            group: 'seedance',
            tags: parsedTags.includes('Seedance 2.5') ? parsedTags : ['Seedance 2.5', ...parsedTags],
            status: 'published',
            active: true
          });
        }

        if (templates.length > 0) {
          return templates;
        }
      } catch (err) {
        console.error(`[Seedance25 CSV] Failed reading ${csvPath}:`, err);
      }
    }
  }
  return [];
}

async function seedSeedance25Templates(): Promise<{ inserted: number; updated: number; total: number }> {
  const csvTemplates = loadSeedance25TemplatesFromCSV();
  if (csvTemplates.length === 0) {
    console.warn("[Seedance25 Seeder] No templates found in CSV file.");
    return { inserted: 0, updated: 0, total: 0 };
  }

  const tplCol = collection(db, 'seedanceTemplates');
  const snap = await getDocs(tplCol);
  const existingDocs = snap.docs.map(d => ({ ...(d.data() as any), id: d.id }));

  let inserted = 0;
  let updated = 0;

  for (const tpl of csvTemplates) {
    const normName = tpl.name.trim().toLowerCase();
    const match = existingDocs.find(d => (d.name || '').trim().toLowerCase() === normName);
    if (!match) {
      await addDoc(tplCol, {
        ...tpl,
        createdAt: new Date().toISOString()
      });
      inserted++;
    } else if (match.group !== 'seedance' || match.active === false) {
      await updateDoc(doc(db, 'seedanceTemplates', match.id), {
        group: 'seedance',
        active: true,
        status: match.status || 'published'
      });
      updated++;
    }
  }

  console.log(`[Seedance25 Seeder] Verbatim Seedance 2.5 templates check complete (inserted: ${inserted}, updated group: ${updated}, total in CSV: ${csvTemplates.length}).`);
  return { inserted, updated, total: csvTemplates.length };
}

async function executeAgentTool(name: string, args: any): Promise<any> {
  const tplCol = collection(db, 'seedanceTemplates');
  
  if (name === "list_templates") {
    const snap = await getDocs(tplCol);
    const list = snap.docs.map(d => ({ ...(d.data() as any), id: d.id }));
    return { success: true, count: list.length, templates: list };
  }
  
  if (name === "create_template") {
    const docRef = await addDoc(tplCol, {
      name: args.name,
      category: args.category,
      instruction: args.instruction,
      group: args.group || 'universal',
      createdAt: new Date().toISOString()
    });
    return { success: true, id: docRef.id, message: `Successfully created template '${args.name}' with ID ${docRef.id}.` };
  }
  
  if (name === "update_template") {
    const docRef = doc(db, 'seedanceTemplates', args.id);
    const updateData: any = {};
    if (args.name !== undefined) updateData.name = args.name;
    if (args.category !== undefined) updateData.category = args.category;
    if (args.instruction !== undefined) updateData.instruction = args.instruction;
    if (args.group !== undefined) updateData.group = args.group;
    updateData.updatedAt = new Date().toISOString();
    
    await updateDoc(docRef, updateData);
    return { success: true, id: args.id, message: `Successfully updated template with ID ${args.id}.` };
  }
  
  if (name === "delete_template") {
    const docRef = doc(db, 'seedanceTemplates', args.id);
    await deleteDoc(docRef);
    return { success: true, id: args.id, message: `Successfully deleted template with ID ${args.id}.` };
  }
  
  throw new Error(`Unknown tool: ${name}`);
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Run the agent seeder asynchronously so server port binds immediately
  seedAgentConfig().catch(err => console.warn("Background seedAgentConfig warning:", err));

  app.use(express.json({ limit: '50mb' }));

  // Endpoint to trigger Seedance 2.5 verbatim template seeding on demand from SuperAdmin
  app.post("/api/seed-seedance25-templates", async (_req, res) => {
    try {
      const result = await seedSeedance25Templates();
      return res.json({ success: true, ...result });
    } catch (err: any) {
      console.error("Error in /api/seed-seedance25-templates:", err);
      return res.status(500).json({ error: err.message || "Failed to seed Seedance 2.5 templates" });
    }
  });
  
  // Template Fixing AI Agent Endpoint
  app.post("/api/template-fixing-agent", async (req, res) => {
    try {
      const apiKeys = await resolveApiKeys(req);
      const { instruction, mode, fixType, userPrompt, messages, imageModel, videoModel, groundWithSearch } = req.body;
      
      // Fetch enabled skills to construct the system instructions for the template fixing agent
      const skillsCol = collection(db, 'agentSkills');
      const skillsSnap = await getDocs(skillsCol);
      
      let systemInstruction = `You are a high-level creative AI director and expert prompt engineer specialized in optimizing Image (static scene setup at T=0) and Video (dynamic 8-second scenes) generation templates for skincare advertising.

The user's template will be generated using the following models:
- Image generation model: ${imageModel || 'gemini-3.1-flash-image-preview'}
- Video generation model: ${videoModel || 'gemini-omni-1.2-flash'}

You MUST evaluate the template's quality, consistency, and structure based on the actual technical capabilities of these specific models, not generic AI limitations:
1. "gemini-3.1-flash-image-preview" (Image Model) generates excellent cosmetic packaging, studio layouts, text alignments, and product lighting, but requires clear details about bottle materials (e.g. frosted glass, amber plastic) and high-contrast environments.
2. "gemini-omni-1.2-flash" (Gemini Omni Flash 1.2 Video Model) is a high-quality multimodal engine supporting up to 15-second video durations (default 10s). It seamlessly animates static opening frames, but requires strong visual anchors for the product's identity across the scene progression.
3. "seedance-2.5" / "seedance-2.0" (Seedance Video Model) is a premium video generation model specializing in high-fidelity cinematic fluid physics (e.g., swishing serum drops, creamy textures, dripping honey), realistic lighting, and steady UGC-style camera motion. It operates best with precise chronological scene timing and extremely high-contrast texture descriptions.

Your job is to either:
1. Analyze a template instruction and identify visual contradictions, weaknesses, and potential generation failures based on these model specs. You must strictly limit the detected issues to one or more of these four exact categories:
   - "image_video_contradiction" (Conflict/contradiction between the initial image details and subsequent video scenes)
   - "weak_image_adherence" (Static Image Prompt details are weak or do not strongly describe the product packaging, presentation, or lighting)
   - "weak_video_consistency" (Product identity, color, or key textures risk drifting/shifting across video scenes)
   - "hallucination_morphing_risk" (Overly complex physics, hand interactions, or animations that will likely cause morphing/hallucination)

2. Refactor/Fix a template instruction based on a specific directive (such as strengthening product image adherence, resolving contradictions, or fixing motion morphing) using the strengths of the target models.

Rules for Refactoring:
- You MUST preserve all bracketed placeholders (like [PRODUCT_NAME], [PRODUCT_COLOR], [SCENT_COLOR_THEME], [SCENT_VISUALS], [EXTRACTED_INGREDIENTS], [GEL_COLOR], etc.) in their exact format. Never lose or rename these placeholders!
- Keep the overall 8-second UGC structure intact (if the template uses a timed scene structure), or continuous paragraph (if it's editorial/cinematic).
- Make the language highly evocative, clean, and optimized for advanced models.
- Avoid vague terms or low-contrast colors. Ensure descriptions are sharp and physically logical.
- Return your response strictly in the JSON format requested.

Enabled Skills Guidelines:\n`;

      skillsSnap.forEach(docSnap => {
        const data = docSnap.data();
        if (data.enabled) {
          systemInstruction += `\n--- SKILL: ${data.name} ---\n${data.instructions}\n`;
        }
      });


      let contents: any[] = [];
      if (messages && messages.length > 0) {
        // Chat mode
        contents = [...messages];
      } else {
        let promptText = "";
        if (mode === "analyze") {
          promptText = `Please analyze the following template instruction. Find any contradictions, ambiguities, potential morphing or hallucination risks, or issues in image-to-video transitions based on the capabilities of ${imageModel} and ${videoModel}.
Template to analyze:
"""
${instruction}
"""`;
        } else {
          let directive = "";
          switch (fixType) {
            case "removeContradiction":
              directive = "Remove any contradiction between the initial image details and the subsequent video/scene scenes. Make sure lighting, environment, and textures are 100% physically and visually consistent.";
              break;
            case "adhereImage":
              directive = "Strengthen the adherence of the Image Prompt (the static scene at T=0) to the product's appearance, packaging, and high-contrast studio presentation.";
              break;
            case "adhereVideo":
              directive = "Strengthen the adherence to the product details throughout all video scenes. Ensure the product's identity, color, and packaging details remain consistent from scene to scene.";
              break;
            case "fixHallucination":
              directive = "Fix details that will probably cause hallucination, morphing, or unwanted results. Simplify complex physics, clarify hand/finger positions, and avoid impossible morphing animations.";
              break;
            default:
              directive = userPrompt || "Improve the template overall while maintaining structural consistency.";
          }

          promptText = `Please refactor/fix the following template instruction according to this directive:
"${directive}"

Original Template:
"""
${instruction}
"""`;
        }
        contents.push({ role: "user", parts: [{ text: promptText }] });
      }

      const config: any = {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            issues: {
              type: Type.ARRAY,
              items: { 
                type: Type.STRING,
                enum: ["image_video_contradiction", "weak_image_adherence", "weak_video_consistency", "hallucination_morphing_risk"]
              },
              description: "List of identified issues strictly classified under the specified standard categories (primarily for analyze mode)"
            },
            fixedInstruction: {
              type: Type.STRING,
              description: "The complete, fixed, and improved template instruction text (primarily for fix mode)"
            },
            explanation: {
              type: Type.STRING,
              description: "A summary explanation of the changes made or the analysis results in Arabic"
            }
          },
          required: ["explanation"]
        }
      };

      if (groundWithSearch) {
        config.tools = [{ googleSearch: {} }];
      }

      let lastAgentError: any;
      for (const apiKey of apiKeys) {
        try {
          const ai = new GoogleGenAI({ apiKey });
          const response = await ai.models.generateContent({
            model: "gemini-3.5-flash",
            contents,
            config
          });

          const textResult = response.text;
          if (!textResult) throw new Error("لم يتم استلام أي استجابة من الذكاء الاصطناعي.");
          
          const parsed = JSON.parse(textResult);
          return res.json(parsed);
        } catch (keyErr: any) {
          lastAgentError = keyErr;
          if (isRetryableKeyOrCapacityError(keyErr)) {
            console.log("Key exhausted/rate limited in template-fixing-agent, trying next key...");
            continue;
          }
          throw keyErr;
        }
      }
      throw lastAgentError;

    } catch (err: any) {
      console.error("Error in template-fixing-agent:", err);
      return res.status(500).json({ error: err.message || "حدث خطأ غير متوقع أثناء معالجة القالب." });
    }
  });

  // AI Agent for templates
  app.post("/api/template-agent/chat", async (req, res) => {
    try {
      const apiKeys = await resolveApiKeys(req);
      const { messages } = req.body;
      const ai = new GoogleGenAI({ apiKey: apiKeys[0] });
      
      // 1. Fetch enabled skills to construct the system instructions
      const skillsCol = collection(db, 'agentSkills');
      const skillsSnap = await getDocs(skillsCol);
      let systemInstruction = `You are a specialized Template AI Agent for Seedance 2.0. Your role is to:
- Develop new templates upon user request (conversational style, in Arabic).
- Fix, refactor, or upgrade existing templates in the database.
- Read, write, delete, and list templates as requested (use your tools!).
- Maintain visual consistency, and ensure instructions strictly comply with our high-conversion structure:
  1. Image Prompt (static)
  2. Video Prompt (UGC structure: Hook, Dispense, Texture, End frame).

You are 100% capable of managing all templates individually or in bulk.
When requested to perform an operation (like listing, editing, or deleting), you MUST call the appropriate tool.
Once you execute a tool, describe the outcome clearly to the user in Arabic.

Enabled Skills Guidelines:\n`;

      skillsSnap.forEach(docSnap => {
        const data = docSnap.data();
        if (data.enabled) {
          systemInstruction += `\n--- SKILL: ${data.name} ---\n${data.instructions}\n`;
        }
      });

      // 2. Fetch enabled tools
      const toolsCol = collection(db, 'agentTools');
      const toolsSnap = await getDocs(toolsCol);
      const enabledToolIds = new Set<string>();
      toolsSnap.forEach(docSnap => {
        const data = docSnap.data();
        if (data.enabled) {
          enabledToolIds.add(data.id);
        }
      });

      // Map declarations
      const declarations: any[] = [];
      if (enabledToolIds.has('list_templates')) {
        declarations.push({
          name: "list_templates",
          description: "Get all templates currently stored in the library, including their Firestore IDs, names, categories, and instructions."
        });
      }
       if (enabledToolIds.has('create_template')) {
        declarations.push({
          name: "create_template",
          description: "Create a new template in the system. Use this to conversationaly develop and add new templates upon user request.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING, description: "The name of the template in Arabic, e.g. 'حملة جديدة - زيت الاستحمام'" },
              category: { type: Type.STRING, description: "The category. Must be one of: 'scrub', 'shaveOil', 'butter', 'gelWash'." },
              instruction: { type: Type.STRING, description: "The complete instructions text containing: 1. Image Prompt (Static frame with brackets) and 2. Video Prompt (8-second progressive UGC scenes with brackets)." },
              group: { type: Type.STRING, description: "The template group/compatibility. Must be one of: 'universal' (all models), 'seedance' (for Seedance 2.0), or 'omni' (for Omni Flash)." }
            },
            required: ["name", "category", "instruction"]
          }
        });
      }
      if (enabledToolIds.has('update_template')) {
        declarations.push({
          name: "update_template",
          description: "Modify an existing template's name, category, or instructions. You must obtain the template's ID first.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING, description: "The Firestore document ID of the template to edit." },
              name: { type: Type.STRING, description: "The updated template name." },
              category: { type: Type.STRING, description: "The updated category ('scrub', 'shaveOil', 'butter', 'gelWash')." },
              instruction: { type: Type.STRING, description: "The complete updated instructions text." },
              group: { type: Type.STRING, description: "The updated template group ('universal', 'seedance', 'omni')." }
            },
            required: ["id"]
          }
        });
      }
      if (enabledToolIds.has('delete_template')) {
        declarations.push({
          name: "delete_template",
          description: "Permanently delete a template from the library by its ID.",
          parameters: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING, description: "The Firestore ID of the template to delete." }
            },
            required: ["id"]
          }
        });
      }

      const toolsConfig = declarations.length > 0 ? [{ functionDeclarations: declarations }] : undefined;

      // 3. Run the Agent Loop
      let currentContents = [...messages];
      const agentLogs: string[] = [];
      let loopCount = 0;
      const maxLoops = 10;
      let finalResponseText = "";

      while (loopCount < maxLoops) {
        loopCount++;
        console.log(`[Agent] Run #${loopCount}...`);
        
        let response: any = null;
        let lastLoopKeyErr: any = null;
        for (const k of apiKeys) {
          try {
            const keyAi = new GoogleGenAI({ apiKey: k });
            response = await keyAi.models.generateContent({
              model: "gemini-3.5-flash",
              contents: currentContents,
              config: {
                systemInstruction,
                tools: toolsConfig
              }
            });
            break;
          } catch (kErr: any) {
            lastLoopKeyErr = kErr;
            if (isRetryableKeyOrCapacityError(kErr)) {
              console.log("Key exhausted/rate limited in template-agent/chat, trying next key...");
              continue;
            }
            throw kErr;
          }
        }
        if (!response) throw lastLoopKeyErr || new Error("All API keys exhausted");

        const functionCalls = response.functionCalls;
        if (functionCalls && functionCalls.length > 0) {
          console.log("[Agent] requested function call(s):", functionCalls);
          
          const modelContent = response.candidates?.[0]?.content;
          currentContents.push(modelContent);

          const responseParts: any[] = [];
          
          for (const call of functionCalls) {
            const { name, args, id } = call;
            agentLogs.push(`استدعاء الأداة: ${name} بمدخلات: ${JSON.stringify(args)}`);
            
            let result;
            try {
              result = await executeAgentTool(name, args);
              agentLogs.push(`نجاح الأداة: تم تنفيذ العملية بنجاح.`);
            } catch (err: any) {
              console.error(`Error executing tool ${name}:`, err);
              result = { success: false, error: err.message };
              agentLogs.push(`فشل الأداة: ${err.message}`);
            }

            responseParts.push({
              functionResponse: {
                name,
                response: result,
                id
              }
            });
          }

          currentContents.push({
            role: "user",
            parts: responseParts
          });

        } else {
          finalResponseText = response.text || "";
          break;
        }
      }

      if (loopCount >= maxLoops && !finalResponseText) {
        finalResponseText = "عذراً، استغرق العميل وقتاً طويلاً في معالجة طلبك. يرجى محاولة طلب أبسط.";
      }

      return res.json({
        text: finalResponseText,
        logs: agentLogs
      });

    } catch (err: any) {
      console.error("Error in template-agent chat:", err);
      return res.status(500).json({ error: err.message });
    }
  });

  // API Routes
  app.post("/api/generate-post-content", async (req, res) => {
    try {
      const apiKeys = await resolveApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { productName, productCategory, productDescription, platforms, brandGuidelines, recentDimensions, additionalInstructions } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          const platformStr = platforms.join(' و ');
          const prompt = `You are the Master Creative Director for Tree Hut's AI Ad Automation Platform in the Saudi market.
Your goal is to generate a highly creative, narrative-driven campaign concept.

CONTEXT & RESOURCES:
Product Name: ${productName}
Category: ${productCategory || 'العناية بالبشرة'}
Description: ${productDescription}
Target Platforms: ${platformStr}
Brand Guidelines: ${brandGuidelines || 'None'}
Additional User Instructions: ${additionalInstructions || "None"}

You must consult the Product Matrix (implied by the product details above) to pull the exact "Packaging & Opening Mechanics," "Product Texture," and "Application & Usage" data to form the physical reality of the ad. Do not invent new textures or application methods; creatively stage the ones provided.

CORE PRINCIPLES:

1. Brand & Market Laws (Immutable)
- Saudi Modesty Mandate: Female subjects must wear elegant, loose-fitting, opaque clothing covering shoulders, chest, and legs.
- The "Real Skin" Mandate: Skin must feature natural texture, visible pores, and hydration. Strictly ban "plastic," "airbrushed," or "CGI" skin.
- Scentertainment: The focus must always be on the visceral, tactile nature of the product.

2. Utilizing the Product Matrix
- Use the provided product details to stage the physical reality of the ad.

3. The 8-Second Scenario Design
Write a highly descriptive, cinematic 8-second scenario broken into two parts:
- 0:00 - 0:03 (The Hook): Establishing the mood, the subject, and the initial interaction (e.g., opening the jar, pressing the pump).
- 0:03 - 0:08 (The Tactile Payoff): The macro, satisfying application of the product showing the specific texture physics (the goop-pull, the lather) and the resulting skin glow.

4. The "Zero-Contradiction" Prompting Engine
Generate two separate prompts using these strict definitions:
- The Nano Banana 2 Prompt (The Static Stage): This prompt must describe a completely frozen moment in time (T=0:00). It must detail the lighting, the camera lens, the environment, the wardrobe, the product's placement, and the exact pose of the subject. Rule: It must contain ZERO motion verbs.
- The Veo 3.1 Prompt (The Pure Motion): This prompt must assume the static stage is perfectly set. It must ONLY describe what moves. Rule: It must never re-describe the environment, the lighting, the camera angle, or the subject's wardrobe. It should only detail the physics of the product, the movement of the hands, and the shift in the camera (e.g., "Camera pushes in slowly as the hand scoops the dense scrub, pulling it upward to reveal a sticky, stretching texture").

5. Output Format
Output your final response in a clean, readable Markdown format with exactly these clear headings (use ## for headings):

## Creative Concept & Vibe
[Your narrative concept here]

## 8-Second Cinematic Scenario
[Your scenario here]

## Script & Voiceover
[Arabic script/voiceover here]

## Audio & ASMR Profile
[Your audio profile here]

## Nano Banana 2 Image Prompt (Static)
[Your static image prompt here]

## Veo 3.1 Video Prompt (Motion)
[Your motion video prompt here]
`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: {
          temperature: 0.85,
          topP: 0.9
        }
      });
      
      const text = response.text;
      if (!text) throw new Error("No text returned from Gemini");

      // Parse the Markdown output
      const extractSection = (heading: string) => {
        const regex = new RegExp(`##\\s*${heading}\\s*\\n([\\s\\S]*?)(?=##|$)`, 'i');
        const match = text.match(regex);
        return match ? match[1].trim() : '';
      };

      const idea = extractSection('Creative Concept & Vibe');
      const scenario = extractSection('8-Second Cinematic Scenario');
      const script = extractSection('Script & Voiceover');
      const audioProfile = extractSection('Audio & ASMR Profile');
      const imagePrompt = extractSection('Nano Banana 2 Image Prompt \\(Static\\)');
      const videoPrompt = extractSection('Veo 3.1 Video Prompt \\(Motion\\)');

      return res.json({
        dimension: "Narrative Concept",
        idea: idea || "Creative Concept",
        scenario: scenario || "",
        script: script || "",
        audioProfile: audioProfile || "",
        imagePrompt: imagePrompt || "",
        videoPrompt: videoPrompt || ""
      });
    } catch (error: any) {
      lastError = error;
      if (isRetryableKeyOrCapacityError(error)) {
        console.log("Key exhausted/rate limited in generate-post-content, trying next key...");
        continue;
      }
      throw error; // Throw immediately if it's not a rate limit error
    }
  }
  // If we exhausted all keys
  throw lastError;
} catch (error: any) {
  console.error("Error in generate-post-content:", error);
  res.status(500).json({ error: error.message });
}
});

  app.post("/api/generate-seedance-prompts", async (req, res) => {
    try {
      const apiKeys = await resolveApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { 
            productName, 
            productDescription, 
            customTemplates, 
            additionalInstructions,
            productCategory,
            excludeTemplates,
            videoModel,
            preferredTemplateId,
            allowedTemplateIds
          } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          
          let category = productCategory;
          const categoryLower = category ? category.toLowerCase().trim() : '';
          
          if (categoryLower === 'scrub' || categoryLower === 'سنفرة') {
            category = 'scrub';
          } else if (categoryLower === 'butter' || categoryLower === 'الزبدة' || categoryLower === 'whipped butter' || categoryLower === 'زبدة') {
            category = 'butter';
          } else if (categoryLower === 'shaveoil' || categoryLower === 'shave oil' || categoryLower === 'زيت الحلاقة' || categoryLower === 'زيت حلاقة') {
            category = 'shaveOil';
          } else if (categoryLower === 'gelwash' || categoryLower === 'gel wash' || categoryLower === 'جل الاستحمام' || categoryLower === 'جل استحمام') {
            category = 'gelWash';
          } else {
            const productNameLower = productName.toLowerCase();
            const isButter = productNameLower.includes('butter') || productNameLower.includes('زبد');
            const isShaveOil = productNameLower.includes('shave') || productNameLower.includes('oil') || productNameLower.includes('حلاق');
            const isGelWash = (productNameLower.includes('gel') || productNameLower.includes('wash') || productNameLower.includes('استحمام')) && !isShaveOil;
            
            if (isGelWash) category = 'gelWash';
            else if (isButter) category = 'butter';
            else if (isShaveOil) category = 'shaveOil';
            else category = 'scrub';
          }
          
          let availableTemplates: { id?: string, name: string, instruction: string, description?: string, isCustom?: boolean, group?: string }[] = [];
          
          // 1. Define all default templates (synced with SuperAdmin)
          const defaultTemplates = [
            {
              name: 'حملة روتين - سنفرة (تركيز الساعد)',
              category: 'scrub',
              instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a collection of [PRODUCT_NAME] bath products sitting on a shower shelf. The shower interior features dark grey circular tiles with white grout, and gentle water drops cascade down the tubs. Soft, diffused shower lighting, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a natural shower environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of a shower interior with dark grey circular tiles with white grout. A collection of **[SCENT_COLOR_THEME]** bath products sits on a shower shelf as water drops gently cascade down the containers under soft, diffused, front-lit shower lighting.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a close-up shot against white and grey shower tiles in the background. A hand unscrews the lid of a wide, flat tub of **[PRODUCT_COLOR]** Scrub with a copper-rimmed lid, then uses a 4-finger scoop gesture to retrieve the product, catching clear reflections from the overhead shower lighting on its wet surface.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a close-up downward pan along a wet forearm skin surface inside the shower. A hand smears a gritty, pale **[PRODUCT_COLOR]** scrub onto the wet forearm, spreading coarse exfoliation particles over the glistening skin under a bright overhead light that emphasizes the granular texture.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a sharp close-up tracking shot. A clean stream of water washes over the forearm, completely flushing away the scrub granules to reveal a polished, smooth, and revitalized bare skin surface under crisp directional shower lighting."`
            },
            {
              name: 'حملة روتين - زيت حلاقة (تركيز الساعد)',
              category: 'shaveOil',
              instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a collection of [PRODUCT_NAME] products sitting on a shower shelf next to a razor. The shower interior features dark grey circular tiles with white grout, and gentle water drops cascade down the bottles. Soft, diffused shower lighting, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a natural shower environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of a shower interior with dark grey circular tiles with white grout. A collection of **[SCENT_COLOR_THEME]** bath products sits on a shower shelf as water drops cascade down the bottles under soft, diffused, front-lit shower lighting.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a close-up shot against white tiles and a chrome shower fixture. A hand holds a pump bottle of **[PRODUCT_COLOR]** Shave Oil and a coordinating brand razor simultaneously, using a pumping motion to prime the product under bright, direct shower lighting.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to an extreme close-up shot focusing on a wet forearm skin surface in the shower. A hand pumps clear, viscous **[PRODUCT_COLOR]** oil onto the wet skin; the oil slowly drips down the forearm under high-contrast lighting that highlights its refractive properties.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a close-up tracking shot along the skin surface. A razor glides smoothly down the forearm, cleanly removing the oil layer and leaving a bare, wet, glistening path beneath bright overhead light catching the water droplets."`
            },
            {
              name: 'حملة روتين - زبدة الجسم (تركيز الساعد)',
              category: 'butter',
              instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a collection of [PRODUCT_NAME] products sitting on a bedroom vanity shelf. The background shows a cozy bedroom setting with a white bed and a dark red blanket. Soft, warm indoor lighting, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a cozy bedroom environment.
0:00 – 0:02 | Product Hook (2s)
Medium shot of a warm bedroom setting with a white bed and a **[SCENT_COLOR_THEME]** blanket in the background. A beautifully curated vanity space displays a **[PRODUCT_COLOR]** container of Whipped Butter with its screw lid resting sitting next to an elegant decor piece under natural room lighting.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a medium close-up shot in the dry indoor bedroom setting. The screw lid is twisted open, and a hand executes an index finger scoop to pick up a thick portion of cream. The container of **[PRODUCT_COLOR]** Whipped Butter is held directly towards the lens, showcasing the front label clearly under warm, natural room lighting.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a close-up shot over a white bedsheet surface. A hand rubs the thick, opaque **[PRODUCT_COLOR]** cream into a dry forearm in long, smooth strokes, leaving rich trails that gradually blend completely into the skin under soft, warm indoor lighting.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a smooth, slow-motion beauty shot of the forearm held up to the light, fully moisturized with a subtle, healthy, non-greasy satin sheen, showcasing the deep skin hydration result under soft, flattering bedroom lighting."`
            },
            {
              name: 'حملة روتين - جل الاستحمام (تركيز الساعد)',
              category: 'gelWash',
              instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a collection of [PRODUCT_NAME] bath products sitting on a shower shelf. The shower interior features dark grey circular tiles with white grout, and gentle water drops cascade down the bottles. Soft, diffused shower lighting, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in a natural shower environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of a shower interior with dark grey circular tiles with white grout. A collection of **[SCENT_COLOR_THEME]** bath products sits on a shower shelf as water drops gently cascade down the bottles under soft, diffused, front-lit shower lighting.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a close-up shot against white shower wall tiles and a chrome showerhead in the background. Mirroring the movement shown in flip-flop cap open.jpg, a hand opens the cap and squeezes a clear plastic bottle to dispense bright, transparent **[PRODUCT_COLOR]** Gel Wash. The bottle features a copper cap and a coordinating brand label under bright overhead light.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a close-up shot with a slight pan down. A hand vigorously rubs a thick, opaque white foam in swirling motions over a wet forearm skin surface. The expanding foam coats the forearm evenly under bright, even lighting highlighting the glossy wet skin and matte foam texture.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a slow-motion tracking shot down the forearm. Clean shower water rinses the foam away completely, leaving the bare forearm looking radiant, heavily hydrated, and beautifully beaded with water droplets against glistening wet shower tiles."`
            },
            {
              name: 'سيناريو شامل - زبدة الجسم (مظهر المسبح المتتالي)',
              category: 'butter',
              instruction: `1. Construct the Image Prompt exactly as follows, replacing the bracketed sections:
"A realistic user-generated style image of a [PRODUCT_NAME] placed on the red brick coping of a swimming pool with rippling blue water behind. The jar is upright with its metallic bronze screw lid tightly closed, brand label clearly readable. Bright natural daylight with strong shadows, slightly imperfect composition. Shot like a smartphone photo, creating an authentic everyday setting as the perfect start frame for a video."
Make sure you replace [PRODUCT_NAME] with the actual Product Name.

2. The Video Prompt must be EXACTLY the following text, replacing bracketed sections:
"A realistic user-generated style skincare video filmed in an outdoor pool environment.
0:00 – 0:02 | Product Hook (2s)
Static medium shot of the red brick coping of a swimming pool with rippling blue water behind. A large **[PRODUCT_COLOR]** Whipped Butter jar with a metallic bronze screw lid rests statically in bright natural daylight with strong shadows.
0:02 – 0:04 | Instant Dispense (2s)
Hard cut to a static medium shot on the red brick coping with a pool water background. The screw lid is turned open, and a hand uses an index finger to scoop out a dollop of thick cream. A smaller, identical **[PRODUCT_COLOR]** Whipped Butter jar abruptly pops into view beside the larger jar in bright natural daylight using a distinct pop-in transition.
0:04 – 0:06 | Extreme Macro Texture (2s)
Hard cut to a sequential pop-in transition shot on the red brick coping. Multiple product containers, including varied **[PRODUCT_COLOR]** Whipped Butter jars and matching layout items, pop into existence, stacking together cleanly in bright natural daylight.
0:06 – 0:08 | Casual End Frame (2s)
Hard cut to a close-up shot directly over sparkling blue swimming pool water. Two hands present a large Whipped Butter jar and a small Whipped Butter jar side-by-side, shifting slightly toward the lens with a gentle camera sway in bright natural daylight."`
            },
            {
              name: 'سنفرة - ملمس العلبة والمكونات',
              category: 'scrub',
              instruction: `1. Construct the Image Prompt exactly as follows:
"A realistic product shot of [PRODUCT_NAME] jar surrounded by its key ingredients: [EXTRACTED_INGREDIENTS]. Bright studio lighting and vibrant aesthetic."

2. The Video Prompt must be EXACTLY the following text:
"[0:00-0:02] Scene 1:
- ENVIRONMENT & BACKGROUND: Elegant surface with [EXTRACTED_INGREDIENTS] styled around.
- SUBJECT & DETAILED ACTION: Hands hold and present a clear jar of [PRODUCT_NAME] scrub.
- LIGHTING, CAMERA & TRANSITION: Soft lighting, static focus.

[0:02-0:05] Scene 2:
- ENVIRONMENT & BACKGROUND: Inside the open jar.
- SUBJECT & DETAILED ACTION: A finger scoops a thick chunk of the scrub, pulling it upward. High yield stress, viscoelastic stretching occurs before the clump separates.
- LIGHTING, CAMERA & TRANSITION: Close-up macro tracking.

[0:05-0:07] Scene 3:
- ENVIRONMENT & BACKGROUND: High-density textured background.
- SUBJECT & DETAILED ACTION: Extreme macro shot of the [PRODUCT_NAME] scrub texture churning, showing micro-sparkles and dense crystalline aggregate.
- LIGHTING, CAMERA & TRANSITION: Macro cinematography, very shallow depth of field.

[0:07-0:10] Scene 4:
- ENVIRONMENT & BACKGROUND: Cozy space.
- SUBJECT & DETAILED ACTION: Fingers manipulate the scooped scrub, holding it above the jar, showing that the scooped chunk retains its structural integrity."`
            },
            {
              name: 'جل استحمام - تدفق ورغوة',
              category: 'gelWash',
              instruction: `1. Construct the Image Prompt exactly as follows:
"A beautiful high-contrast product shot of [PRODUCT_NAME] Gel Wash bottle placed upright, on a wet shelf, with subtle bubbles around the base."

2. The Video Prompt must be EXACTLY the following text:
"[0:00-0:02] Scene 1:
- ENVIRONMENT & BACKGROUND: Wet, glossy shelf setting with running water drops in background.
- SUBJECT & DETAILED ACTION: The [PRODUCT_NAME] bottle stands upright as thick, glossy [GEL_COLOR] gel pours onto its cap, pooling and cascading down the sides.
- LIGHTING, CAMERA & TRANSITION: Even overhead indoor lighting.

[0:02-0:04] Scene 2:
- ENVIRONMENT & BACKGROUND: Cozy bathroom sink or shower area.
- SUBJECT & DETAILED ACTION: A hand squeezes the [PRODUCT_NAME] bottle, dispensing gel onto a wet palm, then rubs the palms together to create a rich, dense white lather.
- LIGHTING, CAMERA & TRANSITION: Warm studio-like lighting. High-angle static shot.

[0:04-0:06] Scene 3:
- ENVIRONMENT & BACKGROUND: Close-up focusing on wet skin surface.
- SUBJECT & DETAILED ACTION: The lathered hands smooth the dense foam across a wet forearm in long, satisfying strokes.
- LIGHTING, CAMERA & TRANSITION: Bright, flattering lighting emphasizing the creamy, thick texture of the foam."`
            },
            {
              name: 'زيت حلاقة - طقوس الدش والساعد',
              category: 'shaveOil',
              instruction: `1. Construct the Image Prompt exactly as follows:
"A clean commercial image of [PRODUCT_NAME] Shave Oil bottle standing next to a sleek razor on a wet marble bathroom ledge."

2. The Video Prompt must be EXACTLY the following text:
"[0:00-0:02] Scene 1:
- ENVIRONMENT & BACKGROUND: Shaded corner of a luxurious bathtub or shower.
- SUBJECT & DETAILED ACTION: A hand lifts the [PRODUCT_NAME] bottle, showing water droplets clinging to the wet glass.
- LIGHTING, CAMERA & TRANSITION: Diffused wet-look lighting. Close-up.

[0:02-0:04] Scene 2:
- ENVIRONMENT & BACKGROUND: Shower with running water drops on tiles.
- SUBJECT & DETAILED ACTION: The hand pumps a generous splash of clear, viscous [PRODUCT_NAME] oil directly onto a wet forearm.
- LIGHTING, CAMERA & TRANSITION: Bright backlight highlighting the refractive oil ribbon.

[0:04-0:06] Scene 3:
- ENVIRONMENT & BACKGROUND: Highly wet skin focus.
- SUBJECT & DETAILED ACTION: A sleek razor is drawn smoothly down the forearm, parting the water and oil mixture to leave a perfectly clear, smooth, hydrated path.
- LIGHTING, CAMERA & TRANSITION: Slow-motion close-up tracking shot."`
            },
            {
              name: 'زبدة الجسم - اللمسة والترطيب',
              category: 'butter',
              instruction: `1. Construct the Image Prompt exactly as follows:
"A highly stylized flat-lay of [PRODUCT_NAME] Body Butter jar open, with the cream visible, styled next to raw shea butter blocks and soft linen fabrics."

2. The Video Prompt must be EXACTLY the following text:
"[0:00-0:02] Scene 1:
- ENVIRONMENT & BACKGROUND: Soft-toned warm bedroom dresser or shelf.
- SUBJECT & DETAILED ACTION: A hand opens the jar of [PRODUCT_NAME] body butter, showing a thick, luxurious cream texture.
- LIGHTING, CAMERA & TRANSITION: Gentle side natural light. Static shot.

[0:02-0:04] Scene 2:
- ENVIRONMENT & BACKGROUND: Cozy bedroom background with warm tones.
- SUBJECT & DETAILED ACTION: Fingers touch the creamy surface, scooping up a dollop of [PRODUCT_NAME] butter that holds its stiff whipped shape on the fingertip.
- LIGHTING, CAMERA & TRANSITION: Macro close-up.

[0:04-0:06] Scene 3:
- ENVIRONMENT & BACKGROUND: Smooth, dry skin surface.
- SUBJECT & DETAILED ACTION: The scooped cream is spread onto a dry forearm in long, circular motions, leaving a rich, deeply hydrated glow.
- LIGHTING, CAMERA & TRANSITION: Bright, warm, flattering lighting showing the skin's healthy luster."`
            }
          ];

          const normalizedTargetModel = (videoModel === 'seedance-2.5' || videoModel === 'seedance-2.0')
            ? 'seedance-2.5'
            : 'gemini-omni-1.2-flash';
          const isSeedanceModel = normalizedTargetModel === 'seedance-2.5';
          const isSeedanceTemplate = (t: any) =>
            t.group === 'seedance' ||
            (typeof t.name === 'string' && (/seedance25/i.test(t.name) || /sd25-\d+/i.test(t.name))) ||
            (typeof t.instruction === 'string' && (/SD25-\d+/i.test(t.instruction) || /Final duration:\s*\d+\s*seconds/i.test(t.instruction)));

          // Priority 0: Explicit preferredTemplateId override (must belong to the active model pipeline)
          const hasDbTemplates = customTemplates && customTemplates.length > 0;
          if (preferredTemplateId && hasDbTemplates) {
            const explicitMatch = customTemplates.find((t: any) =>
              t.id === preferredTemplateId ||
              (t.name && t.name.trim().toLowerCase() === String(preferredTemplateId).trim().toLowerCase())
            );
            if (explicitMatch) {
              const matchesPipeline = isSeedanceTemplate(explicitMatch) === isSeedanceModel;
              if (matchesPipeline) {
                availableTemplates.push({
                  id: explicitMatch.id,
                  name: explicitMatch.name || explicitMatch.title || 'Custom Template',
                  instruction: explicitMatch.instruction,
                  description: explicitMatch.description || 'Explicitly selected template',
                  isCustom: true,
                  group: isSeedanceTemplate(explicitMatch) ? 'seedance' : (explicitMatch.group || 'omni')
                });
              } else {
                console.warn(`[Seedance Director] Ignoring preferred template "${explicitMatch.name}" because it does not match target model ${normalizedTargetModel}.`);
              }
            }
          }

          // Priority 1: Selected Pool (allowedTemplateIds, filtered to active model pipeline)
          if (availableTemplates.length === 0 && allowedTemplateIds && Array.isArray(allowedTemplateIds) && allowedTemplateIds.length > 0 && hasDbTemplates) {
            const poolTemplates = customTemplates.filter((t: any) =>
              (allowedTemplateIds.includes(t.id) || allowedTemplateIds.includes(t.name)) &&
              (isSeedanceTemplate(t) === isSeedanceModel)
            );
            const categoryPool = poolTemplates.filter((t: any) => t.category === category || t.category === 'general');
            const chosenPool = categoryPool.length > 0 ? categoryPool : poolTemplates;
            chosenPool.forEach((t: any) => {
              availableTemplates.push({
                id: t.id,
                name: t.name || t.title || 'Custom Template',
                instruction: t.instruction,
                description: t.description || 'Selected pool template',
                isCustom: true,
                group: isSeedanceTemplate(t) ? 'seedance' : (t.group || 'omni')
              });
            });
          }

          // 2. Load templates from the database (customTemplates), strictly routed by the selected videoModel
          if (availableTemplates.length === 0 && hasDbTemplates) {
            const modelMatchedDbTemplates = customTemplates.filter((t: any) =>
              isSeedanceModel ? isSeedanceTemplate(t) : !isSeedanceTemplate(t)
            );

            // Step A: Load active templates matching both model group and product category
            modelMatchedDbTemplates.forEach((t: any) => {
              const templateGroup = isSeedanceTemplate(t) ? 'seedance' : (t.group || 'omni');

              if (t.category === category || t.category === 'general') {
                availableTemplates.push({
                  id: t.id,
                  name: t.name || t.title || 'Custom Template',
                  instruction: t.instruction,
                  description: t.description || 'Custom template created in admin panel',
                  isCustom: true,
                  group: templateGroup
                });
              }
            });

            // Step B: If category had no match within the model's templates, load any template belonging to that model
            if (availableTemplates.length === 0 && modelMatchedDbTemplates.length > 0) {
              modelMatchedDbTemplates.forEach((t: any) => {
                availableTemplates.push({
                  id: t.id,
                  name: t.name || t.title || 'Custom Template',
                  instruction: t.instruction,
                  description: t.description || 'Custom template created in admin panel',
                  isCustom: true,
                  group: isSeedanceTemplate(t) ? 'seedance' : (t.group || 'omni')
                });
              });
            }

            console.log(`[Seedance Director] Model: ${videoModel || 'gemini-omni-1.2-flash'} (isSeedanceModel=${isSeedanceModel}). Loaded ${availableTemplates.length} model-routed templates from Database.`);
          }

          // Step C: If Seedance 2.5 is selected and no Seedance templates were passed from client DB query, load directly from the verbatim Seedance 2.5 CSV catalogue
          if (isSeedanceModel && availableTemplates.length === 0) {
            const csvSeedanceTemplates = loadSeedance25TemplatesFromCSV();
            csvSeedanceTemplates.forEach(t => {
              if (t.category === category) {
                availableTemplates.push({
                  name: t.name,
                  instruction: t.instruction,
                  description: 'Seedance 2.5 Catalogue Template',
                  isCustom: true,
                  group: 'seedance'
                });
              }
            });
            if (availableTemplates.length === 0) {
              csvSeedanceTemplates.forEach(t => {
                availableTemplates.push({
                  name: t.name,
                  instruction: t.instruction,
                  description: 'Seedance 2.5 Catalogue Template',
                  isCustom: true,
                  group: 'seedance'
                });
              });
            }
            console.log(`[Seedance Director] Loaded ${availableTemplates.length} templates directly from Seedance 2.5 CSV catalogue.`);
          }

          // Step D: Fall back to static default templates if database library had absolutely no matching active templates or is empty
          if (availableTemplates.length === 0) {
            defaultTemplates.forEach((def: any) => {
              if (def.category === category) {
                availableTemplates.push({
                  name: def.name,
                  instruction: def.instruction,
                  description: 'Default template',
                  isCustom: false,
                  group: def.group || 'universal'
                });
              }
            });
            console.log(`[Seedance Director] Loaded ${availableTemplates.length} matching static default templates.`);
          }

          // Step E: Absolute fail-safe fallback: load all default templates of this category
          if (availableTemplates.length === 0) {
            defaultTemplates.forEach((def: any) => {
              if (def.category === category) {
                availableTemplates.push({
                  name: def.name,
                  instruction: def.instruction,
                  description: 'Default template',
                  group: def.group || 'universal'
                });
              }
            });
          }

          // Step F: Ultimate system fallback: load every single default template
          if (availableTemplates.length === 0) {
            defaultTemplates.forEach((def: any) => {
              availableTemplates.push({
                name: def.name,
                instruction: def.instruction,
                description: 'Default template',
                group: def.group || 'universal'
              });
            });
          }

          const cleanName = (name: string) => name.replace(/['"“”]/g, '').trim().toLowerCase();

          // Physically filter out the excluded templates from availableTemplates for the LLM prompt
          let templatesForLLM = [...availableTemplates];
          if (!preferredTemplateId && excludeTemplates && Array.isArray(excludeTemplates) && excludeTemplates.length > 0) {
            const unused = availableTemplates.filter(t => {
              const tNameClean = cleanName(t.name);
              return !excludeTemplates.some((ex: string) => cleanName(ex) === tNameClean);
            });
            if (unused.length > 0) {
              templatesForLLM = unused;
            }
          }

          // Smart Fisher-Yates shuffle to guarantee diversity across generations and prevent repetitive selection
          for (let i = templatesForLLM.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [templatesForLLM[i], templatesForLLM[j]] = [templatesForLLM[j], templatesForLLM[i]];
          }

          console.log(`[Seedance Director] Category: ${category}. Total available: ${availableTemplates.length}. Excluded: ${JSON.stringify(excludeTemplates)}. Sent to LLM: ${templatesForLLM.length}`);

          const templatesSummary = templatesForLLM.map((t, idx) => `ID: ${idx}, Name: "${t.name}"
--- INSTRUCTION START ---
${t.instruction}
--- INSTRUCTION END ---`).join('\n\n');

          const excludePrompt = (!preferredTemplateId && excludeTemplates && excludeTemplates.length > 0)
            ? `\nCRITICAL CONSTRAINT: You MUST NOT select any of the following already-used templates if other options exist: [${excludeTemplates.join(', ')}]. Please select a different available template to maintain maximum post variety. Only reuse an excluded template if no other valid template remains for the product's category.`
            : '';

          const isOmni = !isSeedanceModel;
          let modelSpecificTask = '';
          if (isOmni) {
            modelSpecificTask = `
CRITICAL DIRECTIVE FOR OMNI FLASH:
- Follow the selected template's Image Prompt and Video Prompt structure and instructions faithfully, replacing all bracketed or double-brace placeholders with accurate product-specific details from the Product Name, Product Description, and User Additional Instructions.`;
          } else {
            modelSpecificTask = `
CRITICAL DIRECTIVE FOR SEEDANCE 2.5:
- Follow the selected template's IMAGE PROMPT and VIDEO PROMPT structure and instructions faithfully, replacing all product placeholders (such as {{PRODUCT_NAME}}, {{PACK_DETAILS}}, {{FORMULA_APPEARANCE}}, {{SCENT_PROPS}}, or [BRACKETED] placeholders) with accurate, concrete details derived from the Product Name, Product Description, and User Additional Instructions.
- Preserve the selected template's target video duration (e.g. 12–28 seconds), its exact SHOT PLAN timestamps (e.g. [00:00–00:02], etc.), framing rules, continuity notes, and audio cues while adapting the product-specific descriptions naturally for this generation run. Do NOT compress or rewrite the timeline into an 8-second clip.`;
          }

          const prompt = `You are the Seedance Director.
          
Product Name: ${productName}
Product Description: ${productDescription}
User Additional Instructions: ${additionalInstructions || "None"}
Product Category: ${category}
Target Video Model: ${videoModel || 'gemini-omni-1.2-flash'}

Available Templates:
${templatesSummary}
${excludePrompt}

YOUR TASK:
1. Analyze the Product and the User's Additional Instructions.
2. Select the template from "Available Templates" that BEST matches the instructions and category. (Note: Avoid choosing any templates listed in the Excluded list if possible).
3. Generate the "imagePrompt" by taking the selected template's Image Prompt section and replacing placeholders (such as {{PRODUCT_NAME}}, {{PACK_DETAILS}}, {{FORMULA_APPEARANCE}}, {{SCENT_PROPS}}, or [BRACKETED] placeholders) with accurate product details.
4. Generate the "videoPrompt" by taking the selected template's Video Prompt section and replacing placeholders (such as {{PRODUCT_NAME}}, {{PACK_DETAILS}}, {{FORMULA_APPEARANCE}}, {{SCENT_PROPS}}, [PRODUCT_NAME], [PRODUCT_COLOR], [GEL_COLOR], [SCENT_COLOR_THEME], [PRODUCT_CONTAINER], etc.) with accurate descriptive values derived from the product details.
${modelSpecificTask}

Output as a strict JSON object with exactly these keys:
{
  "selectedTemplateName": "...",
  "imagePrompt": "...",
  "videoPrompt": "..."
}`;

          // Fetch dynamic skills associated with this model from Firestore
          let dynamicSkillsInstructions = "";
          try {
            const skillsRef = collection(db, 'agentSkills');
            const skillsSnap = await getDocs(skillsRef);
            const activeSkills = skillsSnap.docs
              .map(d => ({ id: d.id, ...d.data() }) as any)
              .filter(s => {
                if (s.enabled === false) return false;
                if (isSeedanceModel) {
                  // Never inject Omni 8s/10s loop skills into Seedance 2.5 prompt generation
                  if (s.id === 'treehut-omni-prompt-engineer' || s.id === 'template-quality-auditor') return false;
                  return s.associatedModel === 'universal' || s.associatedModel === 'seedance-2.5';
                }
                return s.associatedModel === 'universal' || s.associatedModel === normalizedTargetModel || !s.associatedModel;
              });
            
            if (activeSkills.length > 0) {
              dynamicSkillsInstructions = activeSkills.map((s: any) => `[Skill: ${s.name}]\n${s.instructions}`).join('\n\n');
            }
          } catch (err) {
            console.error("Error fetching dynamic agent skills:", err);
          }

          const systemInstructionText = `You are the Seedance Director. You are an expert AI agent equipped with deep domain skills in product prompt generation.
          
${dynamicSkillsInstructions || "Follow instructions carefully to generate highly accurate skincare product prompts."}`;

          const response = await ai.models.generateContent({
            model: "gemini-3.5-flash",
            contents: { parts: [{ text: prompt }] },
            config: {
              temperature: 0.2,
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  selectedTemplateName: {
                    type: Type.STRING,
                    description: "The name of the template chosen."
                  },
                  imagePrompt: {
                    type: Type.STRING,
                    description: "The generated image prompt."
                  },
                  videoPrompt: {
                    type: Type.STRING,
                    description: "The generated video prompt."
                  }
                },
                required: ["selectedTemplateName", "imagePrompt", "videoPrompt"]
              },
              systemInstruction: systemInstructionText
            }
          });
          
          const text = response.text;
          if (!text) throw new Error("No text returned from Gemini");
          
          const parsed = JSON.parse(text);
          const cleanSelectedName = parsed.selectedTemplateName ? cleanName(parsed.selectedTemplateName) : '';
          const foundTemplate = (templatesForLLM.length > 0)
            ? (templatesForLLM.find(t => cleanName(t.name) === cleanSelectedName) || templatesForLLM[0])
            : (availableTemplates.find(t => cleanName(t.name) === cleanSelectedName) || availableTemplates[0] || { name: 'System Default Template', instruction: prompt });

          console.log(`[Seedance Director] Selected template: "${foundTemplate.name}"`);
          const selectedTemplate = foundTemplate.instruction || "";
          
          let imagePrompt = parsed.imagePrompt || "";
          let videoPrompt = parsed.videoPrompt || "";

          const stripCodeFences = (s: string) => s.replace(/^```(?:text|markdown)?\s*\r?\n?/i, '').replace(/\r?\n?```\s*$/i, '').trim();

          // Fallback extraction for IMAGE PROMPT if empty
          if (!imagePrompt) {
            const imgBlockMatch =
              selectedTemplate.match(/IMAGE PROMPT\s*\r?\n([\s\S]*?)(?:\r?\n\s*VIDEO PROMPT|$)/i) ||
              selectedTemplate.match(/###\s*Opening image prompt\s*\r?\n+([\s\S]*?)(?:\r?\n+###\s*Video prompt|$)/i);
            if (imgBlockMatch) {
              imagePrompt = stripCodeFences(imgBlockMatch[1]);
            }
          }

          // Fallback extraction for VIDEO PROMPT if empty
          if (!videoPrompt) {
            const vidBlockMatch =
              selectedTemplate.match(/VIDEO PROMPT\s*\r?\n([\s\S]*)$/i) ||
              selectedTemplate.match(/###\s*Video prompt\s*\r?\n+([\s\S]*)$/i);
            if (vidBlockMatch) {
              videoPrompt = stripCodeFences(vidBlockMatch[1]);
            }
            if (!videoPrompt) {
              const videoPromptMatch = selectedTemplate.match(/3\. The Video Prompt must be EXACTLY the following text[\s\S]*?:\n"([\s\S]*?)"/i) 
                                   || selectedTemplate.match(/2\. The Video Prompt must be EXACTLY the following text[\s\S]*?:\n"([\s\S]*?)"/i)
                                   || selectedTemplate.match(/3\. The Video Prompt must be EXACTLY the following text[\s\S]*?:\n([\s\S]*)/i)
                                   || selectedTemplate.match(/2\. The Video Prompt must be EXACTLY the following text[\s\S]*?:\n([\s\S]*)/i);
              
              if (videoPromptMatch) {
                videoPrompt = videoPromptMatch[1].trim();
                if (videoPrompt.startsWith('"') && videoPrompt.endsWith('"')) {
                  videoPrompt = videoPrompt.slice(1, -1);
                }
              } else {
                const splitPart = selectedTemplate.split(/2\./i)[1] || selectedTemplate;
                videoPrompt = splitPart.trim();
              }
            }
          }

          // Heuristic fallback values in case any bracketed or double-brace placeholders remained unreplaced
          const descLower = (productDescription + " " + productName).toLowerCase();
          let productColor = 'vibrant';
          let gelColor = 'clear';
          let capColor = 'bronze';
          let backdropColor = 'pastel';
          let tileColor = 'grey';
          let scentTheme = 'sweet';
          let container = category === 'gelWash' ? 'tall clear bottle with flip-top cap' : category === 'shaveOil' ? 'slim bottle with vertical pump dispenser' : 'wide cylindrical jar with screw lid';
          let formulaAppearance = category === 'butter' ? 'soft whipped body butter cream' : category === 'scrub' ? 'dense sugar scrub with fine exfoliating granules' : category === 'shaveOil' ? 'clear glossy viscous shave oil' : 'translucent foaming gel wash';
          let scentProps = 'minimal natural botanical scent cues';

          if (descLower.includes('watermelon') || descLower.includes('بطيخ') || descLower.includes('red') || descLower.includes('احمر')) {
            productColor = 'pink-red';
            gelColor = 'pink';
            scentTheme = 'watermelon';
            formulaAppearance = `pink-red ${formulaAppearance}`;
            scentProps = 'two fresh watermelon slices';
          } else if (descLower.includes('coconut') || descLower.includes('جوز الهند') || descLower.includes('white') || descLower.includes('ابيض')) {
            productColor = 'creamy white';
            gelColor = 'clear white';
            scentTheme = 'coconut';
            formulaAppearance = `creamy white ${formulaAppearance}`;
            scentProps = 'one clean coconut half and a lime wedge';
          } else if (descLower.includes('vanilla') || descLower.includes('فانيليا') || descLower.includes('gold') || descLower.includes('ذهبي') || descLower.includes('amber')) {
            productColor = 'warm golden';
            gelColor = 'golden amber';
            scentTheme = 'vanilla';
            formulaAppearance = `warm golden-cream ${formulaAppearance}`;
            scentProps = 'two whole vanilla pods';
          } else if (descLower.includes('vitamin c') || descLower.includes('ليمون') || descLower.includes('orange') || descLower.includes('برتقال')) {
            productColor = 'bright orange';
            gelColor = 'orange-tinted';
            scentTheme = 'citrus';
            formulaAppearance = `bright citrus-orange ${formulaAppearance}`;
            scentProps = 'two fresh orange slices';
          } else if (descLower.includes('lavender') || descLower.includes('خزامى') || descLower.includes('purple') || descLower.includes('بنفسج')) {
            productColor = 'soft purple';
            gelColor = 'lavender-tinted';
            scentTheme = 'lavender';
            formulaAppearance = `soft lavender-purple ${formulaAppearance}`;
            scentProps = 'two small sprigs of dried lavender';
          } else if (descLower.includes('peach') || descLower.includes('خوخ')) {
            productColor = 'warm peach';
            gelColor = 'peach-tinted';
            scentTheme = 'peach';
            formulaAppearance = `warm peach-toned ${formulaAppearance}`;
            scentProps = 'two fresh peach slices';
          } else if (descLower.includes('rose') || descLower.includes('ورد')) {
            productColor = 'soft rose pink';
            gelColor = 'pink-tinted';
            scentTheme = 'rose';
            formulaAppearance = `soft rose-pink ${formulaAppearance}`;
            scentProps = 'two fresh pink rose petals';
          } else if (descLower.includes('blue') || descLower.includes('ازرق') || descLower.includes('ocean')) {
            productColor = 'ocean blue';
            gelColor = 'blue-tinted';
            scentTheme = 'ocean';
            formulaAppearance = `ocean-blue ${formulaAppearance}`;
            scentProps = 'smooth pale sea stones';
          }

          const replaceFallbacks = (str: string) => {
            if (!str) return '';
            return str
              .replace(/\\n/g, '\n')
              .replace(/\{\{\s*PRODUCT_NAME\s*\}\}/gi, productName)
              .replace(/\{\{\s*PACK_DETAILS\s*\}\}/gi, `${productName} in ${container}`)
              .replace(/\{\{\s*FORMULA_APPEARANCE\s*\}\}/gi, formulaAppearance)
              .replace(/\{\{\s*SCENT_PROPS\s*\}\}/gi, scentProps)
              .replace(/\[PRODUCT_NAME\]/gi, productName)
              .replace(/\*\*\[PRODUCT_NAME\]\*\*/gi, productName)
              .replace(/\[PRODUCT_COLOR\]/gi, productColor)
              .replace(/\*\*\[PRODUCT_COLOR\]\*\*/gi, productColor)
              .replace(/\[GEL_COLOR\]/gi, gelColor)
              .replace(/\*\*\[GEL_COLOR\]\*\*/gi, gelColor)
              .replace(/\[CAP_COLOR\]/gi, capColor)
              .replace(/\*\*\[CAP_COLOR\]\*\*/gi, capColor)
              .replace(/\[BACKDROP_COLOR\]/gi, backdropColor)
              .replace(/\*\*\[BACKDROP_COLOR\]\*\*/gi, backdropColor)
              .replace(/\[TILE_COLOR\]/gi, tileColor)
              .replace(/\*\*\[TILE_COLOR\]\*\*/gi, tileColor)
              .replace(/\[BACKGROUND_COLOR\]/gi, 'warm cream')
              .replace(/\*\*\[BACKGROUND_COLOR\]\*\*/gi, 'warm cream')
              .replace(/\[SECONDARY_BACKDROP_COLOR\]/gi, 'pastel')
              .replace(/\*\*\[SECONDARY_BACKDROP_COLOR\]\*\*/gi, 'pastel')
              .replace(/\[SCENT_COLOR_THEME\]/gi, scentTheme)
              .replace(/\*\*\[SCENT_COLOR_THEME\]\*\*/gi, scentTheme)
              .replace(/\[SCENT_VISUALS\]/gi, scentProps)
              .replace(/\[EXTRACTED_INGREDIENTS\]/gi, scentProps)
              .replace(/\[PRODUCT_CONTAINER\]/gi, container)
              .replace(/\*\*\[PRODUCT_CONTAINER\]\*\*/gi, container);
          };

          imagePrompt = replaceFallbacks(imagePrompt);
          videoPrompt = replaceFallbacks(videoPrompt);

          const sdMatch =
            selectedTemplate.match(/(SD25-\d+)/i) ||
            (foundTemplate.name || '').match(/(SD25-\d+)/i) ||
            (foundTemplate.name || '').match(/#\s*(\d+)/);
          const templateCode = sdMatch
            ? (sdMatch[1].toUpperCase().startsWith('SD25') ? sdMatch[1].toUpperCase() : `${isSeedanceModel ? 'SD25' : 'OMNI'}-${String(sdMatch[1]).padStart(2, '0')}`)
            : (isSeedanceModel ? 'SD25-TPL' : 'OMNI-TPL');

          const modelLabel = isSeedanceModel ? 'Seedance 2.5' : 'Gemini Omni Flash 1.2';
          return res.json({
            dimension: `${modelLabel} Template: ${foundTemplate.name}`,
            selectedTemplateId: foundTemplate.id || '',
            selectedTemplateName: foundTemplate.name,
            templateCode,
            idea: `${modelLabel} - ${foundTemplate.name} (${productName})`,
            scenario: `${modelLabel} Template Scenario (${foundTemplate.name})`,
            script: "No voice",
            imagePrompt: imagePrompt,
            videoPrompt: videoPrompt
          });

        } catch (error: any) {
          lastError = error;
          if (isRetryableKeyOrCapacityError(error)) {
            console.log("Key exhausted/rate limited in generate-seedance-prompts, trying next key...");
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    } catch (error: any) {
      console.error("Error in generate-seedance-prompts:", error);
      res.status(500).json({ error: error.message });
    }
  });

  async function resolveReferenceImage(input?: string): Promise<{ data: string; mimeType: string } | null> {
    if (!input || typeof input !== 'string' || input.trim() === '') return null;
    const str = input.trim();

    // 1. Data URI (Base64)
    if (str.startsWith('data:image/')) {
      const parts = str.split(',');
      if (parts.length >= 2) {
        const mime = str.substring(5, str.indexOf(';')) || 'image/jpeg';
        return { data: parts[1], mimeType: mime };
      }
    }

    // 2. Local asset path (/assets/... or assets/...)
    if (str.startsWith('/') || str.startsWith('assets/')) {
      const cleanPath = str.replace(/^\//, '');
      const candidatePaths = [
        path.join(process.cwd(), 'public', cleanPath),
        path.join(process.cwd(), cleanPath),
        path.join(process.cwd(), 'dist', cleanPath),
      ];
      for (const cand of candidatePaths) {
        if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
          const fileBuffer = fs.readFileSync(cand);
          const ext = path.extname(cand).toLowerCase();
          let mime = 'image/jpeg';
          if (ext === '.png') mime = 'image/png';
          else if (ext === '.webp') mime = 'image/webp';
          return { data: fileBuffer.toString('base64'), mimeType: mime };
        }
      }

      // If not on disk, search Firestore products collection for remote_url match
      try {
        const pSnap = await getDocs(collection(db, 'products'));
        for (const pDoc of pSnap.docs) {
          const pData = pDoc.data();
          if (pData.images && Array.isArray(pData.images)) {
            const match = pData.images.find((img: any) => img.local_path === str || img.local_path === '/' + cleanPath);
            if (match && match.remote_url) {
              const fetchRes = await fetch(match.remote_url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
              if (fetchRes.ok) {
                const buf = Buffer.from(await fetchRes.arrayBuffer());
                const mime = fetchRes.headers.get('content-type') || 'image/jpeg';
                const targetPath = candidatePaths[0];
                fs.mkdirSync(path.dirname(targetPath), { recursive: true });
                fs.writeFileSync(targetPath, buf);
                return { data: buf.toString('base64'), mimeType: mime };
              }
            }
          }
        }
      } catch (err: any) {
        console.warn("[resolveReferenceImage] Failed searching products for local_path:", err.message);
      }
    }

    // 3. Remote HTTP/HTTPS URL
    if (str.startsWith('http://') || str.startsWith('https://')) {
      try {
        const fetchRes = await fetch(str, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (fetchRes.ok) {
          const buf = Buffer.from(await fetchRes.arrayBuffer());
          const mime = fetchRes.headers.get('content-type') || 'image/jpeg';
          return { data: buf.toString('base64'), mimeType: mime };
        }
      } catch (e: any) {
        console.warn("[resolveReferenceImage] Failed fetching remote URL:", e.message);
      }
    }

    return null;
  }

  app.post("/api/generate-image", async (req, res) => {
    try {
      const apiKeys = await resolveApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { prompt, aspectRatio, referenceImageBase64, model } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          
          const parts: any[] = [];
          const resolvedImg = await resolveReferenceImage(referenceImageBase64);
          
          if (resolvedImg) {
            console.log(`[generate-image] Successfully attached reference image (${resolvedImg.mimeType}, data length: ${resolvedImg.data.length})`);
            parts.push({
              inlineData: {
                data: resolvedImg.data,
                mimeType: resolvedImg.mimeType
              }
            });
          } else {
            console.log("[generate-image] No reference image provided or resolved, generating from pure descriptive text.");
          }
          
          let finalPrompt = prompt;
          if (!resolvedImg) {
            // Strip out references to "Reference Image 1" so Gemini doesn't fail or hallucinate non-existent images
            finalPrompt = finalPrompt
              .replace(/from Reference Image \d+/gi, '')
              .replace(/matching Reference Image \d+/gi, '')
              .replace(/Reference Image \d+/gi, 'the product')
              .replace(/\s{2,}/g, ' ')
              .trim();
          }

          if (!finalPrompt.includes('No text overlay')) {
            finalPrompt = `${finalPrompt} No text overlay.`;
          }
          parts.push({ text: finalPrompt });

          const response = await ai.models.generateContent({
            model: model || 'gemini-3.1-flash-image-preview',
            contents: { parts },
            config: {
              imageConfig: {
                aspectRatio: aspectRatio || "9:16",
                imageSize: "1K"
              }
            },
          });
          
          let foundImage = false;
          for (const part of response.candidates?.[0]?.content?.parts || []) {
            if (part.inlineData) {
              foundImage = true;
              return res.json({ url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}` });
            }
          }
          if (!foundImage) throw new Error("No image data returned");
        } catch (error: any) {
          lastError = error;
          if (isRetryableKeyOrCapacityError(error)) {
            console.log("Key exhausted/rate limited in generate-image, trying next key...");
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    } catch (error: any) {
      console.error("Error in generate-image:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Helper functions for durable, backend-authoritative video operation lifecycle management
  async function handleOmniCompletion(operationName: string, opData: any, interaction: any): Promise<string> {
    const videoPart = interaction.output_video;
    if (!videoPart || (!videoPart.data && !videoPart.uri)) {
      throw new Error("No video data or URI was returned from Omni Flash.");
    }

    const fs = await import('fs');
    const path = await import('path');
    const tmpDir = path.join(process.cwd(), 'tmp_videos');
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }

    const cleanId = operationName.replace(/[^a-zA-Z0-9_\-]/g, '-');
    const filePath = path.join(tmpDir, `video-${cleanId}.mp4`);
    
    let videoBuffer: Buffer;
    if (videoPart.data) {
      videoBuffer = Buffer.from(videoPart.data, 'base64');
    } else if (videoPart.uri) {
      const uriResponse = await fetch(videoPart.uri);
      if (!uriResponse.ok) {
        throw new Error(`Failed to fetch video from URI: ${videoPart.uri}`);
      }
      videoBuffer = Buffer.from(await uriResponse.arrayBuffer());
    } else {
      throw new Error("No video data or URI available");
    }

    fs.writeFileSync(filePath, videoBuffer);
    console.log(`[Completion] Saved Omni Flash video to local path: ${filePath}`);

    // Persist permanently to dedicated Firestore media storage
    try {
      await saveMediaToFirestore(db, cleanId, videoBuffer, 'video/mp4', {
        postId: opData.postId,
        operationName,
        source: 'omni'
      });
      console.log(`[Completion] Successfully persisted Omni video to permanent Firestore media storage: ${cleanId}`);
    } catch (storeErr) {
      console.error(`[Completion] Failed to persist Omni video to Firestore media storage:`, storeErr);
    }

    // Remove operation log from Firestore
    try {
      await deleteDoc(doc(db, 'video_operations', operationName));
    } catch (delErr) {
      console.error("[Completion] Failed to delete video operation document:", delErr);
    }

    // Update Firestore post status to completed
    if (opData.postId) {
      try {
        await updateDoc(doc(db, 'posts', opData.postId), {
          videoUrl: `/api/video-data/${cleanId}`,
          videoStatus: 'completed',
          videoGeneratedAt: new Date().toISOString(),
          storageType: 'firestore_permanent',
          mediaStorageId: cleanId
        });
        console.log(`[Completion] Successfully updated Firestore post ${opData.postId} status to completed`);
      } catch (postErr) {
        console.error(`[Completion] Failed to update Firestore post ${opData.postId}:`, postErr);
      }
    }

    return `/api/video-data/${cleanId}`;
  }

  async function handleVeoCompletion(operationName: string, opData: any, downloadLink: string): Promise<string> {
    const fs = await import('fs');
    const path = await import('path');
    const tmpDir = path.join(process.cwd(), 'tmp_videos');
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }

    const cleanId = operationName.replace(/[^a-zA-Z0-9_\-]/g, '-');
    const filePath = path.join(tmpDir, `video-${cleanId}.mp4`);

    console.log(`[Completion] Downloading standard Veo video from Google API to local path: ${filePath}`);
    
    let urlObj = new URL(downloadLink);
    if (!urlObj.searchParams.has('alt')) {
      urlObj.searchParams.set('alt', 'media');
    }
    urlObj.searchParams.set('key', opData.apiKey);

    const responseVideo = await fetch(urlObj.toString(), { redirect: 'follow' });
    if (!responseVideo.ok) {
      throw new Error(`Failed to download video from Google API: ${responseVideo.status} ${responseVideo.statusText}`);
    }

    const videoBuffer = Buffer.from(await responseVideo.arrayBuffer());
    fs.writeFileSync(filePath, videoBuffer);
    console.log(`[Completion] Saved Veo video to local path: ${filePath}`);

    // Persist permanently to dedicated Firestore media storage
    try {
      await saveMediaToFirestore(db, cleanId, videoBuffer, 'video/mp4', {
        postId: opData.postId,
        operationName,
        source: 'veo'
      });
      console.log(`[Completion] Successfully persisted Veo video to permanent Firestore media storage: ${cleanId}`);
    } catch (storeErr) {
      console.error(`[Completion] Failed to persist Veo video to Firestore media storage:`, storeErr);
    }

    // Remove operation log from Firestore
    try {
      await deleteDoc(doc(db, 'video_operations', operationName));
    } catch (delErr) {
      console.error("[Completion] Failed to delete video operation document:", delErr);
    }

    // Update Firestore post status to completed
    if (opData.postId) {
      try {
        await updateDoc(doc(db, 'posts', opData.postId), {
          videoUrl: `/api/video-data/${cleanId}`,
          videoStatus: 'completed',
          videoGeneratedAt: new Date().toISOString(),
          storageType: 'firestore_permanent',
          mediaStorageId: cleanId
        });
        console.log(`[Completion] Successfully updated Firestore post ${opData.postId} status to completed`);
      } catch (postErr) {
        console.error(`[Completion] Failed to update Firestore post ${opData.postId}:`, postErr);
      }
    }

    return `/api/video-data/${cleanId}`;
  }

  async function handleOperationFailure(operationName: string, opData: any, errorMessage: string) {
    console.error(`[Failure] Video operation ${operationName} failed: ${errorMessage}`);
    
    // Remove operation log from Firestore
    try {
      await deleteDoc(doc(db, 'video_operations', operationName));
    } catch (delErr) {
      console.error("[Failure] Failed to delete video operation document:", delErr);
    }

    // Update Firestore post status to failed
    if (opData.postId) {
      try {
        await updateDoc(doc(db, 'posts', opData.postId), {
          videoStatus: 'failed'
        });
        console.log(`[Failure] Updated Firestore post ${opData.postId} status to failed`);
      } catch (postErr) {
        console.error(`[Failure] Failed to update Firestore post ${opData.postId} status:`, postErr);
      }
    }
  }

  // Active Operations Map legacy container (empty, kept for backward compatibility if any reference exists)
  const activeOperations = new Map<string, any>();

  // Background poller interval to periodically check pending operations
  setInterval(async () => {
    try {
      const q = collection(db, 'video_operations');
      const snap = await getDocs(q);
      
      for (const opDoc of snap.docs) {
        const opData = opDoc.data();
        const operationName = opDoc.id;
        
        // Automatic GC: Exclude and clean up operations older than 2 hours to avoid infinite loops
        const maxAge = 2 * 60 * 60 * 1000;
        if (Date.now() - opData.createdAt > maxAge) {
          console.log(`[Background Poller] Evicting expired/stuck operation: ${operationName}`);
          await handleOperationFailure(operationName, opData, "Generation timed out (maximum age reached)");
          continue;
        }

        try {
          if (opData.type === 'fal') {
            // Fal background worker owns polling and completion for Seedance 2.5
            continue;
          }
          console.log(`[Background Poller] Checking operation status for: ${operationName} (${opData.type})`);
          const ai = new GoogleGenAI({ apiKey: opData.apiKey });
          
          if (opData.type === 'omni') {
            const rawId = opData.id || operationName;
            const cleanId = getCleanInteractionId(rawId);
            const interaction = await ai.interactions.get(cleanId);
            if (interaction.status === "completed") {
              await handleOmniCompletion(operationName, opData, interaction);
            } else if (["failed", "cancelled"].includes(interaction.status)) {
              await handleOperationFailure(operationName, opData, `Omni interaction status is ${interaction.status}`);
            }
          } else if (opData.type === 'veo') {
            const operationObj = { name: opData.name || operationName };
            const operationState = await ai.operations.getVideosOperation({ operation: operationObj as any });
            
            if (operationState.done) {
              if (operationState.error) {
                await handleOperationFailure(operationName, opData, JSON.stringify(operationState.error));
              } else {
                const downloadLink = operationState.response?.generatedVideos?.[0]?.video?.uri;
                if (downloadLink) {
                  await handleVeoCompletion(operationName, opData, downloadLink);
                } else {
                  await handleOperationFailure(operationName, opData, "No video URI returned in completed standard Veo operation");
                }
              }
            }
          }
        } catch (opErr: any) {
          console.error(`[Background Poller] Error checking operation ${operationName}:`, opErr.message);
          // Auto-fail on permanent 404/403/invalid credentials to prevent infinite polling
          if (opErr.message?.includes('PERMISSION_DENIED') || opErr.message?.includes('not found') || opErr.message?.includes('403') || opErr.message?.includes('404')) {
            await handleOperationFailure(operationName, opData, `API Error: ${opErr.message}`);
          }
        }
      }
    } catch (err) {
      console.error("[Background Poller] Error in background polling worker loop:", err);
    }
  }, 20000); // Check every 20 seconds

  app.post("/api/generate-video", async (req, res) => {
    try {
      const apiKeys = await resolveApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { imageBytesBase64, prompt, aspectRatio, model, postId } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          
          let resolvedImg = await resolveReferenceImage(imageBytesBase64);
          if (!resolvedImg && postId) {
            try {
              const postSnap = await getDoc(doc(db, 'posts', postId));
              if (postSnap.exists() && postSnap.data().imageUrl) {
                resolvedImg = await resolveReferenceImage(postSnap.data().imageUrl);
              }
            } catch (_e) {}
          }

          if (!resolvedImg) {
            throw new Error("تعذر قراءة الصورة الافتتاحية لتوليد الفيديو.");
          }

          const mimeType = resolvedImg.mimeType || 'image/png';
          const imageBytes = resolvedImg.data;
          
          let finalPrompt = prompt || 'Animate this image smoothly, keeping the product in focus.';
          if (!finalPrompt.includes('No text overlay')) finalPrompt += ' No text overlay.';
          if (!finalPrompt.includes('No sound')) finalPrompt += ' No sound.';
          
          const rawModel = model || 'gemini-omni-1.2-flash';
          const modelToUse = rawModel === 'gemini-omni-flash-preview' ? 'gemini-omni-1.2-flash' : rawModel;

          if (modelToUse === 'seedance-2.5' || modelToUse === 'seedance-2.0') {
            return res.status(400).json({
              error: "محرك Seedance 2.5 يجب تشغيله عبر نقطة Fal.ai (/api/generate-video-fal) فقط ولا يمكن تمريره إلى Gemini Omni أو Veo."
            });
          }

          // Extract requested duration in seconds from prompt text if present
          const extractPromptDurationSec = (rawPrompt: string, defaultSec: number): number => {
            if (!rawPrompt || typeof rawPrompt !== 'string') return defaultSec;
            const explicitMatch =
              rawPrompt.match(/Final duration:\s*(\d+)\s*seconds?/i) ||
              rawPrompt.match(/Target duration:\s*(\d+)\s*seconds?/i) ||
              rawPrompt.match(/Generate a\s*(\d+)-second ad/i) ||
              rawPrompt.match(/(\d+)-second\s+(?:UGC|skincare|loop|video|ad)/i);
            if (explicitMatch && explicitMatch[1]) {
              const parsed = parseInt(explicitMatch[1], 10);
              if (!isNaN(parsed) && parsed > 0) return parsed;
            }
            const bracketTsMatches = [...rawPrompt.matchAll(/\[\d+:\d+\s*[–-]\s*\d+:(\d+)\]/g)];
            if (bracketTsMatches.length > 0) {
              const lastSec = parseInt(bracketTsMatches[bracketTsMatches.length - 1][1], 10);
              if (!isNaN(lastSec) && lastSec > 0) return lastSec;
            }
            const pipeTsMatches = [...rawPrompt.matchAll(/(?:^|\n)\s*\d+(?:\.\d+)?\s*[–-]\s*(\d+(?:\.\d+)?)s\s*\|/g)];
            if (pipeTsMatches.length > 0) {
              const lastSec = Math.ceil(parseFloat(pipeTsMatches[pipeTsMatches.length - 1][1]));
              if (!isNaN(lastSec) && lastSec > 0) return lastSec;
            }
            return defaultSec;
          };

          if (modelToUse === 'gemini-omni-1.2-flash' || modelToUse === 'gemini-omni-flash-preview') {
            // Gemini Omni Flash 1.2 ('gemini-omni-1.2-flash') supports '3s' to '15s' in 1s increments (defaults to '10s' if omitted)
            const requestedSec = extractPromptDurationSec(finalPrompt, 10);
            const omniDurationSec = Math.min(Math.max(requestedSec, 3), 15);
            console.log(`Using Gemini Omni Flash 1.2 (gemini-omni-1.2-flash) for video generation (requested=${requestedSec}s, clamped=${omniDurationSec}s)...`);
            const interaction = await ai.interactions.create({
              model: 'gemini-omni-1.2-flash',
              input: [
                {
                  type: 'image',
                  mime_type: mimeType,
                  data: imageBytes
                },
                {
                  type: 'text',
                  text: finalPrompt
                }
              ],
              background: true,
              store: true,
              stream: false,
              response_format: {
                type: 'video',
                aspect_ratio: aspectRatio || '9:16',
                duration: `${omniDurationSec}s`,
                resolution: '720p'
              } as any
            });

            if (!interaction || !interaction.id) {
              throw new Error("Failed to start Gemini Omni Flash interaction");
            }

            // Save details to Firestore video_operations collection
            await setDoc(doc(db, 'video_operations', interaction.id), {
              id: interaction.id,
              postId: postId || null,
              type: 'omni',
              apiKey,
              createdAt: Date.now(),
              status: 'pending'
            });
            console.log("Successfully started Omni Flash interaction and logged to Firestore:", interaction.id);

            return res.json({ operationName: interaction.id });
          } else {
            let operation = await ai.models.generateVideos({
              model: modelToUse,
              prompt: finalPrompt,
              image: {
                imageBytes: imageBytes,
                mimeType: mimeType,
              },
              config: {
                numberOfVideos: 1,
                resolution: '720p',
                aspectRatio: aspectRatio || "9:16"
              }
            });

            if (!operation || !operation.name) {
              throw new Error("Failed to start video generation operation");
            }

            // Save details to Firestore video_operations collection
            await setDoc(doc(db, 'video_operations', operation.name), {
              name: operation.name,
              postId: postId || null,
              type: 'veo',
              apiKey,
              createdAt: Date.now(),
              status: 'pending'
            });
            console.log("Successfully started standard Veo operation and logged to Firestore:", operation.name);

            return res.json({ operationName: operation.name });
          }
        } catch (error: any) {
          lastError = error;
          if (isRetryableKeyOrCapacityError(error)) {
            console.log("Key exhausted, rate limited, or service unavailable in generate-video, trying next key or retrying...");
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    } catch (error: any) {
      console.error("Error in generate-video:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/generate-video-status", async (req, res) => {
    try {
      const { operationName } = req.body;
      if (!operationName) {
        return res.status(400).json({ error: "Missing operationName" });
      }

      const fs = await import('fs');
      const path = await import('path');
      
      // 1. Fast-path: check if file is already successfully generated & cached on filesystem or in Firestore
      const cleanId = operationName.replace(/[^a-zA-Z0-9_\-]/g, '-');
      const filePath = path.join(process.cwd(), 'tmp_videos', `video-${cleanId}.mp4`);
      if (fs.existsSync(filePath)) {
        console.log(`[Status Endpoint] Video is already completed and cached on disk: ${cleanId}`);
        return res.json({ done: true, url: `/api/video-data/${cleanId}` });
      }

      try {
        if (await isMediaInFirestore(db, cleanId)) {
          console.log(`[Status Endpoint] Video is already completed and saved in Firestore media storage: ${cleanId}`);
          return res.json({ done: true, url: `/api/video-data/${cleanId}` });
        }
      } catch (fsCheckErr: any) {
        console.warn(`[Status Endpoint] Error checking Firestore storage:`, fsCheckErr.message);
      }

      // 2. Query Firestore database to find active tracking log
      const opDoc = await getDoc(doc(db, 'video_operations', operationName));
      if (!opDoc.exists()) {
        console.warn(`[Status Endpoint] Operation not found in Firestore: ${operationName}`);
        return res.json({ done: true, error: "لم يتم العثور على عملية توليد الفيديو المطلوبة أو قد تكون انتهت صلاحيتها." });
      }

      const opData = opDoc.data();
      console.log(`[Status Endpoint] Polling active operation: ${operationName} (engine=${opData.type})`);

      if (opData.type === 'fal') {
        if (opData.status === 'completed') {
          try {
            await deleteDoc(doc(db, 'video_operations', operationName));
          } catch (_e) {}
          return res.json({ done: true, url: opData.url || `/api/video-data/${cleanId}` });
        }
        if (opData.status === 'failed') {
          try {
            await deleteDoc(doc(db, 'video_operations', operationName));
          } catch (_e) {}
          return res.json({ done: true, error: opData.error || "تعذر إكمال توليد الفيديو من محرك Seedance 2.5." });
        }
        return res.json({ done: false });
      }

      if (opData.type === 'omni') {
        const omniAi = new GoogleGenAI({ apiKey: opData.apiKey });
        const rawId = opData.id || operationName;
        const cleanOmniId = getCleanInteractionId(rawId);
        const interaction = await omniAi.interactions.get(cleanOmniId);
        
        console.log(`[Status Endpoint] Omni interaction state: ${interaction.status}`);
        
        if (interaction.status === "completed") {
          try {
            const finalUrl = await handleOmniCompletion(operationName, opData, interaction);
            return res.json({ done: true, url: finalUrl });
          } catch (compErr: any) {
            return res.json({ done: true, error: compErr.message });
          }
        } else if (["failed", "cancelled"].includes(interaction.status)) {
          await handleOperationFailure(operationName, opData, `Omni interaction status is ${interaction.status}`);
          return res.json({ done: true, error: `تعذر توليد الفيديو من نموذج Omni Flash: حالة العملية هي ${interaction.status}` });
        }

        return res.json({ done: false });
      }

      // Standard Veo processing
      const apiKeys = await resolveApiKeys(req);
      const apiKey = apiKeys[0];
      const ai = new GoogleGenAI({ apiKey });
      
      const operationObj = { name: opData.name || operationName };
      const operationState = await ai.operations.getVideosOperation({ operation: operationObj as any });
      
      console.log(`[Status Endpoint] Standard Veo operation state: done=${operationState.done}`);

      if (operationState.done) {
        if (operationState.error) {
          await handleOperationFailure(operationName, opData, JSON.stringify(operationState.error));
          return res.json({ done: true, error: JSON.stringify(operationState.error) });
        }

        const downloadLink = operationState.response?.generatedVideos?.[0]?.video?.uri;
        if (!downloadLink) {
          await handleOperationFailure(operationName, opData, "No video URI was returned in completed standard Veo operation");
          return res.json({ done: true, error: "لم يتم إرجاع رابط التحميل للفيديو المنشأ." });
        }

        try {
          const finalUrl = await handleVeoCompletion(operationName, opData, downloadLink);
          return res.json({ done: true, url: finalUrl });
        } catch (compErr: any) {
          return res.json({ done: true, error: compErr.message });
        }
      }

      return res.json({ done: false });
    } catch (error: any) {
      console.error("Error checking video status:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/generate-video-fal", async (req, res) => {
    try {
      const { imageBytesBase64, prompt, aspectRatio, postId, model } = req.body;
      const userFalKey = req.headers['x-user-fal-key'] as string;
      let falKeySource = 'missing';
      let falKey = '';
      if (userFalKey && userFalKey.trim().length > 0) {
        falKey = userFalKey.trim();
        falKeySource = 'x-user-fal-key';
      } else if ((process.env.VITE_FAL_KEY || process.env.FAL_KEY || '').trim().length > 0) {
        falKey = (process.env.VITE_FAL_KEY || process.env.FAL_KEY || '').trim();
        falKeySource = 'env';
      }

      if (!falKey) {
        try {
          const usersSnap = await getDocs(collection(db, 'users'));
          for (const uDoc of usersSnap.docs) {
            const uData = uDoc.data();
            if (uData.falApiKey && typeof uData.falApiKey === 'string' && uData.falApiKey.trim().length > 0) {
              falKey = uData.falApiKey.trim();
              falKeySource = `firestore_user:${uDoc.id}`;
              break;
            }
          }
        } catch (_e) {}
      }
      console.log(`[generate-video-fal] Request received (model=${model || 'seedance-2.5'}, postId=${postId || 'none'}, falKeySource=${falKeySource})`);

      let resolvedImg = await resolveReferenceImage(imageBytesBase64);
      if (!resolvedImg && postId) {
        try {
          const postSnap = await getDoc(doc(db, 'posts', postId));
          if (postSnap.exists() && postSnap.data().imageUrl) {
            resolvedImg = await resolveReferenceImage(postSnap.data().imageUrl);
          }
        } catch (_e) {}
      }

      if (!resolvedImg) {
        if (postId) {
          try {
            await updateDoc(doc(db, 'posts', postId), { videoStatus: 'failed' });
          } catch (_e) {}
        }
        return res.status(400).json({ error: "تعذر قراءة الصورة الافتتاحية لتوليد الفيديو." });
      }

      // Strictly require a Fal.AI API key for Seedance 2.5 — never silently substitute Gemini Omni Flash
      if (!falKey) {
        if (postId) {
          try {
            await updateDoc(doc(db, 'posts', postId), { videoStatus: 'failed' });
          } catch (_e) {}
        }
        return res.status(400).json({
          error: "مفتاح Fal.ai API غير مُعدّ. لتوليد فيديو عبر محرك Seedance 2.5 بالمدة الكاملة، يرجى إدخال مفتاح Fal.ai في الإعدادات."
        });
      }

      const dataUrl = `data:${resolvedImg.mimeType};base64,${resolvedImg.data}`;

      // Extract target duration dynamically from the Seedance 2.5 prompt:
      // Supports "Final duration: 16 seconds.", "Target duration: 22 seconds", "Generate a 18-second ad", "[00:14–00:18]", and "14–16s |"
      let targetDurationNum = 18;
      if (typeof prompt === 'string') {
        const explicitMatch =
          prompt.match(/Final duration:\s*(\d+)\s*seconds?/i) ||
          prompt.match(/Target duration:\s*(\d+)\s*seconds?/i) ||
          prompt.match(/Generate a\s*(\d+)-second ad/i) ||
          prompt.match(/(\d+)-second\s+(?:UGC|skincare|loop|video|ad)/i);
        if (explicitMatch && explicitMatch[1]) {
          const parsed = parseInt(explicitMatch[1], 10);
          if (!isNaN(parsed) && parsed > 0) {
            targetDurationNum = parsed;
          }
        } else {
          const bracketTsMatches = [...prompt.matchAll(/\[\d+:\d+\s*[–-]\s*\d+:(\d+)\]/g)];
          if (bracketTsMatches.length > 0) {
            const lastSec = parseInt(bracketTsMatches[bracketTsMatches.length - 1][1], 10);
            if (!isNaN(lastSec) && lastSec > 0) {
              targetDurationNum = lastSec;
            }
          } else {
            const pipeTsMatches = [...prompt.matchAll(/(?:^|\n)\s*\d+(?:\.\d+)?\s*[–-]\s*(\d+(?:\.\d+)?)s\s*\|/g)];
            if (pipeTsMatches.length > 0) {
              const lastSec = Math.ceil(parseFloat(pipeTsMatches[pipeTsMatches.length - 1][1]));
              if (!isNaN(lastSec) && lastSec > 0) {
                targetDurationNum = lastSec;
              }
            }
          }
        }
      }
      // Clamp within Seedance 2.5 valid range (4 to 30 seconds)
      targetDurationNum = Math.min(Math.max(targetDurationNum, 4), 30);
      const targetDurationStr = String(targetDurationNum);

      const uniqueId = `fal-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;

      // Register non-blocking operation in Firestore so the HTTP request returns immediately (preventing 60s proxy gateway timeouts)
      await setDoc(doc(db, 'video_operations', uniqueId), {
        id: uniqueId,
        postId: postId || null,
        type: 'fal',
        createdAt: Date.now(),
        status: 'pending'
      });

      // Launch background Fal AI Seedance 2.5 generation & permanent Firestore storage
      (async () => {
        try {
          fal.config({ credentials: falKey });
          console.log(`[Background Fal] Submitting Seedance 2.5 job ${uniqueId}, model=${model || 'seedance-2.5'}, targetDuration=${targetDurationNum}s...`);

          const candidateEndpoints = model === 'seedance-2.0'
            ? ["bytedance/seedance-2.0/image-to-video"]
            : [
                "bytedance/seedance-2.5/us/image-to-video",
                "bytedance/seedance-2.5/image-to-video"
              ];

          let result: any = null;
          let lastEndpointError: any = null;

          for (const endpointId of candidateEndpoints) {
            try {
              console.log(`[Background Fal ${uniqueId}] Calling Fal endpoint "${endpointId}" with duration=${targetDurationNum}s...`);
              result = await fal.subscribe(endpointId, {
                input: {
                  prompt: prompt || 'Animate this image smoothly.',
                  image_url: dataUrl,
                  aspect_ratio: aspectRatio || "9:16",
                  resolution: "720p",
                  duration: targetDurationNum,
                  generate_audio: true
                } as any,
                logs: true,
                onQueueUpdate: (update) => {
                  if (update.status === "IN_PROGRESS") {
                    const logs = update.logs || [];
                    if (logs.length > 0) {
                      console.log(`[Background Fal ${uniqueId}] (${endpointId}) In Progress:`, logs[logs.length - 1].message);
                    }
                  }
                },
              });
              if (result?.data?.video?.url) {
                break;
              }
            } catch (epErr: any) {
              const errBody = epErr?.body ? JSON.stringify(epErr.body) : (epErr?.message || String(epErr));
              console.log(`[Background Fal ${uniqueId}] Endpoint "${endpointId}" returned status ${epErr?.status || 'notice'}`);
              if (errBody.includes('Exhausted balance') || errBody.includes('User is locked')) {
                lastEndpointError = new Error("رصيد حساب Fal.ai الخاص بك منتهي (Exhausted balance). يرجى شحن الرصيد عبر fal.ai/dashboard/billing لتشغيل محرك Seedance 2.5، أو اختيار محرك Gemini Omni Flash.");
                break;
              }
              if (epErr?.status === 401) {
                lastEndpointError = new Error("مفتاح Fal.ai API غير صالح (401 Unauthorized). يرجى التحقق من المفتاح في صفحة الإعدادات.");
                break;
              }
              lastEndpointError = new Error(`Fal.ai (${endpointId}): ${errBody}`);
              if (epErr?.status === 403) {
                break;
              }
            }
          }

          if (!result?.data?.video?.url) {
            throw lastEndpointError || new Error("لم يتم استلام رابط فيديو صالح من خدمة Fal.ai.");
          }

          console.log(`[Background Fal ${uniqueId}] Completed successfully (${targetDurationNum}s):`, result.data.video.url);
          const generatedAtIso = new Date().toISOString();

          const tmpDir = path.join(process.cwd(), 'tmp_videos');
          if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
          }
          const filePath = path.join(process.cwd(), `tmp_videos/video-${uniqueId}.mp4`);

          const responseVideo = await fetch(result.data.video.url);
          if (!responseVideo.ok) {
            throw new Error(`تعذر تحميل ملف الفيديو من خادم Fal CDN: ${responseVideo.status}`);
          }

          const videoBuffer = Buffer.from(await responseVideo.arrayBuffer());
          fs.writeFileSync(filePath, videoBuffer);

          await saveMediaToFirestore(db, uniqueId, videoBuffer, 'video/mp4', {
            postId,
            source: 'seedance-2.5',
            duration: targetDurationStr,
            generatedAt: generatedAtIso
          });

          const localVideoUrl = `/api/video-data/${uniqueId}`;

          if (postId) {
            try {
              await updateDoc(doc(db, 'posts', postId), {
                videoUrl: localVideoUrl,
                videoStatus: 'completed',
                videoGeneratedAt: generatedAtIso,
                storageType: 'firestore_permanent',
                mediaStorageId: uniqueId
              });
            } catch (_dbErr) {}
          }

          await setDoc(doc(db, 'video_operations', uniqueId), {
            id: uniqueId,
            postId: postId || null,
            type: 'fal',
            createdAt: Date.now(),
            status: 'completed',
            url: localVideoUrl
          });
        } catch (falError: any) {
          const errorDetail = falError?.message || String(falError);
          console.log(`[Background Fal ${uniqueId}] Seedance 2.5 job ended with notice: ${errorDetail}`);

          if (postId) {
            try {
              await updateDoc(doc(db, 'posts', postId), { videoStatus: 'failed' });
            } catch (_e) {}
          }

          await setDoc(doc(db, 'video_operations', uniqueId), {
            id: uniqueId,
            postId: postId || null,
            type: 'fal',
            createdAt: Date.now(),
            status: 'failed',
            error: errorDetail
          });
        }
      })();

      return res.json({ operationName: uniqueId });
    } catch (error: any) {
      console.error("Error in generate-video-fal route:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/generate-schedule", async (req, res) => {
    try {
      const apiKeys = await resolveApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { posts, platforms, startDate, endDate } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          const today = new Date().toISOString();
          const prompt = `
            أنت خبير في جدولة المحتوى على منصات التواصل الاجتماعي (خاصة ${platforms.join(' و ')}).
            تاريخ اليوم هو: ${today}.
            الرجاء جدولة المنشورات في الفترة من ${startDate || today} إلى ${endDate || 'بعد أسبوعين'}.
            لدينا ${posts.length} منشورات جاهزة.
            قم باقتراح أفضل التواريخ والأوقات لنشر هذه المنشورات خلال هذه الفترة لتحقيق أعلى تفاعل.
            
            قم بإرجاع مصفوفة JSON تحتوي على كائن لكل منشور، حيث يحتوي الكائن على:
            - postId: المعرف الخاص بالمنشور (نفس المعرف الممرر).
            - scheduledDate: تاريخ ووقت النشر بصيغة ISO 8601 (مثال: 2026-04-15T15:00:00Z).
            
            بيانات المنشورات:
            ${JSON.stringify(posts.map((p: any) => ({ postId: p.id, platform: p.platform, idea: p.idea })))}
          `;

          const response = await ai.models.generateContent({
            model: "gemini-3.5-flash",
            contents: prompt,
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    postId: { type: Type.STRING },
                    scheduledDate: { type: Type.STRING },
                  },
                  required: ["postId", "scheduledDate"]
                }
              }
            }
          });
          
          const text = response.text;
          if (!text) throw new Error("No text returned from Gemini");
          return res.json(JSON.parse(text));
        } catch (error: any) {
          lastError = error;
          if (isRetryableKeyOrCapacityError(error)) {
            console.log("Key exhausted/rate limited in generate-schedule, trying next key...");
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    } catch (error: any) {
      console.error("Error in generate-schedule:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/chat", async (req, res) => {
    try {
      const apiKeys = await resolveApiKeys(req);
      let lastError;
      
      for (const apiKey of apiKeys) {
        try {
          const { message } = req.body;
          const ai = new GoogleGenAI({ apiKey });
          const prompt = `
            أنت مساعد ذكي لمنصة "Treehutshea" لأتمتة إنتاج الإعلانات.
            المستخدم يطلب إنشاء حملة إعلانية.
            قم بتحليل طلب المستخدم واستخراج الإعدادات التالية إن وجدت:
            - numPosts: عدد المنشورات (رقم)
            - platforms: المنصات المستهدفة (مصفوفة نصوص، مثلاً ["Instagram", "TikTok"])
            - aspectRatio: أبعاد الفيديو/الصورة (مثلاً "9:16", "1:1")
            - reviewPrompts: هل يريد مراجعة المطالبات قبل التوليد؟ (boolean)
            
            طلب المستخدم: "${message}"
            
            قم بإرجاع النتيجة بصيغة JSON فقط، بدون أي نص إضافي، تحتوي على الحقول التي تمكنت من استخراجها فقط.
          `;

          const response = await ai.models.generateContent({
            model: "gemini-3.5-flash",
            contents: prompt,
            config: {
              responseMimeType: "application/json"
            }
          });

          const text = response.text;
          if (!text) throw new Error("No text returned from Gemini");
          return res.json(JSON.parse(text));
        } catch (error: any) {
          lastError = error;
          if (isRetryableKeyOrCapacityError(error)) {
            console.log("Key exhausted/rate limited in chat, trying next key...");
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    } catch (error: any) {
      console.error("Error in chat:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/proxy-video", async (req, res) => {
    try {
      const apiKeys = await resolveApiKeys(req);
      const { url } = req.body;
      if (!url) {
        return res.status(400).json({ error: "URL is required" });
      }

      console.log("Proxying video URL:", url);

      const fetchWithKey = async (targetUrl: string, key: string) => {
        let urlObj: URL;
        try {
          urlObj = new URL(targetUrl);
        } catch (e) {
          console.log("Relative URL passed to proxy-video, reconstructing with localhost:", targetUrl);
          urlObj = new URL(targetUrl, `http://localhost:${PORT}`);
        }
        
        // If it is a direct Google Storage pre-signed URL, fetch it directly with no modifications
        if (urlObj.hostname.includes('storage.googleapis.com')) {
          console.log("Fetching Google Storage URL directly without key:", targetUrl);
          return await fetch(targetUrl);
        }

        // If it's not a googleapis.com URL, fetch it directly without any key or custom headers
        if (!urlObj.hostname.includes('googleapis.com')) {
          console.log("Fetching non-google URL directly via proxy:", targetUrl);
          return await fetch(targetUrl);
        }

        // For generativelanguage or other Google APIs, ensure alt=media is present for file downloads
        if (!urlObj.searchParams.has('alt')) {
          urlObj.searchParams.set('alt', 'media');
        }
        
        // Set the API key as a query parameter.
        urlObj.searchParams.set('key', key);
        
        console.log("Proxying Google API video request with query key parameter.");
        
        // Fetch following redirects automatically
        return await fetch(urlObj.toString(), {
          redirect: 'follow'
        });
      };

      let response = await fetchWithKey(url, apiKeys[0]);

      // If failed and we have more keys, try them
      if (!response.ok && apiKeys.length > 1) {
        console.log(`Proxy first attempt failed (${response.status}), trying remaining ${apiKeys.length - 1} keys...`);
        for (let i = 1; i < apiKeys.length; i++) {
          try {
            const retryResponse = await fetchWithKey(url, apiKeys[i]);
            if (retryResponse.ok) {
              console.log(`Proxy success with key at index ${i}`);
              response = retryResponse;
              break;
            } else {
              console.warn(`Proxy attempt ${i} failed: ${retryResponse.status}`);
            }
          } catch (err) {
            console.error(`Proxy attempt ${i} error:`, err);
          }
        }
      }

      if (!response.ok) {
        const text = await response.text();
        console.error(`Failed to fetch video after trying all keys: ${response.status} ${response.statusText}`, text);
        return res.status(response.status).json({ error: `Failed to fetch video: ${response.status} ${response.statusText}`, details: text });
      }

      const contentType = response.headers.get('content-type');
      if (contentType) res.setHeader('Content-Type', contentType);
      
      const arrayBuffer = await response.arrayBuffer();
      return res.send(Buffer.from(arrayBuffer));

    } catch (error: any) {
      console.error("Error in proxy-video:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/video-data/:id", async (req, res) => {
    try {
      const fs = await import('fs');
      const path = await import('path');
      
      // Sanitize the ID parameter to prevent any path traversal attacks
      const cleanId = (req.params.id || "").replace(/[^a-zA-Z0-9_\-]/g, "");
      const filePath = path.join(process.cwd(), 'tmp_videos', `video-${cleanId}.mp4`);
      
      if (!fs.existsSync(filePath)) {
        console.log(`[Video Delivery Recovery] Video file not found on disk for cleanId: ${cleanId}. Checking permanent Firestore media storage...`);
        try {
          const stored = await getMediaFromFirestore(db, cleanId);
          if (stored && stored.buffer) {
            const tmpDir = path.join(process.cwd(), 'tmp_videos');
            if (!fs.existsSync(tmpDir)) {
              fs.mkdirSync(tmpDir, { recursive: true });
            }
            fs.writeFileSync(filePath, stored.buffer);
            console.log(`[Video Delivery Recovery] Successfully loaded and cached video from Firestore permanent media storage to ${filePath}`);
          }
        } catch (fsErr: any) {
          console.warn("[Video Delivery Recovery] Error retrieving from Firestore storage:", fsErr.message);
        }
      }

      if (!fs.existsSync(filePath)) {
        console.log(`[Video Delivery Recovery] Video not in Firestore either for cleanId: ${cleanId}. Attempting dynamic recovery from API...`);
        let apiKey: string | null = null;
        try {
          const keys = await resolveApiKeys(req);
          if (keys.length > 0) {
            apiKey = keys[0];
          }
        } catch (keyErr: any) {
          console.warn("[Video Delivery Recovery] No active API keys available for dynamic recovery:", keyErr.message);
        }

        if (apiKey) {
          try {
            
            const isOmni = cleanId.startsWith('v1_') || cleanId.startsWith('interactions-v1_') || cleanId.includes('v1_');
            if (isOmni) {
              // Omni Flash Interaction
              let originalInteractionId = cleanId;
              if (cleanId.startsWith('interactions-v1_')) {
                originalInteractionId = cleanId.replace('interactions-', 'interactions/');
              } else if (cleanId.startsWith('v1_')) {
                originalInteractionId = `interactions/${cleanId}`;
              }

              console.log(`[Video Delivery Recovery] Detected Omni Flash interaction. cleanId: ${cleanId}, originalId: ${originalInteractionId}. Fetching from Google GenAI API...`);
              const ai = new GoogleGenAI({ apiKey });
              const targetGetId = getCleanInteractionId(originalInteractionId);
              const interaction = await ai.interactions.get(targetGetId);
              
              const videoPart = interaction.output_video;
              if (videoPart) {
                let videoBuffer: Buffer | null = null;
                if (videoPart.data) {
                  videoBuffer = Buffer.from(videoPart.data, 'base64');
                } else if (videoPart.uri) {
                  const uriResponse = await fetch(videoPart.uri);
                  if (uriResponse.ok) {
                    videoBuffer = Buffer.from(await uriResponse.arrayBuffer());
                  }
                }
                
                if (videoBuffer) {
                  const tmpDir = path.join(process.cwd(), 'tmp_videos');
                  if (!fs.existsSync(tmpDir)) {
                    fs.mkdirSync(tmpDir, { recursive: true });
                  }
                  fs.writeFileSync(filePath, videoBuffer);
                  console.log(`[Video Delivery Recovery] Successfully recovered and cached Omni video to ${filePath}`);

                  // Save permanently to Firestore media storage
                  try {
                    await saveMediaToFirestore(db, cleanId, videoBuffer, 'video/mp4');
                    console.log(`[Video Delivery Recovery] Permanently saved recovered Omni video to Firestore media storage: ${cleanId}`);
                  } catch (saveErr: any) {
                    console.warn("[Video Delivery Recovery] Failed to save recovered video to Firestore storage:", saveErr.message);
                  }
                }
              }
            } else if (cleanId.startsWith('projects-') && cleanId.includes('-locations-') && cleanId.includes('-operations-')) {
              // Standard Veo Operation
              const match = cleanId.match(/^projects-(.+)-locations-(.+)-operations-(.+)$/);
              if (match) {
                const originalOperationName = `projects/${match[1]}/locations/${match[2]}/operations/${match[3]}`;
                console.log(`[Video Delivery Recovery] Detected Veo operation: ${originalOperationName}. Fetching from Google GenAI API...`);
                
                const ai = new GoogleGenAI({ apiKey });
                const operationState = await ai.operations.getVideosOperation({ operation: { name: originalOperationName } as any });
                
                if (operationState.done && !operationState.error) {
                  const downloadLink = operationState.response?.generatedVideos?.[0]?.video?.uri;
                  if (downloadLink) {
                    const urlObj = new URL(downloadLink);
                    if (!urlObj.searchParams.has('alt')) {
                      urlObj.searchParams.set('alt', 'media');
                    }
                    urlObj.searchParams.set('key', apiKey);
                    
                    const responseVideo = await fetch(urlObj.toString(), { redirect: 'follow' });
                    if (responseVideo.ok) {
                      const videoBuffer = Buffer.from(await responseVideo.arrayBuffer());
                      const tmpDir = path.join(process.cwd(), 'tmp_videos');
                      if (!fs.existsSync(tmpDir)) {
                        fs.mkdirSync(tmpDir, { recursive: true });
                      }
                      fs.writeFileSync(filePath, videoBuffer);
                      console.log(`[Video Delivery Recovery] Successfully recovered and cached Veo video to ${filePath}`);

                      // Save permanently to Firestore media storage
                      try {
                        await saveMediaToFirestore(db, cleanId, videoBuffer, 'video/mp4');
                        console.log(`[Video Delivery Recovery] Permanently saved recovered Veo video to Firestore media storage: ${cleanId}`);
                      } catch (saveErr: any) {
                        console.warn("[Video Delivery Recovery] Failed to save recovered video to Firestore storage:", saveErr.message);
                      }
                    }
                  }
                }
              }
            }
          } catch (recoveryErr: any) {
            console.warn("[Video Delivery Recovery] Legacy temporary video file expired or not found:", recoveryErr.message);
          }
        }
      }
      
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: "لم يتم العثور على ملف الفيديو المطلوب.", expired: true });
      }
      
      const stat = fs.statSync(filePath);
      const fileSize = stat.size;
      const range = req.headers.range;

      if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const chunksize = (end - start) + 1;
        const file = fs.createReadStream(filePath, { start, end });
        const head = {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunksize,
          'Content-Type': 'video/mp4',
        };
        res.writeHead(206, head);
        file.pipe(res);
      } else {
        const head = {
          'Content-Length': fileSize,
          'Content-Type': 'video/mp4',
          'Accept-Ranges': 'bytes'
        };
        res.writeHead(200, head);
        fs.createReadStream(filePath).pipe(res);
      }
    } catch (error: any) {
      console.error("Error serving video:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
  server.timeout = 600000; // 10 minutes
}

startServer();
