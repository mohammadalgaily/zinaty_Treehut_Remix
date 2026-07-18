# System Architecture & Design Specification

This document outlines the architectural patterns, security standards, and technical decisions implemented within the Content Calendar & Creator platform.

## 1. Local Media Persistence Engine (Anti-Expiry Storage)
### The Problem
Previously, the platform stored the temporary links returned by the Google File API (Gemini) or third-party CDNs (such as Fal AI) directly in the Firestore database. However, these assets are temporary and expire (e.g., Google File API uploads are automatically purged by Google after 48 hours). This led to unplayable media errors (`403 Forbidden`) and broken content previews in the client after 48 hours.

### The Engineered Solution
We have built a high-grade backend media preservation layer in `server.ts` that acts as a robust local caching proxy:
- **Omni Flash Videos**: Downloaded automatically upon completion during the polling phase on the server.
- **Standard Veo Videos**: During polling status checks, once the state transitions to `completed`, the server intercepts the temporary `generativelanguage.googleapis.com` URI, downloads the binary payload utilizing the correct active API Key, and commits it locally inside the durable `tmp_videos/` storage folder.
- **Fal AI (Seedance 2.0) Videos**: Intercepted immediately upon completion, downloaded from the temporary Fal CDN link, and saved locally under `tmp_videos/` with a unique, organized identifier.
- **Unified Local URI Route**: All future video posts store a permanent, secure, local relative URL (e.g., `/api/video-data/<id>`) in the Firestore `posts` collection, completely bypassing temporary API dependencies.

---

## 2. Hybrid Styling & Global Variable Theming
The visual system is designed using a hybrid model:
- **Structure & Spacing**: Enforced with Tailwind CSS utility classes (flexbox, grid layouts, fluid bounds, AA-compliant contrast ratios).
- **Theme Variables**: Colors and branding accents are defined via CSS custom variables inside `:root` to ensure strict, clean style synchronization.

---

## 3. Database & State Management
- **Persistence**: Structured content, scheduling queues, brand assets, and user roles are synchronized securely with Google Cloud Firestore.
- **Defensive Error Handling**: Incorporates `handleFirestoreError` conforming strictly to standard diagnostic requirements.
