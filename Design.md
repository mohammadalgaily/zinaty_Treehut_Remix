# Seedance 2.0 Architectural & Design Documentation

This document describes the architectural decisions, design philosophies, state mapping, and global theme variables used in the Seedance 2.0 Template Engine.

---

## 1. Core Architecture

The system operates on a hybrid client-server full-stack model:
*   **Frontend (React + Vite + Tailwind CSS):** A single-screen highly modular dashboard containing legacy template controls, conversational AI agent tabs, and super admin skill managers.
*   **Backend (Express + Drizzle ORM + Firestore):** Hosts `/api/template-agent/chat` which maintains a stateful multi-turn Gemini Agent. The agent executes real-time database queries and mutations via function calling.

---

## 2. Global Theming & CSS Variables

We implement a **strict variable-driven theme system** defined in `:root` and mapped directly into Tailwind CSS 4.0 `@theme` block. Direct color utilities (e.g. `bg-indigo-600`) are replaced with CSS properties to guarantee absolute branding consistency.

### Global Theme Variables

| CSS Custom Property | Tailwind Token | Value | Purpose |
|---|---|---|---|
| `--primary` | `bg-primary` / `text-primary` | `#4f46e5` | Core active button, accents, and branding |
| `--primary-hover` | `hover:bg-primary-hover` | `#4338ca` | Hover state for primary actions |
| `--primary-light` | `bg-primary-light` | `#e0e7ff` | Active tab background and highlight card borders |
| `--success` | `text-success` | `#10b981` | Positive states, active indicators, and checkmarks |
| `--success-light` | `bg-success-light` | `#ecfdf5` | Background for success indicators |
| `--warning` | `bg-warning` | `#f59e0b` | Alert states and default-seeding warnings |
| `--warning-light` | `bg-warning-light` | `#fef3c7` | Background for warn notifications |
| `--danger` | `bg-danger` | `#ef4444` | Destructive actions (deletions) and error dialogs |
| `--danger-light` | `bg-danger-light` | `#fee2e2` | Background for error indicators |
| `--border` | `border-border-custom` | `#e2e8f0` | Standard divider and container framing borders |
| `--text-dark` | `text-text-dark` | `#1e293b` | Primary headings, copy titles, and dark text |
| `--text-light` | `text-text-light` | `#64748b` | Sub-labels, secondary descriptions, and hints |

---

## 3. UI State Map

The page state is divided into three high-fidelity views, screen by screen:

### A. Legacy Template Panel
*   **Actions:** View, Edit, Add, Delete, and Reset templates to defaults.
*   **States handled:** Loading spin, Success feedback banners, and Confirmation buttons for irreversible deletions.

### B. Agentic Chat Interface
*   **Real AI Agent Loop:** Multi-turn Gemini reasoning with function calls (`list_templates`, `create_template`, `update_template`, `delete_template`).
*   **Logs terminal:** Expandable pane showing the backend tool invocations and execution details in raw monospaced format.
*   **Quick Prompts:** Dynamic chips for common administrative tasks (analytical audits, standard correction loops, etc.).

### C. Skills & Tools Config
*   **Super Admin Control:** Enable or disable agent skills and functions.
*   **Modular customization:** Provides a code-editor-style sheet to directly modify instruction prompts of the AI skills.

---

## 4. Documentation & Guidelines

All custom templates and AI-generated outputs adhere to the product-specific design criteria:
*   **Hooks (1-3s):** Visual scroll-stoppers.
*   **Scene (3-8s):** Benefit-driven close-up sequences.
*   **End Screen (8s):** Unavoidable Call to Action.
