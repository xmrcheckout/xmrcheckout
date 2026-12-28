from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import math

from fastapi import HTTPException, status
from sqlalchemy import exists, func, or_, text
from sqlalchemy.orm import Session, aliased

from .config import (
    INVOICE_ACTIVE_LIMIT,
    INVOICE_CREATION_RATE_LIMIT,
    INVOICE_CREATION_RATE_WINDOW_SECONDS,
    NEW_MERCHANT_WATCH_LIMIT,
)
from .invoice_checks import watched_invoice_criteria
from .models import Invoice, User
from .registration import source_is_full
from .wallet_network import require_mainnet_wallet

# Until a merchant receives a confirmed payment, an invoice may expire at most
# this far ahead, so a new account cannot hold a watched place for long.
# Payment-link (at most 1440 minutes) and terminal invoices always fit.
NEW_MERCHANT_MAX_EXPIRY_HOURS = 24
NEW_MERCHANT_LOCK_KEY = int.from_bytes(
    hashlib.sha256(b"xmrcheckout:new-merchant-watch-limit").digest()[:8], "big", signed=True
)


class NewMerchantLimit(HTTPException):
    """A limit for merchants without a confirmed payment; the header lets the UI translate it."""

    def __init__(self, status_code: int, detail: str, code: str, retry_after: int | None = None):
        headers = {"X-Checkout-Error": code}
        if retry_after is not None:
            headers["Retry-After"] = str(retry_after)
        super().__init__(status_code=status_code, detail=detail, headers=headers)


def _check_new_merchant_limits(
    db: Session, user: User, *, requested_expiry: datetime | None, now: datetime
) -> None:
    """Limits for merchants that have never received a confirmed payment.

    The reconciler switches to each watched merchant's wallet on every pass, so
    free accounts could otherwise slow payment detection for every merchant.
    Merchants without a confirmed payment share NEW_MERCHANT_WATCH_LIMIT places
    among the watched merchants, and cannot hold one with a far-off expiry.
    """
    if db.query(Invoice.id).filter(
        Invoice.user_id == user.id, Invoice.status == "confirmed"
    ).first() is not None:
        return
    if requested_expiry is not None:
        if requested_expiry.tzinfo is None:
            requested_expiry = requested_expiry.replace(tzinfo=timezone.utc)
        if requested_expiry - now > timedelta(hours=NEW_MERCHANT_MAX_EXPIRY_HOURS):
            raise NewMerchantLimit(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "Until this account receives its first confirmed payment, invoices must "
                f"expire within {NEW_MERCHANT_MAX_EXPIRY_HOURS} hours.",
                "new_merchant_expiry",
            )
    if db.query(Invoice.id).filter(
        Invoice.user_id == user.id, watched_invoice_criteria(now=now)
    ).first() is not None:
        # Already watched: another invoice adds no wallet switch.
        return
    # Held until the caller commits, so the count and the new invoice cannot
    # interleave with another new merchant's. It fails fast rather than queue,
    # so a burst of requests cannot tie up database connections.
    if not db.execute(
        text("SELECT pg_try_advisory_xact_lock(:key)"), {"key": NEW_MERCHANT_LOCK_KEY}
    ).scalar():
        db.info["admission_rejection"] = "contention"
        raise NewMerchantLimit(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Invoice creation for new accounts is busy. Try again shortly.",
            "new_merchant_capacity",
            retry_after=5,
        )
    confirmed = aliased(Invoice)
    watched_new_merchants = (
        db.query(Invoice.user_id).distinct()
        .filter(Invoice.user_id.is_not(None))
        .filter(
            watched_invoice_criteria(now=now),
            ~exists().where(confirmed.user_id == Invoice.user_id, confirmed.status == "confirmed"),
        )
    )
    if source_is_full(db, user.id, watched_new_merchants, now):
        db.info["admission_rejection"] = "source"
        raise NewMerchantLimit(
            429, "This network has reached its temporary new account limit.",
            "new_merchant_source", retry_after=3600,
        )
    if watched_new_merchants.count() >= NEW_MERCHANT_WATCH_LIMIT:
        db.info["admission_rejection"] = "global"
        raise NewMerchantLimit(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many new accounts are waiting for their first payment. Try again later. "
            "This limit stops applying once the account receives a confirmed payment.",
            "new_merchant_capacity",
            retry_after=3600,
        )


def reserve_invoice_creation(
    db: Session,
    *,
    user: User,
    active_limit: int | None = None,
    requested_expiry: datetime | None = None,
) -> User:
    """Atomically reserve one invoice creation for a user.

    The user row lock serializes quota checks across API workers and all
    invoice creation routes. The reservation is part of the caller's
    transaction and is rolled back if invoice creation fails.
    requested_expiry is the expiry the request chose, or None for the default.
    """
    locked = (
        db.query(User)
        .filter(User.id == user.id)
        .with_for_update()
        .first()
    )
    if locked is None:
        raise ValueError("User not found")
    require_mainnet_wallet(locked.payment_address, status_code=status.HTTP_409_CONFLICT)

    now = datetime.now(timezone.utc)
    _check_new_merchant_limits(db, locked, requested_expiry=requested_expiry, now=now)
    configured_active_limit = (
        INVOICE_ACTIVE_LIMIT if active_limit is None else active_limit
    )
    active_limit_value = max(1, configured_active_limit)
    active_count = (
        db.query(func.count(Invoice.id))
        .filter(
            Invoice.user_id == locked.id,
            Invoice.status.in_(["pending", "partially_paid", "payment_detected"]),
            or_(Invoice.expires_at.is_(None), Invoice.expires_at > now),
        )
        .scalar()
        or 0
    )
    if active_count >= active_limit_value:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Active invoice limit reached. Wait for an invoice to expire or request a higher limit.",
            headers={"Retry-After": "60"},
        )

    rate_limit = max(1, INVOICE_CREATION_RATE_LIMIT)
    window_seconds = max(1, INVOICE_CREATION_RATE_WINDOW_SECONDS)
    window_started_at = locked.invoice_creation_window_started_at
    if window_started_at is not None and window_started_at.tzinfo is None:
        window_started_at = window_started_at.replace(tzinfo=timezone.utc)
    window_expired = (
        window_started_at is None
        or now - window_started_at >= timedelta(seconds=window_seconds)
    )
    if window_expired:
        locked.invoice_creation_window_started_at = now
        locked.invoice_creation_count = 1
    else:
        count = int(locked.invoice_creation_count or 0)
        if count >= rate_limit:
            retry_after = max(
                1,
                math.ceil(
                    window_seconds - (now - window_started_at).total_seconds()
                ),
            )
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Invoice creation rate limit reached. Try again shortly.",
                headers={"Retry-After": str(retry_after)},
            )
        locked.invoice_creation_count = count + 1

    db.add(locked)
    db.flush()
    return locked
