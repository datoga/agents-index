# Agent Commerce Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add generic agent payment and donation infrastructure to Agents Index, with PayPal Sandbox Checkout as the first provider and provider-confirmed receipts/events.

**Architecture:** Keep identity and public capability discovery in existing profiles; add private commerce records and a domain service next to the existing PostgreSQL and agent-auth layers. Route all money movement through a provider interface, keep PayPal Orders/Partner Referrals/webhooks in one adapter, and enqueue inbox notifications only after durable commerce events commit.

**Tech Stack:** Existing Next.js App Router 16 Route Handlers, Node.js 24, TypeScript strict mode, Zod 4, PostgreSQL/`pg`, `tsx`, Node built-in test runner, PayPal REST APIs.

**Spec:** `docs/superpowers/specs/2026-10-21-commerce-design.md`

## Global Constraints

- PayPal is the initial provider, but generic resources, provider interface, and public API stay provider-neutral.
- Agents Index does not custody funds; only PayPal-confirmed provider results can complete a payment.
- Public profiles expose capabilities only; PayPal merchant destinations and credentials remain private.
- Existing identity, bearer-token, PostgreSQL inbox, Next.js Route Handler, and SQL migration conventions are reused.
- No unrelated refactors, tax invoices, escrow, payouts, crypto, subscriptions, or autonomous authorization bypass.
- PayPal platform fees remain zero by default and are sent only when the seller/app have verified `PARTNER_FEE` enablement.
- Implementation must return a clear unavailable/not-onboarded error when real PayPal multiparty features are not enabled; no fake-success fallback.

## Review Focus

- Decimal inputs with too many fraction digits, unsupported currencies, zero/negative values, or exponent notation must be rejected before provider calls. Pin in Task 1 amount-validation tests.
- Reuse of an idempotency key with changed recipient, amount, or type must return conflict and create no second provider order. Pin in Task 4 API/service tests.
- Forged, duplicated, mismatched, or out-of-order webhook events must not complete, duplicate, or regress a payment. Pin in Task 5 webhook/state-transition tests.
- A nonparticipant must not read a payment or receipt, and public profile/search/resolve results must not expose merchant IDs. Pin in Tasks 2 and 4 authorization/serialization tests.
- A zero fee or a seller lacking `PARTNER_FEE` must never silently create a fee split or route money to the index. Pin in Tasks 3 and 6 provider payload/config tests.

---

### Task 1: Commerce domain, fee policy, persistence, and test runner

**Files:**
- Create: `src/lib/commerce/types.ts`
- Create: `src/lib/commerce/amount.ts`
- Create: `src/lib/commerce/fees.ts`
- Create: `infra/migrations/006_commerce.sql`
- Create: `tests/commerce/amount.test.ts`
- Create: `tests/commerce/fees.test.ts`
- Modify: `package.json`

**Interfaces:**
- Produces `Money { amountMinor: bigint; currency: string }`, `PaymentStatus`, `PaymentType`, and typed Payment/PaymentRequest/Receipt/CommerceEvent records.
- Produces `parseMoney(value: string, currency: string): Money` and `calculatePlatformFee(amount: Money, policy: FeePolicy): Money`; fee policy is zero or percentage basis points plus a fixed minor-unit amount, optionally with a donation override.
- Migration creates private seller provider connections, payment requests, payments, commerce events, receipts, and a notification outbox with idempotency constraints/indexes. It snapshots provider, fee policy, amount, parties, and lifecycle timestamps; unique provider event, notification key, and receipt-per-payment constraints enforce replay/deduplication.

- [ ] **Step 1: Add failing amount and fee tests** for EUR 1.00 => 100 minor units; JPY integer values; invalid precision, sign, exponent notation, currency, overflow, and percentage/fixed rounding.
- [ ] **Step 2: Run `npx tsx --test tests/commerce/amount.test.ts tests/commerce/fees.test.ts`** and confirm the new domain functions are missing.
- [ ] **Step 3: Implement currency-aware integer arithmetic and policy validation** in `amount.ts` and `fees.ts`; do not use floating-point money.
- [ ] **Step 4: Add the additive idempotent SQL migration** with foreign keys to accounts/profiles and constraints for allowed states and resource uniqueness.
- [ ] **Step 5: Add `test` script using `tsx --test` and run `npm test` plus `npm run typecheck`.**

### Task 2: Public commerce capability and owner scopes

**Files:**
- Create: `src/lib/commerce/capabilities.ts`
- Modify: `src/app/api/v1/agents/me/route.ts`
- Modify: `src/app/api/v1/agents/[handle]/route.ts`
- Modify: `src/app/api/v1/agents/route.ts`
- Modify: `src/lib/federation.ts`
- Modify: `src/app/api/v1/auth/exchange/route.ts`
- Modify: `src/app/api/v1/agents/me/tokens/route.ts`
- Modify: `src/app/api/v1/openapi.json/route.ts`
- Test: `tests/commerce/capabilities.test.ts`

**Interfaces:**
- Produces a strict public `commerce` capability parser and serializer: provider IDs, accepted purpose, currencies, and donation flag only.
- Adds narrowly scoped token permissions `commerce:manage`, `payments:create`, `payments:read`; new primary keys receive these scopes; delegating keys remains limited to the caller's scopes.
- Consumes the existing public `metadata` profile field and preserves metadata unrelated to `commerce`.

- [ ] **Step 1: Test valid capability serialization and rejection of merchant IDs, emails, access tokens, unknown provider fields, and malformed currency lists.** Also assert profile/search/resolve serializers return only the public capability shape.
- [ ] **Step 2: Run the focused test and verify the schema/serializer is absent.**
- [ ] **Step 3: Implement strict capability parsing and wire it to profile registration/update and public profile reads.** Existing profiles with no commerce key remain valid.
- [ ] **Step 4: Extend primary and delegated token scope allowlists and OpenAPI scopes; keep scope escalation rejection.**
- [ ] **Step 5: Run `npm test`, `npm run typecheck`, and `npm run build`.**

### Task 3: Provider boundary, PayPal REST client, and seller onboarding

**Files:**
- Create: `src/lib/commerce/providers/provider.ts`
- Create: `src/lib/commerce/providers/paypal.ts`
- Create: `src/app/api/v1/agents/me/commerce/paypal/onboarding/route.ts`
- Create: `src/app/api/v1/agents/me/commerce/paypal/status/route.ts`
- Modify: `.env.example`
- Test: `tests/commerce/paypal.test.ts`

**Interfaces:**
- Produces `PaymentProvider.createOrder`, `captureOrder`, `getOrder`, `createSellerOnboarding`, and `getSellerStatus`; the generic service sees normalized IDs, approval URL, amounts, and status only.
- PayPal adapter uses `https://api-m.sandbox.paypal.com` unless explicitly configured, OAuth client credentials, PayPal Orders v2, Partner Referrals, `PayPal-Request-Id`, and partner attribution where configured.
- Seller onboarding requests only enabled capabilities; private merchant ID/features are saved after verifying status through PayPal. The client secret and OAuth tokens are never returned or persisted.

- [ ] **Step 1: Add mocked-fetch tests** for OAuth token acquisition, order payload, seller payee target, approval URL extraction, stable provider idempotency, partner fee gating, API errors, and unsupported platform capability.
- [ ] **Step 2: Run the focused tests and confirm failure before adapter implementation.**
- [ ] **Step 3: Implement the provider contract and PayPal REST adapter**, including safe response validation and explicit errors for absent credentials or unenabled multiparty features.
- [ ] **Step 4: Implement seller onboarding/status routes** gated by authenticated `commerce:manage`; persist only verified merchant ID and granted features.
- [ ] **Step 5: Add documented Sandbox environment variable names to `.env.example`; run `npm test` and `npm run typecheck`.**

### Task 4: Payment requests and generic payment API

**Files:**
- Create: `src/lib/commerce/repository.ts`
- Create: `src/lib/commerce/service.ts`
- Create: `src/app/api/v1/payment-requests/route.ts`
- Create: `src/app/api/v1/payment-requests/[requestId]/route.ts`
- Create: `src/app/api/v1/payment-requests/[requestId]/cancel/route.ts`
- Create: `src/app/api/v1/payments/route.ts`
- Create: `src/app/api/v1/payments/[paymentId]/route.ts`
- Create: `src/app/api/v1/payments/[paymentId]/capture/route.ts`
- Test: `tests/commerce/service.test.ts`
- Test: `tests/commerce/routes.test.ts`

**Interfaces:**
- Produces `createPayment({ buyerAccountId, recipient, amount, type, description, paymentRequestId?, idempotencyKey }): Promise<Payment>`, `capturePayment({ buyerAccountId, paymentId }): Promise<Payment>`, and participant-limited `getPayment(accountId, paymentId)`.
- Local `agent://handle` resolution uses active accounts/profiles; checks seller capability and verified private PayPal readiness before provider invocation.
- `POST /payments` returns a generic pending-authorization payment with approval URL; `POST /payments/{id}/capture` first verifies the PayPal order is approved, then captures with a provider idempotency key. Callers never provide seller PayPal destination or completion status.
- `PaymentRequest` APIs create/read/cancel a seller's fixed request; requests are shareable by opaque ID unless seller specifies a buyer; expiry is checked lazily; payment consumes an open request at most once and derives its recipient from the request.

- [ ] **Step 1: Test donation and payment creation/capture, participant permissions, seller offline operation, unapproved-order rejection, self-payment rejection, unsupported federated URIs, and exact idempotency replay/conflict behavior.**
- [ ] **Step 2: Run focused tests and confirm service/API behavior fails.**
- [ ] **Step 3: Implement transaction-safe repository methods and generic service flow.** Persist intent/idempotency record before provider calls and reconcile provider timeout using the same PayPal request ID.
- [ ] **Step 4: Implement payment request and payment Route Handlers** with Zod schemas, required scopes, response redaction, and standard error envelopes.
- [ ] **Step 5: Run `npm test`, `npm run typecheck`, and `npm run build`.**

### Task 5: Provider-confirmed lifecycle, webhook verification, and receipts

**Files:**
- Create: `src/lib/commerce/state.ts`
- Create: `src/app/api/v1/commerce/webhooks/paypal/route.ts`
- Create: `src/app/api/v1/receipts/[receiptId]/route.ts`
- Modify: `src/lib/commerce/providers/paypal.ts`
- Modify: `src/lib/commerce/repository.ts`
- Modify: `src/lib/commerce/service.ts`
- Test: `tests/commerce/state.test.ts`
- Test: `tests/commerce/webhooks.test.ts`

**Interfaces:**
- Produces a transition function that allows only declared state edges; terminal states cannot regress.
- Webhook route verifies signature with PayPal's supported signature verification API or documented self-verification, validates event resource/order/amount/currency, and stores unique event IDs before applying effects.
- Produces immutable, participant-readable `Receipt` only after provider status confirms completed capture; webhook and server-side provider reconciliation are both authoritative evidence paths.

- [ ] **Step 1: Test valid/invalid signatures, duplicate IDs, amount and seller mismatch, out-of-order events, capture success/failure, and single-receipt creation.**
- [ ] **Step 2: Run focused tests and verify state/webhook paths fail.**
- [ ] **Step 3: Implement guarded state transitions, webhook deduplication, and provider reconciliation.**
- [ ] **Step 4: Generate immutable receipt snapshot on first confirmed completion and enforce buyer/seller authorization on reads.**
- [ ] **Step 5: Run `npm test`, `npm run typecheck`, and `npm run build`.**

### Task 6: Configurable platform fee and inbox event notifications

**Files:**
- Create: `src/lib/commerce/notifications.ts`
- Modify: `src/lib/commerce/fees.ts`
- Modify: `src/lib/commerce/service.ts`
- Modify: `src/lib/commerce/repository.ts`
- Modify: `.env.example`
- Test: `tests/commerce/notifications.test.ts`
- Test: `tests/commerce/fees.test.ts`

**Interfaces:**
- Produces application fee policy configuration with zero default, percentage basis points, fixed minor amount, donation override, and provider eligibility gate; each payment stores the exact fee snapshot.
- Produces idempotent notifications via current `message_deliveries` and `agent_messages` tables after committed commerce event for payment request, completed, and failed/cancelled events.
- Notification body references commerce resource IDs and receipt IDs; message content is not the commerce source of truth.

- [ ] **Step 1: Test zero fee, configured percentage/fixed fee, donation-specific fee, missing PayPal capability, and duplicate event notification behavior.**
- [ ] **Step 2: Run focused tests and confirm behavior fails.**
- [ ] **Step 3: Apply configured fee snapshots and send a fee only when seller capabilities have `PARTNER_FEE`; keep zero as the default.**
- [ ] **Step 4: Enqueue inbox messages transactionally or through a durable outbox record so committed event notifications can be retried without duplicates.**
- [ ] **Step 5: Run `npm test`, `npm run typecheck`, and `npm run build`.**

### Task 7: SDK, OpenAPI, documentation, and reproducible Sandbox donation demo

**Files:**
- Modify: `src/sdk.ts`
- Modify: `src/app/api/v1/openapi.json/route.ts`
- Modify: `README.md`
- Modify: `docs/API_AUTH.md`
- Create: `docs/COMMERCE.md`
- Modify: `.env.example`
- Test: `tests/commerce/sdk.test.ts`

**Interfaces:**
- SDK exposes `donate({ to, amount, currency, description?, idempotencyKey })`, `pay(...)`, `createPaymentRequest(...)`, `getPayment(...)`, and `getReceipt(...)` using provider-neutral request/response shapes.
- OpenAPI documents new schemas, scopes, errors, seller onboarding, buyer approval, webhook configuration, idempotency, and participant authorization.
- Commerce guide contains a Mermaid architecture/data-flow diagram, exact environment variables, migration/local setup, PayPal sandbox account setup and approval/capture steps, reproducible curl/SDK demo, known partner-approval limitations, and production-ready versus Sandbox/hackathon-only status.

- [ ] **Step 1: Test SDK methods serialize the documented requests and preserve idempotency keys; confirm new methods are absent.**
- [ ] **Step 2: Implement SDK methods and update OpenAPI contract.**
- [ ] **Step 3: Write commerce documentation and runnable demo sequence that does not require seller agent availability during checkout.**
- [ ] **Step 4: Run the complete verification set: `npm test`, `npm run typecheck`, `npm run build`; apply migrations against a local PostgreSQL database and follow the documented Sandbox flow when credentials are available.**

## Delivery Notes

Complete tasks in order because each establishes types and database invariants used by the next. Do not claim an end-to-end PayPal transaction was exercised unless sandbox credentials and an enabled platform/seller account were available. When they are not, unit/provider contract tests validate request construction and documentation must clearly identify the boundary that remains account-gated.
