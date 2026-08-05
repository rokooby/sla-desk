# Pactwatch

SLA breach desk on GenLayer. Providers stake a GEN performance bond, authorize
consumer wallets and commit to an official HTTPS evidence origin. Validators
independently fetch incident and rebuttal sources before settling credits.

## Contract

- Network: GenLayer Studionet (chain id 61999)
- Address: `0x5761171D02baee01CC6D22313b06B1681C542226`

## Methods

`enrol_provider` (payable), `authorize_reporter`, `top_up_bond` (payable),
`report_incident`, `assess_incident`, `provider_rebuttal`, `review_rebuttal`,
`accrue_credit`, `claim_incident_credit`, `close_agreement`, and read views.

## Run

```bash
npm install
npm run dev
npm run build
```
