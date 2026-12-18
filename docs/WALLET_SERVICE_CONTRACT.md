# QUANTORA wallet-service boundary

The HD wallet service must be a separate deployment and repository. QUANTORA must never receive seed phrases, private keys, signing material, or unrestricted chain RPC credentials.

## Main application to wallet service

`POST /v1/deposit-addresses`

```json
{
  "userReference": "quantora-user-id",
  "asset": "USDT",
  "network": "BEP20",
  "idempotencyKey": "address:quantora-user-id:USDT:BEP20"
}
```

Response:

```json
{
  "addressReference": "wallet-address-ref",
  "address": "0x...",
  "asset": "USDT",
  "network": "BEP20"
}
```

Only the public deposit address and non-secret reference may be returned. The wallet service owns derivation and custody.

`POST /v1/sweeps/preview` and `POST /v1/sweeps`

Sweep requests must include an idempotency key, an allowlisted treasury destination, asset/network, and an operator/approval reference. The wallet service returns a request ID and later emits the verified transaction hash. A dry-run must be supported.

All service-to-service calls require mTLS or an equivalent authenticated service identity, timestamped requests, replay protection, rate limiting, and structured audit IDs.

## Wallet service to main application

`POST /internal/wallet-events/deposit-confirmed`

```json
{
  "eventId": "chain:network:transaction-hash:log-index",
  "addressReference": "wallet-address-ref",
  "userReference": "quantora-user-id",
  "asset": "USDT",
  "network": "BEP20",
  "amountAtomic": "50000000",
  "transactionHash": "0x...",
  "confirmations": 20,
  "observedAt": "2026-12-18T00:00:00.000Z"
}
```

The webhook must be signed, timestamped, and idempotent. QUANTORA validates the signature, event schema, network/token contract, confirmation threshold, and event ID before posting a single asset-aware ledger transaction. Replayed events must be acknowledged without a second credit.

`POST /internal/wallet-events/payout-completed`

The event includes the withdrawal ID, transaction hash, actual amount, fee, network, sending wallet, and completion timestamp. QUANTORA changes a withdrawal from processing to completed only after validating the signature and matching the reserved liability.

## Required wallet-service capabilities

- HD address derivation with encrypted key material and isolated signing.
- Per-network token-contract allowlists and confirmation policies.
- Chain reorg handling, duplicate-event detection, and durable event cursors.
- Treasury destination allowlists, gas management, dust thresholds, and dry-run sweeps.
- Manual pause/resume controls, failure alerts, backups, restore testing, and incident runbooks.
- Independent audit logs for address allocation, deposits, signing, sweeps, and operator approvals.

The QUANTORA readiness gate remains blocked until this contract is implemented end-to-end and reviewed independently.
