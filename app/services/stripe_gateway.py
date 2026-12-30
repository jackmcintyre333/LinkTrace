"""The only module that talks to Stripe. Tests replace these functions.

Every call passes the API key explicitly instead of setting the global
``stripe.api_key``, so settings changes (and tests) take effect at once.
"""

from uuid import UUID

import stripe

from app.config import settings


def _base_url() -> str:
    return settings.app_base_url.rstrip("/")


def create_customer(email: str, user_id: UUID) -> str:
    customer = stripe.Customer.create(
        api_key=settings.stripe_secret_key,
        email=email,
        metadata={"user_id": str(user_id)},
        # Racing checkouts for one user get the same customer back.
        idempotency_key=f"customer-{user_id}",
    )
    return customer.id


def find_promotion_code(code: str) -> tuple[str, bool] | None:
    """An active promotion code by what the customer types (case-insensitive).

    Returns its id and whether it is free forever (100% off, no end date).
    """
    codes = stripe.PromotionCode.list(
        api_key=settings.stripe_secret_key,
        code=code,
        active=True,
        limit=1,
        expand=["data.promotion.coupon"],
    )
    if not codes.data:
        return None
    promo = codes.data[0]
    coupon = promo.promotion.coupon
    free_forever = coupon is not None and coupon.percent_off == 100 and coupon.duration == "forever"
    return promo.id, free_forever


def create_checkout_session(
    customer_id: str,
    price_id: str,
    trial_days: int | None,
    user_id: UUID,
    promotion_code_id: str | None = None,
    free_forever: bool = False,
) -> str:
    """Hosted checkout for one subscription.

    The card is collected even during a trial, unless the promotion code makes
    the subscription free forever.
    """
    subscription_data: dict = {"metadata": {"user_id": str(user_id)}}
    if trial_days:
        subscription_data["trial_period_days"] = trial_days
    params: dict = {
        "mode": "subscription",
        "customer": customer_id,
        "client_reference_id": str(user_id),
        "line_items": [{"price": price_id, "quantity": 1}],
        # A trial owes $0 today too, so "if_required" would skip the card for
        # every trial: only a free-forever code skips it.
        "payment_method_collection": "if_required" if free_forever else "always",
        "subscription_data": subscription_data,
        # Express consent to the auto-renewing terms (California ARL); the
        # Terms URL is set in the Stripe Dashboard's public details.
        "consent_collection": {"terms_of_service": "required"},
        "automatic_tax": {"enabled": settings.stripe_automatic_tax},
        "success_url": f"{_base_url()}/welcome",
        "cancel_url": f"{_base_url()}/start-trial",
    }
    if promotion_code_id:
        params["discounts"] = [{"promotion_code": promotion_code_id}]
    else:
        # Stripe's own "Add promotion code" box; it can't be combined with discounts.
        params["allow_promotion_codes"] = True
    if settings.stripe_automatic_tax:
        # Stripe Tax needs the customer's address; save what Checkout collects.
        params["customer_update"] = {"address": "auto"}
        params["billing_address_collection"] = "required"
    session = stripe.checkout.Session.create(api_key=settings.stripe_secret_key, **params)
    return session.url


def create_portal_session(customer_id: str) -> str:
    session = stripe.billing_portal.Session.create(
        api_key=settings.stripe_secret_key,
        customer=customer_id,
        return_url=f"{_base_url()}/settings",
    )
    return session.url


def retrieve_subscription(subscription_id: str) -> dict:
    return stripe.Subscription.retrieve(subscription_id, api_key=settings.stripe_secret_key).to_dict()


def construct_event(payload: bytes, signature: str) -> dict:
    """Verify the Stripe-Signature header. Raises stripe.SignatureVerificationError or ValueError."""
    return stripe.Webhook.construct_event(payload, signature, settings.stripe_webhook_secret).to_dict()
