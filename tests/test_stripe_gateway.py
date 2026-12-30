"""What the gateway sends to Stripe, with the SDK calls replaced."""

import uuid

import pytest
import stripe

from app.services import stripe_gateway

USER = uuid.uuid4()


def _promo(percent_off, duration):
    return stripe.PromotionCode.construct_from(
        {
            "id": "promo_1",
            "promotion": {"type": "coupon", "coupon": {"percent_off": percent_off, "duration": duration}},
        },
        "sk_test",
    )


@pytest.mark.parametrize(
    ("percent_off", "duration", "free"),
    [(100, "forever", True), (100, "repeating", False), (50, "forever", False), (None, "forever", False)],
)
def test_find_promotion_code(monkeypatch, percent_off, duration, free):
    seen = {}

    def fake_list(**kwargs):
        seen.update(kwargs)
        return stripe.ListObject.construct_from({"data": [_promo(percent_off, duration)]}, "sk_test")

    monkeypatch.setattr(stripe.PromotionCode, "list", fake_list)
    assert stripe_gateway.find_promotion_code("friend") == ("promo_1", free)
    assert seen["code"] == "friend"
    assert seen["active"] is True


def test_find_promotion_code_missing(monkeypatch):
    monkeypatch.setattr(
        stripe.PromotionCode, "list", lambda **_: stripe.ListObject.construct_from({"data": []}, "sk_test")
    )
    assert stripe_gateway.find_promotion_code("nope") is None


@pytest.fixture
def sent(monkeypatch):
    params = {}

    def fake_create(**kwargs):
        params.update(kwargs)
        return stripe.checkout.Session.construct_from({"url": "https://checkout.stripe.test/s"}, "sk_test")

    monkeypatch.setattr(stripe.checkout.Session, "create", fake_create)
    return params


def test_session_without_code_collects_card_and_offers_box(sent):
    stripe_gateway.create_checkout_session("cus_1", "price_1", 14, USER)
    assert sent["payment_method_collection"] == "always"
    assert sent["allow_promotion_codes"] is True
    assert "discounts" not in sent


def test_session_with_code_applies_discount(sent):
    stripe_gateway.create_checkout_session("cus_1", "price_1", 14, USER, "promo_1")
    assert sent["discounts"] == [{"promotion_code": "promo_1"}]
    assert "allow_promotion_codes" not in sent
    assert sent["payment_method_collection"] == "always"


def test_session_free_forever_skips_card(sent):
    stripe_gateway.create_checkout_session("cus_1", "price_1", 14, USER, "promo_1", free_forever=True)
    assert sent["payment_method_collection"] == "if_required"
