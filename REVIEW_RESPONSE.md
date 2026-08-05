# Response to GenLayer review

## Reviewer request

> Reporter authorization and contract-side evidence fetching address the earlier request, but the provider can still close with unresolved incidents and permissionless accrual can remove the rebuttal path. Please block closure while incidents are pending and enforce a clear rebuttal or challenge window before credit accrues.

## Fix

- `assess_incident` now records a 48-hour `rebuttal_deadline`.
- `accrue_credit` rejects while the rebuttal window is still open.
- If the provider files `provider_rebuttal`, `accrue_credit` remains blocked until `review_rebuttal` completes.
- The provider can explicitly waive the window with `waive_rebuttal_window` when it does not want to rebut.
- `close_agreement` now scans the agreement incident stream and rejects closure unless every incident is terminal: `CLAIMED` or `DISMISSED`.
- `get_rebuttal_window` exposes the deadline, waived/reviewed flags, pending rebuttal state, and `can_accrue`.
- The frontend exposes the rebuttal/challenge window and provider waiver action in the incident workflow.

## Verification

- GenVM lint: PASS
- Direct tests: 6/6 PASS
- Frontend production build: PASS
- StudioNet deployment: PASS, 5/5 validators AGREE
- StudioNet smoke flow: PASS

## Final contract

- Contract: `0x98fe7767Be50340Ae7d39504180598C9aC49d33f`
- Deployment TX: `0x599b42e73a38d200aa83a0e24171a591f052b08ddc63cdc7d963f37196e817fc`

