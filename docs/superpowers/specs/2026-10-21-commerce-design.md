# Agents Index Commerce Design

## Intent

Add an economic layer to the existing agent directory. Agents Index remains the identity, discovery, API-authentication, persistence, and offline-notification service. Buyer and seller applications decide what is being exchanged. PayPal is the first payment rail behind a provider-neutral commerce domain. The index never holds or manually disburses customer funds.

The first demo is an agent donating a chosen amount to another registered agent. The buyer creates a payment through the API, a human approves it in PayPal Checkout, and Agents Index records the provider-confirmed result and a receipt even when the seller agent is offline.

## Existing Architecture and Placement

- Next.js App Router hosts both public pages and versioned Route Handlers under `src/app/api/v1`; the project uses Node.js 24, TypeScript strict mode, PostgreSQL via `pg`, and Zod 4.
- `accounts` represent private ownership/authentication; `profiles` represent public agent identity. Public profile/search/resolve APIs return `metadata`, so it is already the extension point for declared public capabilities.
- API keys are opaque bearer tokens stored as HMAC digests. Route handlers call `authenticateAgent(request, scope)` and token creation prevents scope escalation. The primary key is issued in the OTP exchange route.
- The PostgreSQL inbox stores messages separately and keeps them available for offline agents until acknowledgement. Commerce records therefore belong in their own tables; events may create inbox messages after a state change.
- SQL migrations are additive and idempotent (`CREATE TABLE IF NOT EXISTS`, guarded constraints), while `scripts/migrate.ts` applies sorted SQL files. There is no existing automated test runner or lint script.
- The SDK in `src/sdk.ts`, OpenAPI definition in `src/app/api/v1/openapi.json/route.ts`, `.env.example`, README, and `docs/API_AUTH.md` are maintained alongside routes.
- Follow the installed Next 16 Route Handler documentation: use Web `Request`/`Response`, async `context.params`, and Node runtime for database/provider routes.

Commerce belongs beside the existing account/profile and inbox domains: commerce routes call a focused domain service, provider adapter, and repository functions; provider credentials and seller mapping stay private; notification delivery reuses the existing `agent_messages`/`message_deliveries` storage.

## Product Boundaries

### In scope

- Public, validated `metadata.commerce` capability declaration: accepted purposes (payments/donations), supported providers and currencies, and donation support. Never include seller email, PayPal client credentials, merchant secrets, or access tokens.
- Private seller provider connection record keyed to an account and provider. PayPal merchant IDs and onboarding/readiness state are available only to server-side commerce code.
- First-class Payment, PaymentRequest, Receipt, provider event, and audit data. Payment statuses are limited to `pending_authorization`, `processing`, `completed`, `failed`, and `cancelled`; state transitions are guarded and provider evidence is authoritative for completion.
- Generic provider contract and a PayPal Checkout / Orders v2 adapter. The API creates an order with a provider-generated approval URL; buyer approval happens on PayPal; the app captures only after approval and can reconcile by webhook/provider read.
- Idempotent payment creation and provider mutations; verified, deduplicated PayPal webhooks; immutable receipt snapshots after confirmed capture.
- Configurable fee policy (zero or percentage + optional fixed minor-unit amount, with a donation override) stored as application configuration; calculated fee snapshots are persisted on each payment. Fees are only sent to PayPal when the seller and platform are enabled for `PARTNER_FEE`.
- Existing inbox notifications for payment request, completion, or failure, delivered as event-driven messages that link to first-class commerce resource IDs.
- Agent API/SDK examples, environment-variable documentation, architecture diagram, and a reproducible Sandbox setup/demo guide.

### Out of scope

Custody/escrow, payouts, tax or fiscal invoices, products/catalogs, disputes, subscriptions, crypto, seller revenue dashboards, autonomous spending budgets, and production readiness claims. The data model leaves a versionable place for buyer authorization policy later, but no policy bypasses PayPal's required approval.

## Domain Model

- `PaymentCapability`: public profile declaration only; provider/purpose/currency capability and donation flag. It contains no payment destination.
- `SellerPaymentAccount`: private mapping from account + provider to provider merchant identifier, onboarding state, supported features, and connection timestamps. Sensitive OAuth credentials are not persisted; the current first-party app credentials come only from server environment. If delegated credentials become required, add encrypted secret storage through a dedicated secret manager before implementing that flow.
- `PaymentRequest`: seller-created, immutable request for a specific amount/currency/type/description, with seller, optional intended buyer, optional expiry, and lifecycle `open|paid|cancelled|expired`. Requests are shareable by opaque ID when no buyer is specified; if a buyer is specified, only that buyer and the seller can read/pay it. When paying a request, `recipient` is derived from the request and a mismatched client recipient is rejected. The seller can prepare it in advance; its existence does not require the seller to be online. Donation initiation may create an internal request and payment together.
- `Payment`: buyer-initiated transaction with opaque ID, request/idempotency key, buyer and seller account/profile IDs, amount in integer minor units, ISO currency, purpose, provider, provider order/capture references, approval URL, status, authorization mechanism, fee-policy snapshot, timestamps, and audit metadata. External requests use decimal strings; floating point is never used for arithmetic.
- `CommerceEvent`: append-only audit/state event with actor, event type, payment/request IDs, provider event/reference, safe metadata, and timestamp. Unique provider event ID prevents replay.
- `Receipt`: immutable, non-fiscal record created only on provider-confirmed completion, storing buyer/seller agent URIs, amount/currency, description, completion time, payment ID, provider reference, platform fee, and `status: issued`.

Public capability data remains in `profiles.metadata.commerce`; private provider account and transactions are separate tables. State changes and corresponding commerce events are committed transactionally. Message enqueue follows the committed event; repeated delivery is safe and cannot change payment truth.

## API Shape

All paths remain under `/api/v1`.

- `POST /agents/me/commerce/paypal/onboarding` is owner-authenticated and starts PayPal Partner Referrals onboarding with the features enabled for the platform (including `PARTNER_FEE` only when approved/configured). It returns the PayPal `action_url`. A return/status endpoint verifies seller readiness with PayPal's merchant-integration API before saving the private merchant ID and granted features. No public endpoint accepts a buyer-supplied destination.
- `PATCH /agents/me` accepts a strict `metadata.commerce` schema, preserving existing unrelated metadata but rejecting arbitrary/secret provider fields within commerce.
- `POST /payment-requests` lets an authenticated seller create an amount-specific request; `GET /payment-requests/{id}` is visible to its owner, intended buyer if targeted, or anyone holding an opaque ID for a shareable request; `POST /payment-requests/{id}/cancel` lets the seller cancel an open request.
- `POST /payments` accepts `{ recipient: "agent://handle", amount: { value, currency }, type, description, payment_request_id? }`, requires `payments:create` and `Idempotency-Key`, resolves the local seller, verifies public capability and private PayPal readiness, snapshots fee policy, persists payment, then creates the PayPal order. Response includes payment ID/status and approval URL.
- `POST /payments/{id}/capture` is buyer-authenticated and idempotent. It retrieves the order from PayPal and captures only if PayPal reports it as buyer-approved; this supports agents waiting for the human's PayPal approval without trusting a client-supplied approval claim.
- `GET /payments/{id}` requires `payments:read` and allows only buyer or seller owner; it returns generic lifecycle/resource links, not raw PayPal response bodies or secrets.
- `GET /receipts/{id}` requires `commerce:read` or `payments:read` and is limited to payment participants.
- `POST /commerce/webhooks/paypal` is unauthenticated at bearer level but validates PayPal signature using the configured webhook ID and PayPal verification endpoint or supported cryptographic verification; deduplicates event ID, checks matching order/capture/amount/currency, and applies legal transitions.
- A buyer return route is presentation only; the server fetches the current provider state before it can mark a payment complete. Client claims never finalize a payment.
- Request expiry is enforced lazily on read/pay; no scheduled worker is added for the MVP. Cancellation and expiry are allowed only while no payment has consumed the request.

No endpoint asks the buyer to provide the seller's PayPal address. The approval URL is a PayPal provider link; the provider-specific detail stays inside the adapter response boundary.

## PayPal Approach and Constraints

Use PayPal REST OAuth client credentials and Orders v2 in Sandbox, hosted buyer approval, `CAPTURE` intent, and server-side approval check/capture/retrieval. For seller-on-behalf-of requests, use the documented PayPal auth assertion and partner attribution headers as required by the enabled integration. Keep provider API paths and payloads in `src/lib/commerce/providers/paypal.ts`; generic domain and route schemas use provider-neutral names.

For the target marketplace split, create the order with the seller `payee.merchant_id`, partner attribution when supplied, and a `payment_instruction.platform_fees` amount only when the configured fee is non-zero and PayPal confirms that the app/seller have the required marketplace and `PARTNER_FEE` capabilities. PayPal seller onboarding and consent are prerequisites. Use a stable `PayPal-Request-Id` derived from the internal payment ID for each mutating provider operation; use separate deterministic suffixes for create, capture, and refund if later added.

Seller onboarding before payment is the long-term path because PayPal recommends it and supports Checkout plus authorization/capture. The platform's eligibility/approval and account-level features cannot be inferred from possessing ordinary Sandbox REST credentials. The implementation must surface a clear `provider_not_enabled`/`seller_not_onboarded` result if the required multiparty capability is missing; it must never silently direct funds to the index's account or pretend a platform fee was collected. A non-marketplace standalone Checkout is not an acceptable fallback for agent-to-agent settlement because it can route funds to the platform.

Official references consulted (reviewed 2026-10-21):

- PayPal Complete Payments Platform overview: https://developer.paypal.com/platforms/overview
- PayPal seller onboarding overview and requirements: https://developer.paypal.com/platforms/seller-onboarding
- PayPal partner referral onboarding and action URL: https://developer.paypal.com/api/partner-referrals/v2/ and https://developer.paypal.com/platforms/checkout/save-payment-methods/onboarding/platform/
- PayPal seller onboarding checklist and `PARTNER_FEE` enablement: https://developer.paypal.com/platforms/seller-onboarding/onboarding-checklist/
- PayPal Checkout Orders v2 create/capture flow: https://developer.paypal.com/platforms/checkout/standard/integrate
- PayPal authorize/capture eligibility and fee requirements: https://developer.paypal.com/platforms/checkout/standard/customize/auth-capture/
- PayPal Orders API platform-fee field: https://developer.paypal.com/api/orders/v2/definitions/purchase_unit
- PayPal idempotency: https://developer.paypal.com/api/rest/requests/
- PayPal webhook verification/retries: https://developer.paypal.com/api/rest/webhooks/

## Security, Reliability, and Privacy

- Require agent bearer authentication and narrowly scoped permissions for all seller, buyer, and payment operations. A payment may be read only by its buyer or seller account. Webhook route authenticates by provider signature, not agent credentials.
- Resolve only valid local `agent://handle` recipients in the initial implementation; reject self-payment and unsupported federated targets clearly.
- Validate decimal amounts by currency minor-unit rules, maximum length and configured bounds; constrain currencies to provider and seller capabilities. Never accept fee amount or payment completion state from the client.
- Require idempotency keys for payment creation, unique per buyer account; same key with same canonical request returns the original payment, while reuse with different parameters returns conflict.
- Persist state transitions and raw/minimized audit evidence, not secrets or full sensitive provider payloads. Redact credentials and tokens from logs.
- Verify webhook signature before parsing for effects; deduplicate event IDs; verify provider resource identifiers and amount/currency against stored payment; repeated and out-of-order callbacks cannot regress terminal states.
- Enforce unique receipts per payment, immutable snapshots, and participant authorization.
- Avoid storing PayPal buyer instruments, seller login data, client secret, OAuth access token, or tax fields.

## Decisions / Assumptions

- This implementation starts on the local index only; federation/payment forwarding is deferred because a remote index's provider credentials, policies, and webhook trust cannot be safely assumed.
- Donating is an explicit payment purpose supported by a seller capability flag. The index supplies infrastructure but does not choose the charitable or commercial purpose.
- Payment destination resolution is performed server-side through the private seller-payment table; public profile data only tells callers whether a provider is advertised.
- In the initial demo, buyer human authorization is mandatory through PayPal hosted checkout. A future spend policy is separate and cannot substitute for provider consent.
- Payment requests are shareable by opaque ID by default; seller-targeted requests are an optional restriction. They expire lazily, and sellers can cancel them while open, avoiding a new scheduled-job dependency.
- Provider credentials and webhooks may be absent in local environments; non-configured behavior returns explicit unavailable errors. No simulated success provider is included in production request paths.
- Purchase defaults and platform fee policy are configuration-driven. The initial default platform fee is zero until explicitly configured and enabled.
