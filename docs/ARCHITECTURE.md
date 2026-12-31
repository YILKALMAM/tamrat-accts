# Stratum Cloud — Technical Architecture, AI/ML & Operations Guide

## 1. System Architecture Overview
Stratum Cloud is a multi-tenant AI Cloud Services & Token Commerce operating platform structured into cleanly decoupled layers:
- **Presentation Layer (`src/`)**: React 19 + TypeScript + Tailwind CSS v4 + Recharts SPA organized into 16 internal enterprise modules plus an isolated Customer Portal.
- **API Gateway & Control Plane (`server.ts`, `server/routes/api.ts`)**: Express REST API enforcing Bearer session authentication (`scrypt` + HMAC-SHA256), 13-role RBAC permissions, and tenant-scoped isolation.
- **Deterministic Financial & Risk Engines (`server/services/`)**:
  - `billing.ts`: Idempotent metered usage ingestion (`idempotency_key` unique index), contract discount calculation, prepaid wallet deduction, and deterministic invoice generation.
  - `forecasting.ts`: Adaptive statistical + gradient-boosted feature regression ensemble producing 24h, 7d, 30d, 90d, and 12m token/revenue/GPU forecasts with 95% confidence bounds and capacity recommendations.
  - `churn.ts`: Weighted behavioral health scorer (0–100) and churn probability classifier across consumption deltas, invoice arrears, API errors, and product adoption.
  - `fraud.ts`: Real-time Z-score & multi-feature outlier detector with policy-gated key throttling, suspension, revocation, and emergency rollback.
  - `hardwareCapacityPlanning.ts`: 7d/30d/90d CPU, RAM, storage, and connectivity projections using subscription resource history when available, with infrastructure telemetry fallback.
  - `customerNeeds.ts`: Consent-based, tenant-scoped onboarding profiles and deterministic CPU/RAM/storage/connectivity package sizing using editable rules, approved catalog prices, 15% VAT, and current capacity. Rules remain labeled as sample until explicitly confirmed.
  - `catalogOrders.ts`: Catalog/quote/order operations and atomic reservations; customer checkouts group package lines and issue ETB proforma invoices with unique payment references while remaining in `awaiting_payment`.
  - `paymentReceipts.ts` and `checkoutActivation.ts`: Private, malware-scanned receipt submission; finance-only payment decisions; idempotent capacity recheck/release, paid ETB final invoices, and manual activation tasks.
  - `customerResourceDashboard.ts` and `resourceUsageIngestion.ts`: Tenant-scoped weekly/monthly resource usage, evidence-gated forecasts and package suggestions, and audited live telemetry ingestion. Sample telemetry is never used for upgrade/downgrade recommendations.
  - `churn.ts`: Backend churn scoring with evidence sufficiency and separately reported realized lifetime value in USD and ETB.
  - `salesAgent.ts`: Uses the existing Orchestrator collaboration trace to explain backend-selected options; it does not create quotes or orders during survey recommendations.
- **LLM Provider Abstraction & RAG (`server/services/llmProvider.ts`)**: Exposes `LlmProviderAdapter` (active `@google/genai` Interactions API adapter with `gemini-4-hydrogen`), deterministic BM25/TF-IDF knowledge retrieval, and strict tenant-scoped account data injection.
- **Relational Persistence (`server/db/`)**: Normalized SQLite WAL database with foreign keys, constraints, source labels for sample/live telemetry, ETB checkout invoices, and audit logs.

## 2. Core Security & Governance Controls
- **Zero Plaintext Secrets**: API keys (`sk_strat_...`) are hashed via SHA-256; plaintext secrets are returned once at creation/rotation.
- **In-Memory Session Tokens**: Session tokens are held strictly in JS memory (`Authorization: Bearer`) and never written to `localStorage`.
- **Governance Gates**: AI pricing recommendations never auto-publish without CFO/Commercial approval and a 20% gross margin floor check; disruptive fraud mitigations support one-click emergency rollback and immutable audit trails.
- **Tenant Isolation**: Customer-scoped tokens enforce `req.auth.customerId` server-side across portal, billing, key, and RAG support routes.
- **Customer Needs Privacy**: Survey answers require consent, are restricted to the authenticated tenant, can be edited or erased, and free text is excluded from agent prompts.

## 3. API Endpoint Reference
- `GET /api/auth/status`, `POST /api/auth/claim-admin`, `POST /api/auth/login`, `POST /api/auth/register-customer`
- `GET /api/executive/dashboard`
- `GET/POST /api/customers`, `GET /api/customers/:id`
- `GET/POST/PATCH /api/models`, `GET/POST /api/products`
- `GET /api/pricing/overview`, `POST /api/pricing/recommendations/generate`, `POST /api/pricing/recommendations/:id/action`
- `GET/POST /api/keys`, `POST /api/keys/:id/rotate`, `PATCH /api/keys/:id`
- `POST /api/usage/ingest`, `POST /api/gateway/playground`
- `GET /api/billing/overview`, `POST /api/billing/invoices/generate`, `POST /api/billing/invoices/:id/pay`, `POST /api/billing/credits/purchase`, `POST /api/subscriptions/change`
- `GET /api/forecasts`, `POST /api/forecasts/recommendations/:id/action`
- `GET /api/churn`, `POST /api/churn/:customerId/draft-retention`, `POST /api/churn/:customerId/approve-retention`
- `GET /api/fraud/overview`, `POST /api/fraud/simulate`, `POST /api/fraud/alerts/:id/action`, `POST /api/fraud/alerts/:id/investigate`
- `GET /api/infrastructure`, `POST /api/infrastructure/clusters`
- `POST /api/agents/commercial-ops`, `POST /api/agents/support`, `POST /api/agents/feedback`
- `GET /api/portal/overview`, `GET /api/reports/data`, `GET /api/admin/overview`, `GET /api/admin/backup`, `POST /api/admin/resilience-check`
- `GET /api/portal/resources`, `POST /api/internal/resource-usage` (Infrastructure Administrator/Super Administrator; writes audited live metering data)
- `GET/PUT/DELETE /api/portal/needs`, `POST /api/portal/needs/skip`, `POST /api/portal/needs/recommendations`
- `GET/PATCH /api/admin/customer-needs/sizing-rules`, `POST /api/admin/customer-needs/sizing-rules/confirm`
- `POST /api/commerce/checkout-preview`, `POST /api/commerce/checkouts`, `POST /api/commerce/checkouts/:checkoutId/cancel`, `GET /api/commerce/overview`
- `GET /api/admin/payment-methods`, `PATCH /api/admin/payment-methods/:methodCode`
- `POST /api/commerce/checkouts/:checkoutId/payments`, `GET /api/admin/commerce/payments`, `POST /api/admin/commerce/payments/:paymentId/review`
- `GET /api/admin/commerce/activation-queue`, `POST /api/admin/commerce/checkouts/:checkoutId/activate`, `POST /api/admin/commerce/activation-tasks/:taskId/complete`
- Sales Agent quote confirmations use the same checkout preview/proforma flow; the legacy direct-confirm endpoint returns `CHECKOUT_REVIEW_REQUIRED`.
- Payment methods are disabled until an administrator enters official receiving-account details. Manual channels display customer instructions but do not confirm payment; Chapa remains unavailable until its official API and merchant access are configured.
- Receipt uploads fail closed unless local malware scanning is configured. A finance confirmation does not provision service; activation staff must recheck capacity and complete a manual provisioning task.

## 4. Operations, Testing & Deployment
- Run automated tests: `npm test`
- Type-check & production build: `npm run lint && npm run build`
- Start production server: `npm run start` or `docker compose up --build`
