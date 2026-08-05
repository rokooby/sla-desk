# Pactwatch - verified SLA breach settlement

Live: https://rokooby.github.io/sla-desk/

Pactwatch is a GenLayer SLA breach desk. A provider stakes a GEN performance bond, authorizes the consumer wallets allowed to report, and commits to an HTTPS evidence origin. GenLayer validators independently fetch that evidence before agreeing on breach minutes and root cause. Credits are paid from the provider bond only after the rebuttal/challenge path is preserved.

## StudioNet deployment

- Contract: `0x98fe7767Be50340Ae7d39504180598C9aC49d33f`
- Deploy transaction: `0x599b42e73a38d200aa83a0e24171a591f052b08ddc63cdc7d963f37196e817fc`
- Network: GenLayer StudioNet `61999`
- Runner: `py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6`

The deploy receipt reported successful execution with 5/5 validator agreement.

## Review fixes

### Verified evidence and reporter authorization

- Providers commit to an official HTTPS evidence origin at enrolment.
- Incident and rebuttal URLs must use that origin.
- Evidence URLs are unique per agreement.
- Validators fetch the evidence in-contract before measurement, root-cause classification, and rebuttal review.
- Reporter notes are context only and cannot establish facts absent from fetched evidence.
- Only provider-authorized reporter wallets can file incidents.
- Only the stored reporter can claim an accrued credit.

### Rebuttal / challenge window

- `assess_incident` now opens a 48-hour rebuttal window.
- `accrue_credit` is blocked while that window is open.
- If the provider files a rebuttal, accrual stays blocked until `review_rebuttal` completes.
- The provider can explicitly call `waive_rebuttal_window` to decline rebuttal and allow the incident to proceed.
- `get_rebuttal_window` exposes deadline, waived/reviewed status, pending rebuttal status, and whether accrual is currently allowed.

### Closure safety

- `close_agreement` now blocks while any incident for the agreement is unresolved.
- Resolved terminal incident states are only `CLAIMED` or `DISMISSED`.
- Outstanding credits still block closure.

## Main flow

1. Provider calls payable `enrol_provider`.
2. Provider calls `authorize_reporter`.
3. Authorized reporter calls `report_incident`.
4. Validators run `assess_incident`.
5. Provider either files `provider_rebuttal`, calls `waive_rebuttal_window`, or lets the 48-hour window expire.
6. If rebuttal was filed, validators run `review_rebuttal`.
7. `accrue_credit` applies the tiered schedule.
8. Reporter calls `claim_incident_credit`.
9. Agreement can close only after all incidents are resolved and credits are settled.

## Verification

```powershell
genvm-lint check backend/sla-desk.py --json
python -m pytest tests/direct -v
cd frontend
npm install
npm run build
```

Verified locally:

- GenVM lint: PASS
- Direct tests: 6/6 PASS
- Frontend production build: PASS
- StudioNet deployment: PASS, 5/5 validators AGREE
- StudioNet smoke flow: PASS

StudioNet smoke transactions:

- `enrol_provider`: `0x96a2082abfd6fc1760558b9d224c526eb8b2a3c2364759aad0985bf6b3f6dcce`
- `authorize_reporter`: `0x63878aca156375e2f3cbe2d28e1c83c3147c46c3ddd3b6b6a6591b56c75bb10a`
- `report_incident`: `0xd63b6227be6f0e1dc3f37a1c19aab71f206d3b7530f78739c37414a61d791433`
- `assess_incident`: `0x4e3eef7716ee7a7c183283563974cdbcad9c634c932dc4db964c340a67fb53c5`
- `waive_rebuttal_window`: `0x09dbad94032a89fa1d95920bcc6ec7139b194cc263a3ccc5b8018a6f8f06fdbc`
- `accrue_credit`: `0x8579375d96e72534f09c0571fbc9619603052cc888616f672455f8d9be6a0933`

## Layout

- `backend/sla-desk.py` - pinned GenLayer contract
- `frontend/` - React/Vite client configured for the deployed contract
- `tests/direct/` - authorization, rebuttal-window, closure, payout and upgrade tests
- `tests/integration/` - StudioNet lifecycle smoke
- `REVIEW_RESPONSE.md` - reviewer-facing fix summary

