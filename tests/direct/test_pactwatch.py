import json
import re


TERMS = (
    "The API must maintain 99.9% uptime. Any independently evidenced outage "
    "earns a per-minute service credit under the agreement schedule."
)
ORIGIN = "https://status.example.com"
ZERO = "0x0000000000000000000000000000000000000000"


def _hex(account):
    if isinstance(account, (bytes, bytearray)):
        return "0x" + bytes(account).hex()
    return account.as_hex if hasattr(account, "as_hex") else str(account)


def _ids(values):
    return [int(value) for value in values]


def _deploy(direct_vm, direct_deploy, owner):
    direct_vm.warp("2026-07-02T00:00:00Z")
    direct_vm.sender = owner
    return direct_deploy("backend/sla-desk.py")


def _enrol(direct_vm, contract, provider, bond=10**18, rate=100):
    direct_vm.sender = provider
    direct_vm.value = bond
    contract.enrol_provider("Payments API", TERMS, rate, ORIGIN)
    direct_vm.value = 0


def _authorize(direct_vm, contract, provider, reporter, authorized=True):
    direct_vm.sender = provider
    contract.authorize_reporter(0, _hex(reporter), authorized)


def _report(direct_vm, contract, reporter, suffix="outage-1"):
    direct_vm.sender = reporter
    contract.report_incident(
        0,
        f"{ORIGIN}/incidents/{suffix}",
        "Customer requests failed during the independently documented outage window.",
    )


def _mock_assessment(direct_vm, url, minutes, cause, confidence=96):
    direct_vm.mock_web(
        re.escape(url),
        {
            "status": 200,
            "body": (
                "Incident began 2026-07-02 03:12 UTC. API returned HTTP 5xx. "
                "Service restored after the documented service window."
            ),
        },
    )
    direct_vm.mock_llm(
        r"SLA breach adjudicator",
        json.dumps(
            {
                "breach_minutes": minutes,
                "confidence": confidence,
                "rationale": "The official incident timestamps establish the measured window.",
            }
        ),
    )
    direct_vm.mock_llm(
        r"classify the ROOT CAUSE",
        json.dumps({"root_cause": cause}),
    )


def _capture_calls(direct_vm):
    calls = []

    def hook(_vm, request):
        calls.append(request)
        return None

    direct_vm._gl_call_hook = hook
    return calls


def _force_rebuttal_deadline_passed(contract, incident_id=0):
    inc = contract.incidents[incident_id]
    inc.rebuttal_deadline = 1
    contract.incidents[incident_id] = inc


def test_enrol_authorization_topup_and_agreement_views(
    direct_vm, direct_deploy, direct_alice, direct_bob, direct_charlie
):
    contract = _deploy(direct_vm, direct_deploy, direct_alice)

    direct_vm.sender = direct_bob
    direct_vm.value = 0
    with direct_vm.expect_revert("stake a GEN performance bond"):
        contract.enrol_provider("Payments API", TERMS, 100, ORIGIN)

    _enrol(direct_vm, contract, direct_bob, bond=1_000, rate=100)
    agreement = contract.get_agreement(0)
    assert _hex(agreement.provider).lower() == _hex(direct_bob).lower()
    assert agreement.evidence_origin == ORIGIN
    assert int(agreement.bond) == 1_000
    assert _ids(contract.get_agreement_ids()) == [0]
    assert contract.get_counts().split("||")[:2] == ["1", "0"]
    assert contract.get_ledger(999) == ""
    assert contract.is_reporter_authorized(999, _hex(direct_charlie)) is False

    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("only the provider"):
        contract.authorize_reporter(0, _hex(direct_charlie), True)

    _authorize(direct_vm, contract, direct_bob, direct_charlie)
    _authorize(direct_vm, contract, direct_bob, direct_charlie)
    assert contract.is_reporter_authorized(0, _hex(direct_charlie)) is True
    assert int(contract.get_agreement(0).authorized_reporter_count) == 1

    _authorize(direct_vm, contract, direct_bob, direct_charlie, False)
    assert contract.is_reporter_authorized(0, _hex(direct_charlie)) is False
    assert int(contract.get_agreement(0).authorized_reporter_count) == 0

    direct_vm.sender = direct_charlie
    direct_vm.value = 500
    with direct_vm.expect_revert("only the provider may top up"):
        contract.top_up_bond(0)
    direct_vm.value = 0

    direct_vm.sender = direct_bob
    direct_vm.value = 500
    contract.top_up_bond(0)
    direct_vm.value = 0
    assert int(contract.get_agreement(0).bond) == 1_500
    assert contract.get_ledger(0).split("||")[6] == "1500"


def test_reporting_assessment_validators_and_dismissal(
    direct_vm, direct_deploy, direct_alice, direct_bob, direct_charlie
):
    contract = _deploy(direct_vm, direct_deploy, direct_alice)
    _enrol(direct_vm, contract, direct_alice)
    _authorize(direct_vm, contract, direct_alice, direct_bob)

    direct_vm.sender = direct_charlie
    with direct_vm.expect_revert("reporter is not authorized"):
        contract.report_incident(
            0, f"{ORIGIN}/incidents/unauthorized", "A sufficiently long untrusted incident report note."
        )

    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("provider cannot file"):
        contract.report_incident(
            0, f"{ORIGIN}/incidents/provider", "A sufficiently long provider-authored incident report note."
        )

    direct_vm.sender = direct_bob
    with direct_vm.expect_revert("provider-committed origin"):
        contract.report_incident(
            0, "https://attacker.example/outage", "A sufficiently long attacker-controlled incident report note."
        )
    with direct_vm.expect_revert("incident note"):
        contract.report_incident(0, f"{ORIGIN}/incidents/short", "too short")

    _report(direct_vm, contract, direct_bob, "healthy-window")
    with direct_vm.expect_revert("already used"):
        _report(direct_vm, contract, direct_bob, "healthy-window")

    assert _ids(contract.get_incident_ids()) == [0]
    assert _ids(contract.get_agreement_incidents(0)) == [0]
    assert _ids(contract.get_agreement_incidents(999)) == []
    assert int(contract.get_agreement(0).incident_count) == 1

    url = f"{ORIGIN}/incidents/healthy-window"
    _mock_assessment(direct_vm, url, 0, "NONE")
    contract.assess_incident(0)
    assessed = contract.get_incident(0)
    assert int(assessed.status) == 1
    assert int(assessed.breach_minutes) == 0
    assert assessed.root_cause == "NONE"
    assert "Incident began" in assessed.evidence_snapshot

    assert direct_vm.run_validator(index=0) is True
    assert direct_vm.run_validator(index=1) is True
    assert direct_vm.run_validator(
        index=0,
        leader_result={"breach_minutes": 300, "confidence": 50, "rationale": "", "snapshot": ""},
    ) is False
    assert direct_vm.run_validator(
        index=1, leader_result={"root_cause": "OUTAGE"}
    ) is False

    window = contract.get_rebuttal_window(0)
    assert window["can_accrue"] is False

    direct_vm.sender = direct_alice
    contract.waive_rebuttal_window(0)
    window = contract.get_rebuttal_window(0)
    assert window["waived"] is True
    assert window["can_accrue"] is True

    contract.accrue_credit(0)
    dismissed = contract.get_incident(0)
    assert int(dismissed.status) == 4
    assert int(dismissed.credit_wei) == 0
    assert contract.get_counts().split("||") == ["1", "1", "1", "0", "0", "0"]
    with direct_vm.expect_revert("already assessed"):
        contract.assess_incident(0)
    with direct_vm.expect_revert("not assessed"):
        contract.accrue_credit(0)


def test_rebuttal_partial_claim_topup_and_close_full_lifecycle(
    direct_vm, direct_deploy, direct_alice, direct_bob, direct_charlie
):
    contract = _deploy(direct_vm, direct_deploy, direct_alice)
    _enrol(direct_vm, contract, direct_alice, bond=1_000, rate=100)
    _authorize(direct_vm, contract, direct_alice, direct_bob)
    _report(direct_vm, contract, direct_bob, "breach-window")

    incident_url = f"{ORIGIN}/incidents/breach-window"
    _mock_assessment(direct_vm, incident_url, 20, "OUTAGE")
    contract.assess_incident(0)
    direct_vm.clear_validators()
    direct_vm.clear_mocks()

    direct_vm.sender = direct_bob
    with direct_vm.expect_revert("rebuttal window is still open"):
        contract.accrue_credit(0)

    direct_vm.sender = direct_bob
    with direct_vm.expect_revert("only the provider"):
        contract.provider_rebuttal(
            0,
            f"{ORIGIN}/maintenance/unauthorized",
            "The provider has documented an excluded maintenance interval.",
        )

    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("provider-committed origin"):
        contract.provider_rebuttal(
            0,
            "https://attacker.example/rebuttal",
            "The provider has documented an excluded maintenance interval.",
        )

    rebuttal_url = f"{ORIGIN}/maintenance/window-1"
    contract.provider_rebuttal(
        0,
        rebuttal_url,
        "The provider asserts maintenance but asks validators to preserve the measured duration.",
    )
    with direct_vm.expect_revert("pending rebuttal must be reviewed"):
        contract.accrue_credit(0)
    with direct_vm.expect_revert("rebuttal already filed"):
        contract.provider_rebuttal(
            0,
            f"{ORIGIN}/maintenance/window-2",
            "A second pending rebuttal must not replace the evidence already filed.",
        )

    direct_vm.mock_web(
        re.escape(incident_url),
        {"status": 200, "body": "Official incident record confirms a twenty minute service outage window."},
    )
    direct_vm.mock_web(
        re.escape(rebuttal_url),
        {"status": 200, "body": "Maintenance record does not exclude the customer-visible outage window."},
    )
    direct_vm.mock_llm(
        r"independent SLA referee",
        json.dumps({"adjusted_breach_minutes": 20, "note": "The rebuttal does not change the measured breach."}),
    )
    contract.review_rebuttal(0)
    assert direct_vm.run_validator(index=0) is True
    reviewed = contract.get_incident(0)
    assert reviewed.rebutted is True
    assert int(reviewed.breach_minutes) == 20
    assert "Maintenance record" in reviewed.rebuttal_snapshot
    with direct_vm.expect_revert("already adjudicated"):
        contract.review_rebuttal(0)

    contract.accrue_credit(0)
    accrued = contract.get_incident(0)
    assert int(accrued.status) == 2
    assert int(accrued.credit_wei) == 2_000
    assert int(accrued.paid_wei) == 0
    assert int(contract.get_agreement(0).owed_credits_wei) == 2_000

    direct_vm.sender = direct_charlie
    with direct_vm.expect_revert("only owner or provider"):
        contract.close_agreement(0)
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("outstanding credits"):
        contract.close_agreement(0)
    with direct_vm.expect_revert("only the reporter"):
        contract.claim_incident_credit(0)

    calls = _capture_calls(direct_vm)
    direct_vm.sender = direct_bob
    contract.claim_incident_credit(0)
    partial = contract.get_incident(0)
    assert int(partial.status) == 2
    assert int(partial.credit_wei) == 2_000
    assert int(partial.paid_wei) == 1_000
    assert int(contract.get_agreement(0).owed_credits_wei) == 1_000
    assert contract.get_counts().split("||")[4] == "0"
    with direct_vm.expect_revert("bond is exhausted"):
        contract.claim_incident_credit(0)

    direct_vm.sender = direct_alice
    direct_vm.value = 1_000
    contract.top_up_bond(0)
    direct_vm.value = 0
    direct_vm.sender = direct_bob
    contract.claim_incident_credit(0)
    claimed = contract.get_incident(0)
    assert int(claimed.status) == 3
    assert int(claimed.credit_wei) == 2_000
    assert int(claimed.paid_wei) == 2_000
    assert int(contract.get_agreement(0).owed_credits_wei) == 0
    assert contract.get_counts().split("||")[4:] == ["1", "2000"]

    direct_vm.sender = direct_alice
    contract.close_agreement(0)
    closed = contract.get_agreement(0)
    assert int(closed.status) == 1
    assert int(closed.bond) == 0
    assert len(calls) >= 2
    with direct_vm.expect_revert("agreement already closed"):
        contract.close_agreement(0)


def test_rebuttal_window_expires_before_permissionless_accrual(
    direct_vm, direct_deploy, direct_alice, direct_bob, direct_charlie
):
    contract = _deploy(direct_vm, direct_deploy, direct_alice)
    _enrol(direct_vm, contract, direct_alice, bond=10_000, rate=100)
    _authorize(direct_vm, contract, direct_alice, direct_bob)
    _report(direct_vm, contract, direct_bob, "breach-window-no-rebuttal")

    incident_url = f"{ORIGIN}/incidents/breach-window-no-rebuttal"
    _mock_assessment(direct_vm, incident_url, 15, "LATENCY")
    contract.assess_incident(0)

    window = contract.get_rebuttal_window(0)
    assert int(window["deadline"]) > 0
    assert window["can_accrue"] is False

    direct_vm.sender = direct_charlie
    with direct_vm.expect_revert("rebuttal window is still open"):
        contract.accrue_credit(0)

    _force_rebuttal_deadline_passed(contract, 0)
    contract.accrue_credit(0)

    accrued = contract.get_incident(0)
    assert int(accrued.status) == 2
    assert int(accrued.credit_wei) == 1_500


def test_close_blocks_submitted_and_assessed_incidents(
    direct_vm, direct_deploy, direct_alice, direct_bob
):
    contract = _deploy(direct_vm, direct_deploy, direct_alice)
    _enrol(direct_vm, contract, direct_alice, bond=10_000, rate=100)
    _authorize(direct_vm, contract, direct_alice, direct_bob)
    _report(direct_vm, contract, direct_bob, "pending-submitted")

    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("unresolved incidents"):
        contract.close_agreement(0)

    _mock_assessment(direct_vm, f"{ORIGIN}/incidents/pending-submitted", 0, "NONE")
    contract.assess_incident(0)
    with direct_vm.expect_revert("unresolved incidents"):
        contract.close_agreement(0)

    contract.waive_rebuttal_window(0)
    contract.accrue_credit(0)
    contract.close_agreement(0)
    assert int(contract.get_agreement(0).status) == 1


def test_owner_transfer_and_upgrade_guards(
    direct_vm, direct_deploy, direct_alice, direct_bob
):
    contract = _deploy(direct_vm, direct_deploy, direct_alice)

    direct_vm.sender = direct_bob
    with direct_vm.expect_revert("owner only"):
        contract.transfer_ownership(_hex(direct_bob))
    with direct_vm.expect_revert("owner only"):
        contract.upgrade(b"new code")

    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("zero address"):
        contract.transfer_ownership(ZERO)
    contract.transfer_ownership(_hex(direct_bob))

    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("owner only"):
        contract.upgrade(b"new code")
    direct_vm.sender = direct_bob
    with direct_vm.expect_revert("cannot be empty"):
        contract.upgrade(b"")
    contract.upgrade(b"# replacement contract code")
