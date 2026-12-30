import stripe
from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from app import analytics
from app.api.deps import CurrentUser, DbSession
from app.api.rate_limit import limit_checkout
from app.config import settings
from app.services import billing, stripe_gateway

router = APIRouter(prefix="/billing", tags=["billing"])


class BillingConfig(BaseModel):
    enabled: bool
    # Whether new subscribers still get the founding price. Deliberately not
    # the number of spots left: that would show how many people have joined.
    founding_available: bool
    trial_days: int


class RedirectUrl(BaseModel):
    url: str


class CheckoutRequest(BaseModel):
    coupon: str | None = Field(default=None, max_length=64)


INVALID_COUPON = "That coupon code isn't valid."


@router.get("/config", response_model=BillingConfig)
def config(db: DbSession) -> BillingConfig:
    """Public: whether billing is on and whether the founding price is still offered."""
    return BillingConfig(
        enabled=billing.billing_enabled(),
        founding_available=billing.founding_remaining(db) > 0,
        trial_days=billing.TRIAL_DAYS,
    )


@router.post("/checkout", response_model=RedirectUrl, dependencies=[Depends(limit_checkout)])
def checkout(current_user: CurrentUser, db: DbSession, body: CheckoutRequest | None = None) -> RedirectUrl:
    """Start Stripe Checkout: a 14-day trial with a card, or no trial if this account used one.

    An optional coupon (a Stripe promotion code) is applied up front; one that
    makes the plan free forever skips the card.
    """
    if not billing.billing_enabled():
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="billing_disabled")
    if billing.is_live(current_user):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="already_subscribed")
    if current_user.stripe_customer_id is None:
        current_user.stripe_customer_id = stripe_gateway.create_customer(current_user.email, current_user.id)
        db.commit()
    promo_id, free_forever = None, False
    code = (body.coupon or "").strip() if body else ""
    if code:
        found = stripe_gateway.find_promotion_code(code)
        if found is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=INVALID_COUPON)
        promo_id, free_forever = found
    price_id = billing.choose_price(db)
    trial_days = None if current_user.trial_ends_at is not None else billing.TRIAL_DAYS
    try:
        url = stripe_gateway.create_checkout_session(
            current_user.stripe_customer_id, price_id, trial_days, current_user.id, promo_id, free_forever
        )
    except stripe.InvalidRequestError:
        # The code exists but not for this customer (first-time only, limited
        # to someone else, wrong product...). Without a code, it's a real error.
        if promo_id is None:
            raise
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=INVALID_COUPON) from None
    analytics.emit(
        "checkout_started",
        user_id=current_user.id,
        founding=price_id == settings.stripe_price_founding,
        trial=trial_days is not None,
        coupon=promo_id is not None,
        free_forever=free_forever,
    )
    return RedirectUrl(url=url)


@router.post("/portal", response_model=RedirectUrl)
def portal(current_user: CurrentUser) -> RedirectUrl:
    """Stripe's billing portal: cancel, change card, see invoices."""
    if current_user.stripe_customer_id is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="no_billing_account")
    return RedirectUrl(url=stripe_gateway.create_portal_session(current_user.stripe_customer_id))


@router.post("/webhook")
async def webhook(request: Request, db: DbSession, stripe_signature: str = Header(default="")) -> dict:
    """Stripe calls this when a subscription changes. Authenticated by its signature, not a token."""
    payload = await request.body()
    try:
        event = stripe_gateway.construct_event(payload, stripe_signature)
    except (ValueError, stripe.SignatureVerificationError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="invalid_signature") from exc
    # Blocking DB and Stripe calls: keep them off the event loop (one uvicorn worker).
    await run_in_threadpool(billing.handle_event, db, event)
    return {}
