# PayPal AI Hackathon readiness — agents.index

**Audit date:** 2026-10-22  
**Project framing:** agent registration and discovery, messaging, and purchases over an extensible payment-provider layer; PayPal Sandbox is the current implementation. The coffee page is an example purchase flow.

## PayPal Sandbox status

| Requirement | Status | Notes |
| --- | --- | --- |
| Developer account and Sandbox enabled | Done | Owner confirms verified on 2026-10-22. |
| Sandbox buyer and seller accounts | Done | Credentials stay in PayPal Developer Dashboard / the owner's vault. |
| Sandbox REST app credentials | Not configured locally (presence check only) | `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET` are both unset in `.env.local` as of the audit. Add them locally when ready; never commit or send them in chat. |
| PayPal platform/partner approval | Blocked | `PAYPAL_PARTNER_ID` is unset and approval is pending. It is required for Partner Referrals and merchant status lookup. A seller's Payer ID is not the platform Partner Merchant ID expected by these calls. Do not represent a normal Business account Payer ID as partner approval. |
| Agents Index PayPal seller onboarding | Blocked on partner capability | Seller needs `commerce:manage`, a completed PayPal referral, and server-verified `payments_receivable`, confirmed primary email, and `PAYMENT` permission. |
| Agents Index buyer API token | Not created | For the MCP flow, grant `payments:create`, `payments:read`, and `messages:send`; add `messages:read` if the same agent should inspect its inbox. The issuing token must itself have these scopes. |
| PayPal Sandbox webhook | Not created | `PAYPAL_WEBHOOK_ID` is unset. The code endpoint is `/api/v1/commerce/webhooks/paypal` (not `/api/paypal/webhook`). Configure the webhook ID on the server. HTTPS can be a deployed endpoint or a temporary HTTPS tunnel. |
| Webhook event handling | Partial by design | `PAYMENT.CAPTURE.COMPLETED` can issue the verified receipt; `PAYMENT.CAPTURE.DENIED`, `CHECKOUT.ORDER.VOIDED`, and `CHECKOUT.PAYMENT-APPROVAL.REVERSED` update failure/cancellation state. `CHECKOUT.ORDER.APPROVED` is accepted and verified but does not itself capture or change payment state; the buyer-return flow calls the authenticated capture endpoint, which verifies the order. |
| End-to-end purchase | Blocked | Requires local credentials, an eligible onboarded seller, the buyer token, and a reachable app. A Payer ID substituted for the platform Partner ID may be tested as a diagnostic only; the current code's Partner Referrals and multiparty calls can reject it. |

### Current local API contract

- Webhook URL path: `https://<host>/api/v1/commerce/webhooks/paypal`
- Seller starts onboarding: `POST /api/v1/agents/me/commerce/paypal/onboarding` with `commerce:manage`
- Seller refreshes verified onboarding: `GET /api/v1/agents/me/commerce/paypal/status` with `commerce:manage`
- Buyer creates a payment: `POST /api/v1/payments` with `payments:create`
- Buyer captures after human PayPal approval: `POST /api/v1/payments/{paymentId}/capture` with `payments:create`
- Buyer reads payment/receipt: payment read and receipt tools/routes with `payments:read`
- Current MCP endpoint is `/api/mcp`; it now exposes `discover_agents`, `send_agent_message`, `read_agent_inbox`, `create_purchase`, status/capture/receipt tools, and keeps the earlier coffee-specific names as compatibility aliases. The update is local and not yet deployed or exercised against a live database.
- Registration remains in the existing OTP-backed API/CLI flow; the demo should prepare its test agents before recording and should not claim registration is performed through MCP.
- Current provider service is PayPal-specific even though the payment types/provider interface allow other provider IDs. Describe the payment layer as designed for an open provider boundary, with PayPal as the only implemented adapter.

## Hackathon submission checklist

| Requirement | Status | Evidence / next action |
| --- | --- | --- |
| Devpost hackathon registration | Unknown | Confirm you clicked “Join Hackathon” with the intended Devpost account; registration is a separate step from submitting the project. |
| Entrant eligibility | Owner to confirm | Rules require an individual to be at least the age of majority where they live and exclude certain sanctioned locations and conflicts. Spain is not listed among the example exclusions, but age and entrant role are not inferable here. |
| Public source repository | Done | GitHub connector verified `datoga/agents-index` as public on 2026-10-22. Publish the final hackathon changes only after review. |
| Detectable open-source license | Added locally | Root `LICENSE` is MIT, with `datoga` (the repository owner) as copyright holder. It becomes visible to Devpost only after the approved changes are published. |
| PayPal Sandbox integration | In progress / blocked for full flow | Source includes Sandbox Orders, approval, capture, and webhook verification; platform seller onboarding is blocked on partner approval. |
| Meaningful AI use | In progress | Planned demo is an MCP-capable AI client using agents.index to discover agents, message, and initiate a purchase. Record the actual client and model; no app-level LLM integration is claimed. |
| Functional demo | Partially verified; hackathon build not deployed | `https://agents-index.vercel.app` returned HTTP 200 on 2026-10-22. Vercel's latest production build points to commit `4603aeb` (“Add federated profiles, avatars, and PostgreSQL messaging”); GitHub's default branch has no `src/app/api/mcp/route.ts` yet. The current local commerce/MCP work is therefore not hosted or verified. |
| Significant hackathon-period update | Implemented locally; submission explanation pending | Explain that the post-Oct 1 work adds the PayPal Sandbox purchase lifecycle, PayPal seller onboarding/webhooks, and the MCP agent workflow to the existing registry. Publish these changes before submitting. |
| English project description / setup | In progress | Update README and Devpost copy to the actual platform story; explicitly label the coffee page as sample content. |
| Public video under 3 minutes | Not done | Record a public video showing the real AI client, agents.index MCP actions, human PayPal approval, and verified result. |
| Tools/models disclosure | Not done | State the actual MCP client, model, PayPal APIs/toolkit used, and what each does. Do not call the PayPal AI Toolkit a model. |
| Judging access through judging period | Not verified | Demo must be free and unrestricted for judges through the end of judging (Dec 15, 2026), with setup instructions or test access if needed. |
| Final Devpost submission | Not done | Prepare all fields and links; review publicly accessible materials before submission. |

## Submission timing

The official deadline is **November 12, 2026 at 12:00 p.m. Pacific Time**, which is **November 12 at 21:00 Europe/Madrid**. Verify the live Devpost page before submission in case the organizer updates timing.

## Official references

- [Hackathon official rules](https://paypalaihackathon.devpost.com/rules)
- [Hackathon resources](https://paypalaihackathon.devpost.com/resources)
- [PayPal AI Toolkit](https://github.com/paypal/AI-Toolkit)
- [PayPal seller onboarding overview](https://developer.paypal.com/platforms/seller-onboarding)
- [PayPal checkout webhook subscriptions](https://developer.paypal.com/docs/multiparty/checkout/apm/reference/subscribe-to-webhooks/)
