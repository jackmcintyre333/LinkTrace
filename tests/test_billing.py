"""Subscriptions: Stripe checkout, webhook sync, the founding-member price and the write gate."""

import json
import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import select

from app.api import deps
from app.config import settings
from app.models.user import User
from app.services import stripe_gateway


def test_me_exposes_billing_fields(client, auth_headers):
    body = client.get("/auth/me", headers=auth_headers).json()
    assert body["subscription_status"] is None
    assert body["trial_ends_at"] is None
    assert body["current_period_end"] is None
    assert body["is_founding_member"] is False
    assert body["cancel_at_period_end"] is False


# --- Checkout, portal and the founding counter -------------------------------


FOUNDING = "price_founding_test"
STANDARD = "price_standard_test"
WEBHOOK_SECRET = "whsec_test_secret"


@pytest.fixture
def billing_on(monkeypatch):
    monkeypatch.setattr(settings, "stripe_secret_key", "sk_test_x")
    monkeypatch.setattr(settings, "stripe_webhook_secret", WEBHOOK_SECRET)
    monkeypatch.setattr(settings, "stripe_price_founding", FOUNDING)
    monkeypatch.setattr(settings, "stripe_price_standard", STANDARD)


@pytest.fixture
def gateway(monkeypatch):
    """Stands in for Stripe and records what the app asked it to do."""
    calls: dict[str, list] = {"customers": [], "checkouts": [], "portals": []}

    def create_customer(email, user_id):
        calls["customers"].append((email, user_id))
        return f"cus_{len(calls['customers'])}"

    def create_checkout_session(customer_id, price_id, trial_days, user_id):
        calls["checkouts"].append({"customer": customer_id, "price": price_id, "trial_days": trial_days})
        return "https://checkout.stripe.test/session"

    def create_portal_session(customer_id):
        calls["portals"].append(customer_id)
        return "https://billing.stripe.test/portal"

    monkeypatch.setattr(stripe_gateway, "create_customer", create_customer)
    monkeypatch.setattr(stripe_gateway, "create_checkout_session", create_checkout_session)
    monkeypatch.setattr(stripe_gateway, "create_portal_session", create_portal_session)
    return calls


def _update_user(email: str, **fields) -> None:
    with deps._session_factory() as db:
        user = db.scalar(select(User).where(User.email == email))
        for key, value in fields.items():
            setattr(user, key, value)
        db.commit()


def _add_founding_members(count: int, status: str = "active") -> None:
    with deps._session_factory() as db:
        db.add_all(
            User(
                email=f"founder{uuid.uuid4().hex}@example.com",
                password_hash="x",
                subscription_status=status,
                is_founding_member=True,
            )
            for _ in range(count)
        )
        db.commit()


def test_config_disabled_without_key(client):
    body = client.get("/billing/config").json()
    assert body["enabled"] is False
    assert body["trial_days"] == 14
    assert body["founding_limit"] == 1000


def test_config_counts_founding_spots(client, billing_on):
    _add_founding_members(3)
    body = client.get("/billing/config").json()
    assert body["enabled"] is True
    assert body["founding_remaining"] == 997


def test_founding_remaining_ignores_canceled(client, billing_on):
    _add_founding_members(2, status="canceled")
    assert client.get("/billing/config").json()["founding_remaining"] == 1000


def test_founding_remaining_never_negative(client, billing_on):
    _add_founding_members(1002)
    assert client.get("/billing/config").json()["founding_remaining"] == 0


def test_checkout_founding_price_when_spots_left(client, auth_headers, billing_on, gateway):
    resp = client.post("/billing/checkout", headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"url": "https://checkout.stripe.test/session"}
    (checkout,) = gateway["checkouts"]
    assert checkout["price"] == FOUNDING
    assert checkout["trial_days"] == 14


def test_checkout_standard_price_when_founding_full(client, auth_headers, billing_on, gateway):
    _add_founding_members(1000)
    client.post("/billing/checkout", headers=auth_headers)
    assert gateway["checkouts"][0]["price"] == STANDARD


def test_checkout_no_trial_when_trial_used(client, auth_headers, billing_on, gateway):
    _update_user("user@example.com", subscription_status="canceled", trial_ends_at=datetime(2026, 1, 1, tzinfo=UTC))
    client.post("/billing/checkout", headers=auth_headers)
    assert gateway["checkouts"][0]["trial_days"] is None


def test_checkout_conflict_when_live(client, auth_headers, billing_on, gateway):
    _update_user("user@example.com", subscription_status="trialing")
    resp = client.post("/billing/checkout", headers=auth_headers)
    assert resp.status_code == 409
    assert resp.json()["detail"] == "already_subscribed"
    assert gateway["checkouts"] == []


def test_checkout_reuses_customer(client, auth_headers, billing_on, gateway):
    client.post("/billing/checkout", headers=auth_headers)
    client.post("/billing/checkout", headers=auth_headers)
    assert len(gateway["customers"]) == 1
    assert {c["customer"] for c in gateway["checkouts"]} == {"cus_1"}


def test_checkout_unavailable_when_billing_off(client, auth_headers, gateway):
    assert client.post("/billing/checkout", headers=auth_headers).status_code == 503


def test_checkout_requires_auth(client, billing_on):
    assert client.post("/billing/checkout").status_code in (401, 403)


def test_portal_requires_customer(client, auth_headers, billing_on, gateway):
    assert client.post("/billing/portal", headers=auth_headers).status_code == 409


def test_portal_returns_url(client, auth_headers, billing_on, gateway):
    _update_user("user@example.com", stripe_customer_id="cus_9")
    resp = client.post("/billing/portal", headers=auth_headers)
    assert resp.json() == {"url": "https://billing.stripe.test/portal"}
    assert gateway["portals"] == ["cus_9"]


def _event_names(capsys) -> list[str]:
    names = []
    for line in capsys.readouterr().out.splitlines():
        try:
            record = json.loads(line)
        except ValueError:
            continue
        if isinstance(record, dict) and record.get("type") == "business_event":
            names.append(record["event"])
    return names


def test_checkout_started_event_emitted(client, auth_headers, billing_on, gateway, capsys):
    capsys.readouterr()
    client.post("/billing/checkout", headers=auth_headers)
    assert "checkout_started" in _event_names(capsys)
