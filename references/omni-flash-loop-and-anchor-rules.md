# Gemini Omni Flash Looping & Reference Anchor Rules

This reference document outlines the core prompt architecture and formatting contracts required for **Gemini Omni Flash** commercial video ad prompt generation.

---

## 1. Strict Image vs. Video Prompt Scope Partitioning

* **Rule 1 — Image Prompt Scope (Pure Packaging Reference):**
  * Image Prompts MUST focus **exclusively** on faithful product packaging reproduction (`Reference Image 1`), exact container geometry, label artwork, brand colors, proportions, zero redesign, hero placement on surface, styled fresh `[SCENT_VISUALS]` / `[EXTRACTED_INGREDIENTS]` around base, natural lighting, and static 85mm macro composition.
  * Image Prompts MUST **NEVER** contain visual texture descriptions, product color descriptions, or physical rheology details (e.g. *candied finish*, *goop-pull*, *Bingham plastic*). The AI model already receives the product image as `Reference Image 1`. Textual texture description inside Image Prompts causes double-conditioning errors, resulting in wrong container rendering or distorted labels.
* **Rule 2 — Video Prompt Scope (Dedicated Physical & Motion Layer):**
  * All physical texture, liquid behavior, rheology, viscosity, specular highlights, and motion mechanics MUST be placed **exclusively inside the Video Prompt**.

---

## 2. Multimodal Slot Anchoring (`Reference Image 1`)

* **Natural Language Anchors:** Always use explicit natural language slot anchors (`Reference Image 1`).
* **Forbidden Tag Syntax:** Do **not** embed `@Image1` or `@Video1` string tags in Gemini Omni Flash prompts, as they render as unwanted text artifacts on video frames.

---

## 3. Timestamped 5-Beat Structure (10-Second Generation Cap)

Structure all Video Prompts into 5 distinct 2-second timestamped beats fitting Gemini Omni Flash's 10-second max clip window:

* `[0:00–0:02]` **Beat 1 (The Hook & Pickup):** Hand reaches in, picks up hero container from surface; scent props remain styled at base.
* `[0:02–0:04]` **Beat 2 (Container Mechanics & Dispensing):** Two-handed un-screwing, flip-top opening, or pump pressing; product extraction / dispensing.
* `[0:04–0:06]` **Beat 3 (Extreme Macro Application):** Skin friction spread, texture shearing, goop-pull stretch, or foam transformation.
* `[0:06–0:08]` **Beat 4 (The Payoff / Lineup Cut):** Water rinse, skin hydration payoff, or lineup shot of identical units.
* `[0:08–0:10]` **Beat 5 (Return & Hand Retraction):** Hand returns container to original surface position, snaps/screws cap shut securely, releases grip, and smoothly retracts out of frame, settling back onto `Reference Image 1` static framing for a 100% seamless loop.

---

## 4. Product Collection / Lineup Standardization

* **Identical SKU Requirement:** Any template mentioning a "collection of products" or "lineup of products" MUST be specified as **a lineup of identical units of the exact same product container from Reference Image 1** (multiple units of the exact same product/package).
* **Why:** AI models cannot track multiple different SKUs in a single Ref2V pass. Specifying identical units preserves single-subject tracking continuity.

---

## 5. Structured Audio Contract Format

Format all audio descriptions using the explicit structured contract:

```text
Audio: SFX: [action Foley cues, e.g. click of flip-top cap, cohesive scoop sound, soft slick of oil, placement tap] | Speech: None [or quoted dialogue script] | Music: [ambient music bed]
```
