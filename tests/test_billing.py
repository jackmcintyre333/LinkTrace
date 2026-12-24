"""Subscriptions: Stripe checkout, webhook sync, the founding-member price and the write gate."""


def test_me_exposes_billing_fields(client, auth_headers):
    body = client.get("/auth/me", headers=auth_headers).json()
    assert body["subscription_status"] is None
    assert body["trial_ends_at"] is None
    assert body["current_period_end"] is None
    assert body["is_founding_member"] is False
    assert body["cancel_at_period_end"] is False
