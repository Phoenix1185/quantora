# QUANTORA blueprint gap analysis

Compared against `QUANTORA_AI_Full_Product_Blueprint_v4_MINIMAL_TRADE_DASHBOARD-1.pptx` on 2026-12-18.

## Already implemented

- Telegram Mini App authentication with server-side `initData` validation and session handling.
- Bot onboarding, notifications, support, broadcasts, and worker/outbox delivery.
- Mobile-first navigation for Trade, Friends, Farm, Gifts, Tasks, and Account.
- Append-only, double-entry **points** ledger with idempotency and reconciliation.
- Farm claims, gifts, task submissions/proof review, referrals, admin roles, audit logs, support, and reports.
- Simulated trading UI with an explicit disclaimer that no real orders are placed.

## Critical gaps

The repository is intentionally a points-only product. It does **not** implement the blueprint's real-money requirements:

1. Asset-aware USDT ledger and treasury-liability accounting.
2. Isolated HD wallet service, address derivation, chain monitoring, token validation, confirmations, reorg handling, and signed deposit webhooks.
3. Withdrawal reservation, eligibility/risk checks, admin approval, dual control, actual payout broadcasting, transaction-hash verification, and reconciliation.
4. Live exchange/broker market data and execution with order/fill reconciliation and independently verifiable P&L.
5. Financial risk bands, payout locks, emergency controls, treasury limits, and incident operations.
6. Funded reward/commission budgets and clear separation of principal, earned income, task/referral rewards, and promotional credits.
7. Jurisdiction-specific legal, AML/KYC, sanctions, consumer-protection, privacy, and independent security review.

## Safety change in this upgrade

`packages/core/src/readiness.ts` and the admin **Production readiness** page expose these gaps server-side. `REAL_MONEY_ENABLED=true` is treated as a request, not permission: the safety gate always reports `canEnableRealMoney: false` until the provider integrations, financial schema, controls, and reviews are actually implemented.

This is deliberate. Enabling a UI switch or changing copy would not create funded USDT liabilities, a secure signer, a payout rail, or verifiable live trading.

## Recommended implementation sequence

1. Approve the financial model, supported networks/assets, custody model, reward funding, withdrawal policy, and legal scope.
2. Add an asset-aware double-entry ledger and treasury reconciliation before connecting a wallet.
3. Deploy the wallet service separately with isolated signing, allowlists, webhooks, replay protection, and disaster recovery.
4. Add withdrawal reservation/approval/payout workflows with dual control and complete audit records.
5. Integrate one exchange/broker in paper mode first, then live execution only after reconciliation and risk limits pass.
6. Add KYC/AML/sanctions controls, staff 2FA, incident response, restore tests, and independent review.
7. Only then expose real-money user flows and update legal/product copy.
