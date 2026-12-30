"""Subscriptions: Stripe checkout, webhook sync, the founding-member price and the write gate."""

import hashlib
import hmac
import json
import time
import uuid
from datetime import UTC, datetime

import pytest
import stripe
from sqlalchemy import select

from app.api import deps
from app.config import settings
from app.models.user import User
from app.services import billing, stripe_gateway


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

    promos = {
        "FRIEND": ("promo_friend", False),
        "FREEFOREVER": ("promo_free", True),
        "OTHERUSER": ("promo_other", False),
    }

    def find_promotion_code(code):
        return promos.get(code.upper())

    def create_checkout_session(customer_id, price_id, trial_days, user_id, promotion_code_id=None, free_forever=False):
        if promotion_code_id == "promo_other":
            raise stripe.InvalidRequestError("This promotion code cannot be redeemed by this customer.", "discounts")
        calls["checkouts"].append(
            {
                "customer": customer_id,
                "price": price_id,
                "trial_days": trial_days,
                "promo": promotion_code_id,
                "free_forever": free_forever,
            }
        )
        return "https://checkout.stripe.test/session"

    def create_portal_session(customer_id):
        calls["portals"].append(customer_id)
        return "https://billing.stripe.test/portal"

    monkeypatch.setattr(stripe_gateway, "create_customer", create_customer)
    monkeypatch.setattr(stripe_gateway, "create_checkout_session", create_checkout_session)
    monkeypatch.setattr(stripe_gateway, "find_promotion_code", find_promotion_code)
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


def test_config_never_reveals_member_counts(client, billing_on):
    _add_founding_members(3)
    body = client.get("/billing/config").json()
    assert body == {"enabled": True, "founding_available": True, "trial_days": 14}


def test_founding_remaining_counts_live_members(client, billing_on):
    _add_founding_members(3)
    with deps._session_factory() as db:
        assert billing.founding_remaining(db) == 997


def test_founding_remaining_ignores_canceled(client, billing_on):
    _add_founding_members(2, status="canceled")
    with deps._session_factory() as db:
        assert billing.founding_remaining(db) == 1000


def test_founding_unavailable_when_full(client, billing_on):
    _add_founding_members(1002)
    with deps._session_factory() as db:
        assert billing.founding_remaining(db) == 0
    assert client.get("/billing/config").json()["founding_available"] is False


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


def test_checkout_without_coupon_has_no_discount(client, auth_headers, billing_on, gateway):
    client.post("/billing/checkout", headers=auth_headers, json={"coupon": "   "})
    assert gateway["checkouts"][0]["promo"] is None
    assert gateway["checkouts"][0]["free_forever"] is False


def test_checkout_applies_coupon_and_keeps_card(client, auth_headers, billing_on, gateway):
    resp = client.post("/billing/checkout", headers=auth_headers, json={"coupon": " friend "})
    assert resp.status_code == 200, resp.text
    (checkout,) = gateway["checkouts"]
    assert checkout["promo"] == "promo_friend"
    assert checkout["free_forever"] is False
    assert checkout["trial_days"] == 14


def test_checkout_free_forever_coupon_skips_card(client, auth_headers, billing_on, gateway):
    client.post("/billing/checkout", headers=auth_headers, json={"coupon": "FREEFOREVER"})
    assert gateway["checkouts"][0]["free_forever"] is True


def test_checkout_rejects_unknown_coupon(client, auth_headers, billing_on, gateway):
    resp = client.post("/billing/checkout", headers=auth_headers, json={"coupon": "NOPE"})
    assert resp.status_code == 400
    assert resp.json()["detail"] == "That coupon code isn't valid."
    assert gateway["checkouts"] == []


def test_checkout_rejects_coupon_stripe_refuses(client, auth_headers, billing_on, gateway):
    resp = client.post("/billing/checkout", headers=auth_headers, json={"coupon": "OTHERUSER"})
    assert resp.status_code == 400
    assert resp.json()["detail"] == "That coupon code isn't valid."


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


# --- Webhook -------------------------------------------------------------------

TRIAL_END = 1_800_000_000  # 2027-01-15T08:00:00Z
PERIOD_END = 1_802_592_000


def _signed(payload: dict, secret: str = WEBHOOK_SECRET) -> tuple[bytes, dict]:
    """Sign a payload the way Stripe does, so the real SDK verification runs."""
    body = json.dumps(payload).encode()
    ts = int(time.time())
    digest = hmac.new(secret.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return body, {"Stripe-Signature": f"t={ts},v1={digest}", "Content-Type": "application/json"}


def _subscription(status="trialing", price=FOUNDING, customer="cus_1", trial_end=TRIAL_END, cancel=False) -> dict:
    return {
        "id": "sub_1",
        "object": "subscription",
        "customer": customer,
        "status": status,
        "trial_end": trial_end,
        "cancel_at_period_end": cancel,
        "items": {"object": "list", "data": [{"current_period_end": PERIOD_END, "price": {"id": price}}]},
    }


def _event(event_type: str, sub: dict, event_id: str = "evt_1") -> dict:
    return {"id": event_id, "object": "event", "type": event_type, "data": {"object": sub}}


@pytest.fixture
def stripe_state(monkeypatch):
    """What Stripe currently says about sub_1; retrieve_subscription returns it."""
    state = {"sub": _subscription(), "retrieved": 0}

    def retrieve_subscription(subscription_id):
        state["retrieved"] += 1
        return state["sub"]

    monkeypatch.setattr(stripe_gateway, "retrieve_subscription", retrieve_subscription)
    return state


def _post_event(client, event: dict, secret: str = WEBHOOK_SECRET):
    body, headers = _signed(event, secret)
    return client.post("/billing/webhook", content=body, headers=headers)


def _me(client, headers) -> dict:
    return client.get("/auth/me", headers=headers).json()


def test_webhook_rejects_bad_signature(client, billing_on, stripe_state):
    resp = _post_event(client, _event("customer.subscription.created", _subscription()), secret="whsec_wrong")
    assert resp.status_code == 400
    assert stripe_state["retrieved"] == 0


def test_subscription_created_starts_trial(client, auth_headers, billing_on, stripe_state):
    _update_user("user@example.com", stripe_customer_id="cus_1")
    assert _post_event(client, _event("customer.subscription.created", _subscription())).status_code == 200
    me = _me(client, auth_headers)
    assert me["subscription_status"] == "trialing"
    assert me["trial_ends_at"].startswith("2027-01-15T08:00:00")
    assert me["current_period_end"] is not None
    assert me["is_founding_member"] is True


def test_standard_price_is_not_founding(client, auth_headers, billing_on, stripe_state):
    _update_user("user@example.com", stripe_customer_id="cus_1")
    stripe_state["sub"] = _subscription(price=STANDARD)
    _post_event(client, _event("customer.subscription.created", stripe_state["sub"]))
    assert _me(client, auth_headers)["is_founding_member"] is False


def test_webhook_refetches_subscription(client, auth_headers, billing_on, stripe_state):
    """A stale event (says trialing) must not overwrite what Stripe now says (active)."""
    _update_user("user@example.com", stripe_customer_id="cus_1")
    stripe_state["sub"] = _subscription(status="active")
    _post_event(client, _event("customer.subscription.updated", _subscription(status="trialing")))
    assert _me(client, auth_headers)["subscription_status"] == "active"


def test_duplicate_event_processed_once(client, auth_headers, billing_on, stripe_state):
    _update_user("user@example.com", stripe_customer_id="cus_1")
    event = _event("customer.subscription.updated", _subscription())
    assert _post_event(client, event).status_code == 200
    assert _post_event(client, event).status_code == 200
    assert stripe_state["retrieved"] == 1


def test_subscription_deleted_marks_canceled(client, auth_headers, billing_on, stripe_state):
    _update_user("user@example.com", stripe_customer_id="cus_1", subscription_status="active")
    stripe_state["sub"] = _subscription(status="canceled")
    _post_event(client, _event("customer.subscription.deleted", stripe_state["sub"]))
    assert _me(client, auth_headers)["subscription_status"] == "canceled"


def test_cancel_at_period_end_mirrored(client, auth_headers, billing_on, stripe_state):
    _update_user("user@example.com", stripe_customer_id="cus_1")
    stripe_state["sub"] = _subscription(status="active", cancel=True)
    _post_event(client, _event("customer.subscription.updated", stripe_state["sub"]))
    assert _me(client, auth_headers)["cancel_at_period_end"] is True


def test_unknown_customer_ignored(client, billing_on, stripe_state):
    stripe_state["sub"] = _subscription(customer="cus_nobody")
    assert _post_event(client, _event("customer.subscription.created", stripe_state["sub"])).status_code == 200


def test_other_event_types_ignored(client, billing_on, stripe_state):
    resp = _post_event(client, _event("invoice.paid", {"id": "in_1", "object": "invoice"}))
    assert resp.status_code == 200
    assert stripe_state["retrieved"] == 0


def test_trial_started_event_emitted(client, auth_headers, billing_on, stripe_state, capsys):
    _update_user("user@example.com", stripe_customer_id="cus_1")
    capsys.readouterr()
    _post_event(client, _event("customer.subscription.created", _subscription()))
    assert "trial_started" in _event_names(capsys)


def test_activation_and_cancel_events_emitted(client, auth_headers, billing_on, stripe_state, capsys):
    _update_user("user@example.com", stripe_customer_id="cus_1", subscription_status="trialing")
    capsys.readouterr()
    stripe_state["sub"] = _subscription(status="active")
    _post_event(client, _event("customer.subscription.updated", stripe_state["sub"], "evt_a"))
    stripe_state["sub"] = _subscription(status="canceled")
    _post_event(client, _event("customer.subscription.deleted", stripe_state["sub"], "evt_b"))
    names = _event_names(capsys)
    assert "subscription_activated" in names
    assert "subscription_canceled" in names


# --- Write gate ----------------------------------------------------------------

PERSON = {"first_name": "Grace", "last_name": "Hopper", "status": "pending"}


def test_write_blocked_without_subscription(client, auth_headers, billing_on):
    resp = client.post("/connections", json=PERSON, headers=auth_headers)
    assert resp.status_code == 402
    assert resp.json()["detail"] == "subscription_required"


def test_import_blocked_without_subscription(client, auth_headers, billing_on):
    files = {"file": ("people.csv", b"Name\nAda Lovelace\n", "text/csv")}
    assert client.post("/connections/import/preview", files=files, headers=auth_headers).status_code == 402


def test_write_allowed_when_trialing(client, auth_headers, billing_on):
    _update_user("user@example.com", subscription_status="trialing")
    assert client.post("/connections", json=PERSON, headers=auth_headers).status_code == 201


def test_write_allowed_when_past_due(client, auth_headers, billing_on):
    _update_user("user@example.com", subscription_status="past_due")
    assert client.post("/connections", json=PERSON, headers=auth_headers).status_code == 201


def test_read_allowed_when_canceled(client, auth_headers, billing_on):
    _update_user("user@example.com", subscription_status="canceled")
    assert client.get("/connections", headers=auth_headers).status_code == 200
    assert client.get("/reminders/upcoming", headers=auth_headers).status_code == 200


def test_write_allowed_when_billing_off(client, auth_headers):
    assert client.post("/connections", json=PERSON, headers=auth_headers).status_code == 201


def test_settings_not_gated(client, auth_headers, billing_on):
    resp = client.post("/auth/me/onboarding", json={"outcome": "skipped", "step": 0}, headers=auth_headers)
    assert resp.status_code == 200


def test_billing_off_until_fully_configured(client, auth_headers, monkeypatch):
    """A secret key without price ids (half-done setup) must not lock anyone out."""
    monkeypatch.setattr(settings, "stripe_secret_key", "sk_live_x")
    assert client.get("/billing/config").json()["enabled"] is False
    assert client.post("/connections", json=PERSON, headers=auth_headers).status_code == 201


# --- Final review fixes --------------------------------------------------------


def test_trial_used_survives_resubscription(client, auth_headers, billing_on, gateway, stripe_state):
    """trial -> cancel -> resubscribe (no trial) -> cancel must not unlock a second trial."""
    _update_user("user@example.com", stripe_customer_id="cus_1")
    _post_event(client, _event("customer.subscription.created", _subscription(), "evt_t1"))
    stripe_state["sub"] = _subscription(status="active", trial_end=None)
    _post_event(client, _event("customer.subscription.updated", stripe_state["sub"], "evt_t2"))
    stripe_state["sub"] = _subscription(status="canceled", trial_end=None)
    _post_event(client, _event("customer.subscription.deleted", stripe_state["sub"], "evt_t3"))
    assert _me(client, auth_headers)["trial_ends_at"] is not None
    client.post("/billing/checkout", headers=auth_headers)
    assert gateway["checkouts"][-1]["trial_days"] is None


def test_late_event_for_old_subscription_ignored(client, auth_headers, billing_on, stripe_state):
    """A retried 'deleted' for subscription A must not overwrite live subscription B."""
    _update_user(
        "user@example.com", stripe_customer_id="cus_1", stripe_subscription_id="sub_B", subscription_status="active"
    )
    stripe_state["sub"] = {**_subscription(status="canceled"), "id": "sub_A"}
    _post_event(client, _event("customer.subscription.deleted", stripe_state["sub"], "evt_old"))
    assert _me(client, auth_headers)["subscription_status"] == "active"


def test_subscription_found_by_metadata_when_customer_unknown(client, auth_headers, billing_on, stripe_state):
    """Two racing checkouts left the user on another customer id; metadata.user_id still finds them."""
    with deps._session_factory() as db:
        user = db.scalar(select(User).where(User.email == "user@example.com"))
        user.stripe_customer_id = "cus_second"
        user_id = str(user.id)
        db.commit()
    stripe_state["sub"] = {**_subscription(customer="cus_first"), "metadata": {"user_id": user_id}}
    _post_event(client, _event("customer.subscription.created", stripe_state["sub"]))
    me = _me(client, auth_headers)
    assert me["subscription_status"] == "trialing"


def test_customer_creation_is_idempotent_per_user(monkeypatch):
    captured = {}

    class FakeCustomer:
        id = "cus_x"

    def create(**kwargs):
        captured.update(kwargs)
        return FakeCustomer()

    monkeypatch.setattr(stripe_gateway.stripe.Customer, "create", create)
    uid = uuid.uuid4()
    stripe_gateway.create_customer("a@example.com", uid)
    assert captured["idempotency_key"] == f"customer-{uid}"


def test_webhook_work_runs_off_the_event_loop(client, billing_on, monkeypatch):
    """Stripe calls block; they must not run on the event loop (one uvicorn worker)."""
    import asyncio

    from app.services import billing as billing_service

    seen = {}

    def handle_event(db, event):
        try:
            asyncio.get_running_loop()
            seen["on_loop"] = True
        except RuntimeError:
            seen["on_loop"] = False

    monkeypatch.setattr(billing_service, "handle_event", handle_event)
    _post_event(client, _event("customer.subscription.updated", _subscription()))
    assert seen == {"on_loop": False}
