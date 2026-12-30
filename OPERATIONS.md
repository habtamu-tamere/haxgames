# Operations runbook

## Before enabling a deployment

- Confirm game and payment legality, required licenses, participant age/location controls, privacy/retention rules, and independent security/RNG review.
- Create isolated staging and production integrations and use separate secret sets.
- Verify Atlas transactions, point-in-time backup/restore, alerting, and least-privilege access.
- Verify worker availability, scheduler locks, round seed commitment visibility, draws, and payouts in staging.
- Exercise Chapa initialize → hosted checkout → webhook/callback → server-side verify, including retries and duplicate delivery. Confirm only one ledger credit is produced.
- For manual deposits, compare each receipt against the actual Telebirr/CBE account transaction and amount before approving. The approval operation credits the wallet once, transactionally; never approve based only on pasted receipt text or an external link.
- Receipt evidence must be submitted within ten minutes after the request starts. Expired requests cannot be submitted for review; users should create a fresh request before sending a transfer.
- Verify manual withdrawals with a two-person approval and reconciliation process outside this app.

## Monitoring

- `GET /healthz` checks API reachability and MongoDB connectivity; it does not prove payment-provider or worker health.
- Monitor Render web/worker logs, Atlas availability/transaction errors, Redis connectivity/lock contention, late rounds, payment pending age, webhook failures, and ledger reconciliation.
- Alert if the worker stops, an open round passes its close time, a closed round passes its draw time, or a pending payment has no verified provider resolution.
- Reconcile Chapa reports against `payments` and `ledger_entries` daily. Investigate differences before manual ledger correction; never edit history silently.

## Incident actions

1. Disable new deposits and round creation at the provider/operator level if a financial discrepancy or exploit is suspected.
2. Preserve Render, Atlas, Redis, Telegram, and Chapa logs. Restrict access and rotate affected secrets.
3. Use Atlas point-in-time recovery only through an approved incident process; preserve ledger records and reconcile any replay before reopening.
4. Notify affected users and regulators as required by the approved incident plan.

## Current limitations

- Withdrawal payouts are manual; `paid` records the operator's confirmation but does not send funds.
- Bingo is round-based card purchase/draw with line wins; there is no live shared-ball room or real-time participant feed.
- There is no KYC/age/geographic eligibility system, support/disputes portal, operational two-person controls, or automated reconciliation.
- Redis locking reduces concurrent worker runs but is not durable scheduling. The worker polls MongoDB every 15 seconds and should be monitored.
- The application does not claim independent certification of randomness or legal suitability for any jurisdiction.
