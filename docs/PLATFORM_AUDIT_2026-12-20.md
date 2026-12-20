# QUANTORA platform audit and admin-control gap report

**Audit date:** 20 December 2026  
**Repositories:** `quantora` at `/home/ubuntu/quantora`, `quantora-wallet` at `/home/ubuntu/quantora-wallet`  
**Audited commits:** QUANTORA `f51c852`; wallet `27854bf`

## Executive finding

QUANTORA has a working Telegram Mini App, points ledger, Farm, Tasks, Friends, Gifts, support, broadcasts, staff administration, reporting, settings, and a preview-only trading view. The wallet repository now contains an encrypted HD-wallet foundation and a confirmation-aware BEP20 monitor, but real deposits and withdrawals remain disabled.

The main product gaps are domain-specific administration and production test coverage. The existing admin centre already supports users, staff, settings, tasks, gifts, broadcasts, reports, health, readiness, support, and activity. It does not yet provide complete custody administration, USDT-profit administration, worker liveness, or all requested campaign and security controls.

The repository typechecks successfully. Core automated tests could not execute because the configured PostgreSQL test database at `localhost:5432` was unavailable during the audit.

## Status definitions

- **Working:** Implemented in the inspected code and covered by available checks.
- **Partially working:** Implemented, but with material gaps or incomplete enforcement.
- **Missing:** Required by the attached specification and absent from the inspected implementation.
- **Configurable:** An authorized admin can change the setting through existing controls.
- **Owner-only:** Must remain outside ordinary administrator access.
- **Developer-only:** Must remain in deployment or infrastructure configuration.

## Feature inventory

| Feature | Frontend status | Backend status | Database status | Admin controls | Security status | Testing status | Classification | Outstanding issues |
|---|---|---|---|---|---|---|---|---|
| Mini App navigation | Farm, Tasks, Friends, Gifts, Account are reachable through the client shell | Authenticated user APIs exist for the mounted views | User, task, gift, referral, ledger and support records exist | Feature flags are editable in Settings | Telegram initData validation and session cookies exist | Typecheck passes; no browser E2E suite | Working | TradeView and `/api/me/agent` exist but are not in current navigation |
| Farm points | Farm screen exposes balances and accrual data | Claims are ledger-backed, idempotent, rate-limited and capped | Farm state and FarmClaim records exist | Global point-farm controls and per-user point-farm controls exist | Backend needs stronger status and eligibility enforcement on every claim path | Focused tests exist but DB was unavailable | Partially working | QUANT point claim UI is absent; some gates are client-only |
| USDT farm profit | Farm screen displays principal, accrued profit and claim action | Profit claim path updates USDT balance directly | USDT balance and claim records exist | Profit rate and profit history are not fully managed in admin | Backend enforcement is incomplete for status, pause and eligibility | Tests blocked by DB | Partially working | Rate is hard-coded at 0.02% per day and needs validated admin settings |
| Friends and referrals | Telegram deep links, copy/share, direct members and qualification are shown | Direct referral attribution and one-time qualification reward exist | Referral rows, user fields and ledger records exist | Referral enablement, reward and cap settings exist | Cycle prevention and active-referrer checks exist | Focused tests exist but DB was unavailable | Partially working | Current settings intentionally reduce levels to direct referral only; investigation tools are limited |
| Tasks | Available and submitted task views exist | AUTO_CHANNEL, VISIT_LINK, PROOF and MANUAL verification exist; admin review and bulk actions exist | Task, submission, proof and audit records exist | Create, edit, schedule, pause, archive, budgets, slots and review controls exist | URL validation, auth, limits and duplicate checks exist | Task tests exist but DB was unavailable | Working | Telegram worker liveness and some verification edge-case tests remain |
| Gifts and daily rewards | Daily gift, promo redemption and campaign cards exist | Ledger-backed claims, idempotency, windows and eligibility checks exist | Gift campaigns and claims exist | Create, edit, activate, pause and campaign settings exist | Promo secrecy, concurrency and campaign observability need work | Focused tests exist but DB was unavailable | Partially working | Budget races, admin analytics and code storage protections need review |
| Account management | Account identity, balances, status, support, referrals and history are shown | Admin users, status changes, point adjustments and staff management exist | User, account, session, audit and support records exist | User search, status, freeze/adjust controls and staff roles exist | Admin sessions can be revoked; member sessions are not status-bound or individually revocable | Auth tests exist but DB was unavailable | Partially working | Member JWTs do not re-check user status; MFA and member session management are absent |
| QUANT economy | Main/frozen balances and history are visible | Double-entry append-only ledger, reconciliation and admin adjustments exist | Ledger transactions, postings, accounts and audit records exist | Reward settings, reports and audited point adjustments exist | Balance changes require ledger postings and audit records | Ledger tests exist but DB was unavailable | Working | No QUANT conversion exists by design; admin circulation views can be expanded |
| Trading | TradeView shows deterministic market preview and read-only portfolio | No exchange, order, bot, strategy or risk execution exists; trade POST is a refusal/no-op | No live trading persistence exists | Preview enablement, pause and pair settings exist | Readiness blocks live execution | Typecheck and preview tests exist; DB tests blocked | Working for preview | Live trading controls must not be added unless a real engine is implemented |
| Telegram bot and notifications | Bot commands, Mini App buttons and notification links exist | One process runs bot, outbox, broadcasts, housekeeping and alerts | Outbox and broadcast queues exist | Broadcast composer, scheduling, pause/resume/retry and test send exist | Admin route authorization and rate limits exist | Outbox and bot tests exist but DB was unavailable | Partially working | No worker heartbeat, process liveness, raw outbox controls or notification preferences |
| Admin centre | Dashboard, users, staff, tasks, submissions, gifts, broadcasts, reports, health, readiness, support, settings and activity pages exist | Admin authorization and role permissions exist | Audit log and admin session records exist | Settings and domain operations are available by role | Password hashing, session revocation and same-origin checks exist | Typecheck passes; DB tests blocked | Partially working | Roles do not match the requested Super/Finance/Support/Trading/Campaign split exactly; custody section absent |
| Wallet custody | No user wallet UI is wired into QUANTORA admin | Encrypted HD wallet, BIP44 address derivation and BEP20 monitor exist; payout signing is disabled | Wallet DB stores addresses, derivation indexes, settings, events and payouts | Local authenticated wallet policy endpoints exist | Seed is encrypted on host and not returned by APIs | Wallet builds; end-to-end chain tests not complete | Partially working | Owner MFA backup, treasury, sweep, withdrawal verification and admin UI are absent |

## Existing admin controls

The QUANTORA admin application already includes these areas:

- Dashboard statistics and recent activity.
- User search, status filters, segments, exports, user detail, status changes, farm controls and audited point adjustments.
- Staff creation, role assignment, activation/deactivation, password replacement and session revocation on password or deactivation.
- Global settings for welcome points, Farm points, referral reward, Gifts, Tasks, trading preview, feature flags and maintenance mode.
- Task creation, editing, scheduling, archiving, pausing, submission review and bulk review.
- Gift and campaign create/edit/activate/pause controls.
- Broadcast composition, audience targeting, scheduling, pause/resume/cancel, retry and test send.
- Reports, health, readiness, support and audit activity views.

The settings service validates updates with Zod, persists them in `AppSetting`, writes before/after audit data, invalidates its cache, and synchronizes system gift campaigns.

## Missing or incomplete admin controls

### Farm

The admin centre needs validated controls for the USDT profit rate, profit claim history, profit pause state, and profit accounting. The backend must enforce account status, fraud restrictions, farm pause, and eligibility instead of relying on the client button state.

### Friends and referrals

The direct-referral configuration works. The admin centre needs relationship investigation, suspicious-referral views, referral reward history, abuse flags, and per-account restriction actions. The current configuration intentionally collapses referral levels to one level.

### Tasks

Task authoring and review are present. The remaining controls are verification-provider health, worker status, richer reward distribution history, and review audit filters.

### Gifts and campaigns

Campaign management exists. The remaining controls are redemption analytics, budget race protection, daily-claim population views, campaign participant export, and stronger promo-code storage and secrecy rules.

### Accounts and security

User status and balance adjustments are present. Member sessions need status-bound validation or revocation. Sensitive staff actions need MFA or step-up authentication. The requested role model needs a deliberate mapping from current roles rather than a silent rename.

### Notifications

Broadcast management exists. The admin centre lacks bot-worker heartbeat, outbox delivery policy, notification preference controls, dead-letter inspection, and alert configuration.

### Wallet and custody

The wallet needs a dedicated Phoenix admin section for custody health, deposit addresses, monitor cursor, pending confirmations, treasury balances, BNB gas, sweep history, pending withdrawals, transaction verification, and shutdown controls. Recovery material must remain owner-only and must never be exposed to ordinary admins.

## Wallet status at audit time

The separate wallet repository contains:

- `self_hosted_hd` custody mode.
- AES-256-GCM encrypted master wallet file with scrypt-derived encryption key.
- Ethereum/BSC-compatible HD derivation using `m/44'/60'/0'/0/index`.
- PostgreSQL-backed unique derivation indexes.
- BEP20 USDT contract filtering.
- Confirmation-aware Ankr polling and event deduplication.
- Signed QUANTORA webhook delivery for confirmed deposit events.
- Admin-editable wallet policy endpoint.

The following remain disabled or incomplete:

- Production deposit crediting.
- Withdrawal signing and broadcasting.
- Manual withdrawal verification workflow.
- Treasury sweeping.
- BNB gas management.
- Owner-only MFA backup/export.
- Phoenix admin dashboard integration.
- Testnet and recovery drills.

The live wallet policy remains:

```text
depositsEnabled=false
withdrawalsEnabled=false
requireManualApproval=true
fraudHoldEnabled=true
```

## Owner-only and developer-only boundaries

### Owner-only

- Master recovery phrase backup and recovery.
- Root signing credentials.
- Critical custody recovery and key rotation.
- Emergency custody shutdown override.

These functions require step-up authentication and MFA. They must not be available to ordinary staff roles or browser-readable configuration endpoints.

### Developer-only

- Database credentials.
- Master-wallet encryption password.
- RPC credentials.
- Internal webhook secrets.
- Systemd, deployment and infrastructure configuration.
- Source code and migration control.

### System-generated

- Blockchain confirmations.
- Transaction hashes.
- Verified deposit amounts.
- Ledger balances after postings.
- Trading preview results.
- Monitor cursors and timestamps.

## Testing and release blockers

The repository typecheck completed for the QUANTORA workspace. The configured PostgreSQL test database was unavailable, so the existing unit and integration suites did not execute during this audit.

Before enabling production custody, the following tests are required:

1. Create and recover the encrypted HD wallet without exposing mnemonic material.
2. Derive multiple addresses and verify deterministic recovery.
3. Allocate concurrent user addresses without duplicate indexes.
4. Parse BEP20 USDT transfers and ignore other contracts and tokens.
5. Confirm only after the configured block threshold.
6. Reject duplicate logs and replayed webhook events.
7. Exercise reorganization and monitor restart behavior.
8. Credit the QUANTORA USDT ledger atomically.
9. Reserve, approve, decline and release manual withdrawals.
10. Verify submitted transaction hashes independently on BSC.
11. Reject reused transaction hashes and duplicate payout approvals.
12. Test treasury sweeping and gas limits on BSC testnet.
13. Test owner backup, MFA, recovery and emergency shutdown.
14. Verify role boundaries for Super, Finance, Support, Trading and Campaign operations.
15. Run browser checks for every admin page and important member action.

## Recommended implementation order

1. Restore the PostgreSQL test environment and make the existing suites runnable.
2. Add the wallet admin read-only health and monitoring section.
3. Add owner-only MFA backup/export without returning seed material through chat or ordinary APIs.
4. Complete the manual withdrawal and on-chain verification workflow.
5. Add treasury and gas monitoring plus testnet sweeping.
6. Harden member session status enforcement and sensitive admin step-up authentication.
7. Add USDT farm-profit settings and backend enforcement.
8. Add worker heartbeat and notification operations controls.
9. Add campaign analytics and referral-abuse investigation tools.
10. Run the full test and security checklist.
11. Keep production deposits and withdrawals disabled until every wallet test passes and the owner backup procedure is verified.

## Conclusion

QUANTORA is a functioning points-and-preview platform with a substantial admin foundation. It is not yet a fully activated real-funds wallet platform. The correct next work is to close the listed enforcement, custody, admin-observability, and testing gaps while retaining the current production lock.
