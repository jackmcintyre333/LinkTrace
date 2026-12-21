from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError

from app import analytics
from app.api.deps import CurrentUser, DbSession
from app.api.rate_limit import limit_login, limit_register
from app.auth.jwt import create_access_token
from app.schemas.auth import OnboardingUpdate, TokenResponse, UserLogin, UserRegister, UserResponse
from app.services import user as user_service

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(limit_register)],
)
def register(payload: UserRegister, db: DbSession) -> UserResponse:
    if user_service.get_user_by_email(db, payload.email.lower()):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered")
    try:
        user = user_service.create_user(db, payload)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered") from exc
    analytics.emit("user_signed_up", user_id=user.id)
    return UserResponse.model_validate(user)


@router.post("/login", response_model=TokenResponse, dependencies=[Depends(limit_login)])
def login(payload: UserLogin, db: DbSession) -> TokenResponse:
    user = user_service.authenticate_user(db, payload.email, payload.password)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
        )
    token = create_access_token(user.id, user.token_version)
    analytics.emit("user_logged_in", user_id=user.id)
    return TokenResponse(access_token=token)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(current_user: CurrentUser, db: DbSession) -> None:
    """End every session of this user: tokens issued before now stop working."""
    current_user.token_version += 1
    db.commit()


@router.get("/me", response_model=UserResponse)
def me(current_user: CurrentUser) -> UserResponse:
    return UserResponse.model_validate(current_user)


@router.post("/me/onboarding", response_model=UserResponse)
def complete_onboarding(payload: OnboardingUpdate, current_user: CurrentUser, db: DbSession) -> UserResponse:
    """Record that the first-run tour was finished or skipped. Keeps the first timestamp on replays."""
    replay = current_user.onboarding_completed_at is not None
    if not replay:
        current_user.onboarding_completed_at = datetime.now(UTC)
        db.commit()
    analytics.emit(
        f"onboarding_{payload.outcome}",
        user_id=current_user.id,
        step=payload.step,
        replay=replay,
    )
    return UserResponse.model_validate(current_user)
