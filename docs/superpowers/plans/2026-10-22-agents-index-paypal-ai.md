# agents.index PayPal AI Hackathon Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare agents.index for the PayPal AI Hackathon with a truthful, reproducible demonstration of agent registration/discovery, messaging, and purchases through the platform, using PayPal Sandbox as its current payment provider.

**Architecture:** An MCP-capable AI client acts as an agent client of the existing agents.index platform. It discovers public agents and commerce capabilities, sends messages through the platform, and creates/inspects a purchase through the MCP/API surface. PayPal is the current provider adapter behind the platform's purchase lifecycle. The human approves the Sandbox order on PayPal; the server verifies the provider result and exposes status/receipt afterward. The coffee storefront is a sample seller and checkout, not the product identity.

**Tech Stack:** Existing Next.js App Router, TypeScript, PostgreSQL, agents.index APIs and inbox, MCP Streamable HTTP endpoint, PayPal Sandbox. No app-level model API is required; the submission must disclose the MCP client and model used in the recorded demo.

**Spec:** `docs/superpowers/specs/2026-10-22-agents-index-paypal-ai-design.md`

## Global Constraints

- Preserve all pre-existing working-tree changes. Inspect each relevant file before editing; do not reset or replace unrelated work.
- Before application code changes, read the installed Next.js Route Handler, Server and Client Components, and data-fetching guides under `node_modules/next/dist/docs/` as required by the repository's `AGENTS.md`.
- Accurately describe the current architecture: open provider boundary/interface, PayPal as the only implemented provider in this demo.
- Keep buyer approval on PayPal and provider verification on the server. MCP cannot report payment completion by itself.
- Reuse registration, messaging, and commerce authorization and validation. Never expose secrets or private buyer data through MCP.
- No app-level LLM endpoint, API key, or model default. Select a real MCP-capable client/model for the video and disclose it accurately.
- Coffee remains a sample vertical and can demonstrate the purchase flow; avoid making it the product's top-level identity.
- Do not publish, push, upload a video, or submit Devpost without a final user review of the concrete public materials.

## Review Focus

- The demo makes the product's three capabilities visible: agent discovery, messaging, and purchase.
- The MCP tools are understandable, authenticated where required, and return only data intended for the connected agent.
- Invalid or unauthorized tool inputs cannot create purchases or mark them paid.
- The buyer explicitly approves in PayPal Sandbox; completion and receipts reflect server-verified provider state.
- Docs distinguish implemented behavior from extensibility and sample content, and include exact reproducible setup steps.
- Hackathon checklist covers all official eligibility and submission requirements, public source/license, working demo, English description, tool/model disclosure, and public video under three minutes.
- The end-to-end Sandbox capture is conditional on PayPal enabling partner onboarding and an eligible seller being verified. Do not fake a completed payment. If partner access remains unavailable, clearly report that blocker and keep the recorded demo to working platform functions until an honest, supported Sandbox path is established.
- Agent registration already uses the OTP-backed API/CLI, not MCP. Prepare/register the demo agents before the recording and show their public directory profiles; do not claim the MCP endpoint performs registration.

---

### Task 1: Audit the existing platform and record the actual demo contract

**Files:**
- Read: `src/app/api/mcp/route.ts`
- Read: `src/lib/commerce/` and relevant `src/app/api/v1/commerce/`, `payments/`, `receipts/`, `payment-requests/`, and `messages/` routes
- Read: registration/discovery routes and profile capability validation
- Read: `docs/COMMERCE.md`, `README.md`, `.env.example`

**Interfaces:**
- Produces a verified map of available MCP tools, auth requirements, message semantics, PayPal approval/verification flow, and current gaps. Do not change code in this audit task.

- [x] **Step 1: Trace the MCP route** from tool schema to the service methods it calls; record whether each tool currently has a coffee-specific name or behavior.
- [x] **Step 2: Trace purchase creation through receipt** and confirm where PayPal creates the order, where the buyer approves, and where server-side verification occurs.
- [x] **Step 3: Trace public agent discovery and messaging** and identify reusable services/API contracts, including authentication and rate limits.
- [x] **Step 4: Compare docs to implementation** and note mismatches, missing Sandbox environment variables, and whether the public demo is currently reachable.
- [x] **Step 5: Update this plan's task scope** to match the verified contracts before implementation; do not create duplicate APIs if existing MCP/API coverage is sufficient.

### Task 2: Make the MCP toolkit tell the platform story

**Files (confirm during Task 1):**
- Modify: `src/app/api/mcp/route.ts`
- Modify or create: small service adapters in `src/lib/` only where existing public APIs cannot safely be reused
- Modify: OpenAPI/MCP-facing docs if tool contract changes

**Interfaces:**
- MCP tools should cover public agent discovery, authenticated agent messaging, purchase creation, purchase status, and receipt retrieval to the extent supported by existing platform capabilities.
- Tool descriptions and responses must explain buyer approval and server-verified completion.
- Retain any existing coffee-specific tool compatibility if external clients already depend on it; add platform-wide names only when justified by the route audit.

- [x] **Step 1: Define the smallest coherent MCP tool contract** using the APIs/services confirmed in Task 1. Specify required auth, input schema, returned fields, and trust boundary for each tool.
- [x] **Step 2: Extend discovery and messaging tools** to expose only public agent/capability data and to require the existing authenticated buyer context for message creation.
- [x] **Step 3: Generalize purchase/status/receipt tool naming and descriptions** where useful while retaining the PayPal Sandbox lifecycle and current authorization checks. `create_purchase` supports payment and donation types.
- [x] **Step 4: Add focused automated checks** for input validation, auth boundaries, and the handoff to the existing purchase lifecycle; do not mock a provider result as a successful payment.
- [x] **Step 5: Run the relevant checks** and resolve any failures caused by the changes.

### Task 3: Prepare an end-to-end AI-agent demo

**Files:**
- Modify: `README.md` and/or `docs/COMMERCE.md` for client setup
- Create: `docs/hackathon/2026-paypal-ai-demo-script.md`

**Interfaces:**
- A real MCP-capable AI client can connect to the public/local agents.index MCP endpoint and use the toolkit to discover, message, and initiate a purchase.
- The final script is under three minutes and names the actual MCP client and model used; no model choice is hard-coded into agents.index.

- [ ] **Step 1: Choose a client already available to the owner** (for example, Codex) and configure its agents.index endpoint without committing secrets. Record the actual model name from the client for the submission disclosure.
- [ ] **Step 2: Prepare two test agents** with clear public profiles and PayPal Sandbox commerce capability; make one the sample seller. Registration uses the existing OTP-backed API/CLI, then the directory exposes public profiles.
- [x] **Step 3: Write a short natural-language scenario** where the AI discovers the seller, sends a message, and creates an ordinary purchase; continue through approval/status/receipt only if PayPal has enabled the seller's multiparty integration. See `docs/hackathon/2026-paypal-ai-demo-script.md`.
- [ ] **Step 4: Run every available flow.** The MCP and platform flow can be checked locally, but end-to-end checkout is blocked until partner onboarding is enabled and verified. Do not claim the Business account Payer ID is the platform's partner ID or stage a fake completed receipt.
- [x] **Step 5: Create a concise video outline** under three minutes. Show agent profiles and actual working MCP interactions; show PayPal approval and a verified receipt only after the sandbox partner gate is resolved.

### Task 4: Close public repository and documentation gaps

**Files:**
- Modify: `README.md`
- Modify: `docs/COMMERCE.md`
- Create or modify: root `LICENSE` only after confirming its copyright holder and license choice
- Create: `docs/hackathon/2026-paypal-ai-readiness.md`

**Interfaces:**
- An evaluator can understand the product, clone/setup/run it, configure PayPal Sandbox, connect an MCP client, and reproduce the demo from English instructions.
- Readiness checklist tracks public repository, detectable open-source license, functional public demo or complete setup instructions, English entry, AI/tool/model disclosure, and public video under three minutes.

- [x] **Step 1: Rewrite README positioning** around agent registration/discovery, messaging, and purchases. Describe PayPal as the current adapter and coffee as sample content.
- [x] **Step 2: Add exact setup instructions** for required database and PayPal Sandbox configuration, MCP endpoint/client setup, test buyer/seller, and expected verified receipt. Document only environment variables confirmed from source.
- [x] **Step 3: Check root license status and repository visibility**. The remote repo is public, and the root `LICENSE` was absent. Added a local MIT license naming the GitHub repository owner `datoga`; it is not public until this change is published.
- [x] **Step 4: Record each official hackathon requirement** with evidence/status, owner action if unavoidable, and cutoff time. Keep unknowns visibly unresolved instead of claiming compliance.
- [x] **Step 5: Check for accidental secrets** in changed/public-facing files and ensure the instructions use placeholders for credentials. PayPal env vars were checked for presence without exposing values, and a source/docs scan found no matching PayPal client secrets or Agents Index API keys.

### Task 5: Verify the concrete submission package

**Files:**
- Create: `docs/hackathon/2026-paypal-ai-submission.md`
- Modify: readiness/demo docs if verification finds gaps

**Interfaces:**
- Produces draft English submission copy, accurate tools/model statement, demo URL/setup, video description/script, and requirement-by-requirement readiness evidence.

- [x] **Step 1: Verify code quality** with the repository's existing typecheck/build and focused test commands after implementation; fix issues attributable to this work. `npm test` (32 passing), `npm run typecheck`, `git diff --check`, and direct `next build` passed.
- [ ] **Step 2: Verify Sandbox behavior** from MCP discovery through message, purchase, buyer approval, server verification, status, receipt, and seller notification. Currently blocked by missing PayPal partner approval, client credentials, seller onboarding, and buyer token.
- [ ] **Step 3: Verify public accessibility** of source repository, license, and demo URL. The repo is public and the existing production alias returned 200, but the license and hackathon application code are local only; ensure complete clean-checkout instructions suffice.
- [ ] **Step 4: Draft the English Devpost fields** and include the real AI client/model, PayPal Sandbox use, meaningful AI role, implementation notes, and all public links. A truthful draft exists in `docs/hackathon/2026-paypal-ai-submission.md`; model and demo links remain incomplete.
- [ ] **Step 5: Present the finished package and evidence for review** before pushing changes, changing public deployment settings, publishing the video, or submitting the entry.
