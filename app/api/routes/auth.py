from datetime import UTC, datetime

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.exc import IntegrityError

from app import analytics
from app.api.deps import CurrentUser, DbSession, get_current_user, security
from app.api.rate_limit import (
    limit_change_password,
    limit_forgot_password,
    limit_google,
    limit_login,
    limit_register,
)
from app.auth.cookie import clear_session_cookie, set_session_cookie
from app.auth.google import verify_google_id_token
from app.auth.jwt import create_access_token
from app.config import settings
from app.schemas.auth import (
    AuthConfig,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    GoogleLogin,
    GoogleTokenResponse,
    MessageResponse,
    OnboardingUpdate,
    ResetPasswordRequest,
    TokenResponse,
    UserLogin,
    UserRegister,
    UserResponse,
)
from app.services import password as password_service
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
def login(payload: UserLogin, db: DbSession, response: Response) -> TokenResponse:
    user = user_service.authenticate_user(db, payload.email, payload.password)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
        )
    token = create_access_token(user.id, user.token_version)
    set_session_cookie(response, token)
    analytics.emit("user_logged_in", user_id=user.id)
    return TokenResponse(access_token=token)


@router.get("/config", response_model=AuthConfig)
def auth_config() -> AuthConfig:
    """What the sign-in pages need to know, so one frontend build works in every environment."""
    return AuthConfig(google_client_id=settings.google_client_id)


@router.post("/google", response_model=GoogleTokenResponse, dependencies=[Depends(limit_google)])
def google_login(payload: GoogleLogin, db: DbSession, response: Response) -> GoogleTokenResponse:
    """Sign in (or sign up) with the ID token from Google's sign-in button."""
    if not settings.google_client_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Google sign-in is not enabled")
    identity = verify_google_id_token(payload.credential)
    if identity is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Google sign-in failed")
    try:
        user, created = user_service.get_or_create_google_user(db, identity)
    except user_service.GoogleAccountConflict as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email is linked to a different Google account",
        ) from exc
    except IntegrityError as exc:
        # Two first sign-ins racing; the other one made the account.
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Please try again") from exc
    analytics.emit("user_signed_up" if created else "user_logged_in", user_id=user.id, method="google")
    token = create_access_token(user.id, user.token_version)
    set_session_cookie(response, token)
    return GoogleTokenResponse(access_token=token, created=created)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    request: Request,
    response: Response,
    db: DbSession,
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
) -> None:
    """End every session of this user: tokens issued before now stop working.

    The cookie is cleared even when the session is already invalid, so a
    browser can always sign out.
    """
    clear_session_cookie(response)
    try:
        current_user = get_current_user(request, db, credentials)
    except HTTPException:
        return
    current_user.token_version += 1
    db.commit()


FORGOT_PASSWORD_REPLY = "If an account exists for that email, we've sent a link to reset the password."


@router.post(
    "/forgot-password",
    response_model=MessageResponse,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(limit_forgot_password)],
)
def forgot_password(payload: ForgotPasswordRequest, db: DbSession, background: BackgroundTasks) -> MessageResponse:
    """Email a reset link. The reply is the same whether or not the account exists."""
    email = password_service.forgot_password_email(db, payload.email)
    if email is not None:
        # Sent after the response, so its latency can't reveal which emails have accounts.
        background.add_task(password_service.deliver, *email)
        analytics.emit("password_reset_requested")
    return MessageResponse(detail=FORGOT_PASSWORD_REPLY)


@router.post("/reset-password", status_code=status.HTTP_204_NO_CONTENT)
def reset_password(
    payload: ResetPasswordRequest, db: DbSession, background: BackgroundTasks, response: Response
) -> None:
    """Set a new password from an emailed link, then sign out every session."""
    user = password_service.user_for_reset_token(db, payload.token)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This reset link is invalid or has expired. Request a new one.",
        )
    password_service.set_password(db, user, payload.new_password)
    # Every session was revoked; drop this browser's dead cookie too.
    clear_session_cookie(response)
    background.add_task(password_service.deliver, *password_service.changed_email(user))
    analytics.emit("password_reset_completed", user_id=user.id)


@router.post("/change-password", response_model=TokenResponse, dependencies=[Depends(limit_change_password)])
def change_password(
    payload: ChangePasswordRequest,
    current_user: CurrentUser,
    db: DbSession,
    background: BackgroundTasks,
    response: Response,
) -> TokenResponse:
    """Change the password, sign out other sessions, and return a new token for this one."""
    if current_user.password_hash is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You sign in with Google, so there's no password to change.",
        )
    if not password_service.check_current_password(current_user, payload.current_password):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect")
    password_service.set_password(db, current_user, payload.new_password)
    background.add_task(password_service.deliver, *password_service.changed_email(current_user))
    analytics.emit("password_changed", user_id=current_user.id)
    token = create_access_token(current_user.id, current_user.token_version)
    set_session_cookie(response, token)
    return TokenResponse(access_token=token)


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
