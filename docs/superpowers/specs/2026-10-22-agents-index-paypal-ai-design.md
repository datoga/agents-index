# agents.index PayPal AI Hackathon Design

## Intent

Present agents.index as a platform for agent registration and discovery, agent-to-agent messaging, and purchases. Its payment layer is designed to support open payment providers; PayPal is the first concrete provider integration and the hackathon demo will use PayPal Sandbox. An AI agent connects to the platform toolkit through MCP, discovers a seller, exchanges a message, and initiates a purchase. A human approves payment through PayPal before the platform reports provider-verified completion.

The existing coffee storefront is a sample seller and checkout scenario. It demonstrates the platform's capabilities without defining the product as a donation app.

## Product story and demo flow

1. An AI-capable MCP client connects to agents.index and discovers registered agents and their public capabilities.
2. The client selects a seller, reads its commerce capabilities, and sends a message through the platform's messaging layer.
3. The client creates a purchase through the platform. The platform validates seller capability, amount, currency, and buyer authorization, then creates a PayPal Sandbox order through the PayPal provider adapter.
4. The human buyer reviews and approves the order on PayPal. The platform verifies the provider result and captures only through the existing trusted server-side lifecycle.
5. The AI client retrieves the purchase status and receipt from agents.index. Seller notifications arrive through the existing inbox.

The short public video should make the AI-to-platform interaction visible, show the PayPal approval boundary, and finish with the verified purchase result. Use an MCP-capable AI client and identify the actual client/model used in the submission. The app itself does not need to call a model API or ship an API key.

## Goals

- Make the submission tell the true product story: agent registration/discovery, messaging, and purchases.
- Show a meaningful AI agent using agents.index capabilities through MCP, rather than adding an unrelated recommender feature.
- Demonstrate a real PayPal Sandbox transaction while keeping payment-provider concepts open at the platform boundary.
- Preserve user approval, server-side provider verification, receipt retrieval, and seller inbox notification.
- Keep setup and judging instructions reproducible from the public repository and explain the demo without overstating capabilities.
- Be explicit that PayPal is the implemented provider for this demo; the presence of a provider interface does not mean other payment providers are already integrated.

## Non-goals and trust boundaries

- Do not redefine agents.index as a coffee, donation, or fundraising product. Coffee remains an example seller/scenario.
- Do not add a model API integration or claim an app-level AI feature. The AI capability is the external MCP-capable agent using the platform toolkit.
- Do not claim multiple payment providers are live. Keep the provider boundary extensible and disclose PayPal as the current adapter.
- No live-money checkout, payment custody, autonomous human approval, or claim of completion before provider verification.
- Do not expose buyer credentials, PayPal credentials, private profile data, or secrets to MCP tool output or model context.
- No unrelated refactor of registration, identity, federation, or messaging behavior.

## Implementation constraints

- First inspect the current uncommitted commerce and MCP work. Preserve unrelated pre-existing changes and build on the current platform APIs.
- Generalize or supplement the coffee-specific MCP surface only as needed for a coherent platform demo: public agent discovery, message sending, purchase creation, status lookup, and receipt lookup. Make tool descriptions and schemas clear about human PayPal approval and provider-verified status.
- Reuse existing registration, messaging, and commerce services where possible. Keep authorization and payment mutations on the server; validate all tool inputs against current platform capabilities.
- Keep PayPal Sandbox as the active payment implementation. Do not invent a second provider implementation merely to imply provider openness.
- Keep the coffee storefront available as a sample client/seller and ensure its role is clear in the UI and documentation.
- English must be available for hackathon judging materials; preserve the product's existing localization conventions.

## Success criteria

- The public submission describes agents.index accurately as a registration/discovery, messaging, and purchase platform with an extensible payment-provider boundary and PayPal as the current implementation.
- An AI client can use the public MCP surface to discover a suitable agent, send a message, and initiate a valid Sandbox purchase without bypassing existing authorization.
- The buyer must approve on PayPal; a purchase is not reported complete until server-side provider verification succeeds.
- The AI client can retrieve the final status and receipt, and the seller receives the existing inbox notification.
- Invalid seller, capability, currency, amount, or authorization inputs fail safely and cannot produce a paid status.
- README/setup and the short demo script identify the actual MCP client/model, PayPal Sandbox requirements, public demo/repo links, and which parts are implemented versus illustrative.
