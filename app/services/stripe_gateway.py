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


def create_checkout_session(customer_id: str, price_id: str, trial_days: int | None, user_id: UUID) -> str:
    """Hosted checkout for one subscription. The card is collected even during a trial."""
    subscription_data: dict = {"metadata": {"user_id": str(user_id)}}
    if trial_days:
        subscription_data["trial_period_days"] = trial_days
    params: dict = {
        "mode": "subscription",
        "customer": customer_id,
        "client_reference_id": str(user_id),
        "line_items": [{"price": price_id, "quantity": 1}],
        "payment_method_collection": "always",
        # "Add promotion code" box; codes are made in the Stripe Dashboard.
        "allow_promotion_codes": True,
        "subscription_data": subscription_data,
        # Express consent to the auto-renewing terms (California ARL); the
        # Terms URL is set in the Stripe Dashboard's public details.
        "consent_collection": {"terms_of_service": "required"},
        "automatic_tax": {"enabled": settings.stripe_automatic_tax},
        "success_url": f"{_base_url()}/welcome",
        "cancel_url": f"{_base_url()}/start-trial",
    }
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
