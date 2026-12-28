# Cova live billing release

Cova Pro has one live price, **$10 USD per month**. The separate Stripe sandbox remains limited to approved test accounts.

## Price change

- New checkouts use the monthly Stripe price `price_1UrkdVCw7PIFg42nwMoKPAHH` on Cova Pro product `prod_VLQwhXJOCpPMnL`. The server verifies a total of 1,000 USD cents for one month before returning the checkout link.
- The $10 price is the live product default. The $29 price, the duplicate $30 product and its $30 price are archived. Keep the historical IDs available for matching past subscriptions and invoices.
- When an owner restarts checkout with an open session at the old price, the server verifies ownership and expires that session before creating another. Existing subscriptions keep their original rate until they end.
- Before releasing, check the configured price against `LIVE_PRO` in `api/_lib/billing.js` and run `npm run test:billing`. After deploying, verify the authenticated checkout shows $10 per month before payment. No charge is needed.

## Activation contract

Production billing is opt-in and fails closed. Required production settings:

- `COVA_BILLING_MODE=live`
- `COVA_BILLING_LIVE_ENABLED=true`
- `COVA_BILLING_ORIGIN=https://covadesk.com`
- `VERCEL_ENV=production` (provided by Vercel)
- `STRIPE_SECRET_KEY`: a live secret/restricted key, stored as sensitive
- `STRIPE_ACCOUNT_ID`: the verified live account, with charges enabled
- `STRIPE_PRO_PRICE_ID=price_1UrkdVCw7PIFg42nwMoKPAHH` in production. Match this value to `LIVE_PRO.monthly`. The checkout service always selects the $10 price, even if an older deployment setting is present.
- `STRIPE_PORTAL_CONFIGURATION_ID`: the live portal configuration
- `STRIPE_WEBHOOK_SECRET`: the live endpoint signing secret, stored as sensitive
- `VITE_COVA_BILLING_ENABLED=true`
- Existing production Upstash and Supabase configuration

Do not reuse sandbox price, portal, account, webhook or entitlement records. Sandbox remains preview-only and owner-allowlisted. Live billing is available only to authenticated Cova owners, with server-owned customer mapping. Live and sandbox durable records are namespaced independently.

Webhook endpoint: `https://covadesk.com/api/billing?webhook=1`. Configure the same supported subscription, invoice and checkout events documented in `stripe-sandbox-billing.md`.

## Preserved safeguards

- Checkout cannot grant Pro from a redirect, client cache or unsigned event.
- Current provider state and a paid matching invoice determine subscription access.
- Scheduled cancellation honors both `cancel_at` and `cancel_at_period_end`.
- Duplicate and reordered events cannot restore canceled access.
- Account deletion checks all live billing owners, not only sandbox allowlisted users.
- Other-owner customer records, test objects in live mode, mismatched accounts and unexpected prices fail closed.
- Existing manual administrator Pro entitlements remain independent.
- Subscription checkout retains the existing card-only, no-promotion, no-automatic-tax configuration; this is not a determination of the business's tax obligations.

## Verification and launch boundary

`npm run test:billing` covers sandbox and live-mode contract tests, raw signed webhook verification, real React desktop/mobile billing with synthetic transport, price/mode presentation, owner switching, revocation and deletion protection. The live-mode browser fixture performs **no real charges**.

The original deployed sandbox hosted checkout, paid Pro grant, portal cancellation, terminal revocation and old-event replay were exercised separately. Those results do not claim a live payment occurred.

The December 28, 2026 release verified the production price setting, active Stripe catalog, webhook configuration and public signup flow on covadesk.com. Checkout tests used a simulated payment provider. An authenticated live checkout and a real payment were outside those checks. Never charge a customer to produce test evidence.

## Customer lifecycle contract

- Billing distinguishes subscription-derived access from independent administrator-included Pro.
- Incomplete, past-due and unpaid subscriptions expose actionable payment-needed states rather than another checkout.
- The recover action accepts no customer, subscription, invoice, price or redirect from the caller. It resolves a single open matching USD subscription invoice from the authenticated owner, checks provider mode and ownership, and returns only its verified Stripe-hosted invoice link. Opening that link never grants access.
- Manage billing continues to use the configured customer portal for payment details and invoice history.
- Status requests are single-flight per owner. An action invalidates stale reads, and focus refresh cannot overwrite a confirmed cancellation.
- Subscription-derived access is rechecked at its paid-through deadline even in an already-open tab. An expired subscription response cannot re-grant Pro. Included grants are independent.
- Cancellation, expiry and failed payments do not delete trades, journal entries, account ownership or saved history.
- The canonical billing suite includes the customer-lifecycle security regressions plus actual desktop/laptop/phone component interaction. Real hosted sandbox checks, signed-webhook receipts and canonical production checks remain separate release evidence, not claims made by synthetic tests.
