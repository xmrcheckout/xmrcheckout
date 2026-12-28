"""Admission controls for new merchants. No buyer or wallet details are needed."""
import hmac
import ipaddress
import socket
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, Request
from sqlalchemy import func, text
from sqlalchemy.orm import Session

from . import config
from .models import AdmissionRejection, RegistrationEvent, RegistrationSource, SourceException


def source_tag(request: Request) -> str:
    # The TCP peer must be a configured reverse proxy. Gunicorn's forwarded
    # address rewriting is disabled, and nginx replaces X-Real-IP at ingress.
    peer = request.client.host if request and request.client else None
    for name in config.REGISTRATION_PROXIES.split(","):
        if not name.strip():
            continue
        try:
            peers = socket.getaddrinfo(name.strip(), None, type=socket.SOCK_STREAM)
        except socket.gaierror:
            continue
        if any(addr[4][0] == peer for addr in peers):
            break
    else:
        raise HTTPException(503, "Registration is temporarily unavailable")
    try:
        raw = request.headers.getlist("x-real-ip")
        if len(raw) != 1 or "%" in raw[0]:
            raise ValueError
        address = ipaddress.ip_address(raw[0])
    except ValueError:
        raise HTTPException(503, "Registration is temporarily unavailable") from None
    if isinstance(address, ipaddress.IPv6Address):
        address = address.ipv4_mapped or ipaddress.ip_network((address, 64), strict=False).network_address
    return hmac.digest(config.REGISTRATION_SOURCE_KEY.encode(), address.packed, "sha256").hex()


def reserve_signup(db: Session, request: Request) -> str | None:
    if not config.REGISTRATION_SOURCE_KEY:
        return None
    tag = source_tag(request)
    # Serialize only signups for this network. Count after acquiring the lock,
    # and keep the lock through account creation and commit.
    db.execute(text("SELECT pg_advisory_xact_lock(:key)"),
               {"key": int.from_bytes(bytes.fromhex(tag[:16]), "big", signed=True)})
    now = datetime.now(timezone.utc)
    if config.REGISTRATION_LIMIT_ENABLED:
        events = db.query(RegistrationEvent).filter(RegistrationEvent.source == tag)
        for hours, limit in ((24, config.REGISTRATION_DAILY_LIMIT), (1, config.REGISTRATION_HOURLY_LIMIT)):
            cutoff = now - timedelta(hours=hours)
            if events.filter(RegistrationEvent.created_at > cutoff).count() >= limit:
                db.info["admission_rejection"] = "registration"
                raise HTTPException(429, "Registration is temporarily limited on this network.",
                                    headers={"Retry-After": str(hours * 3600),
                                             "X-Checkout-Error": "registration_limit"})
    db.add(RegistrationEvent(source=tag, created_at=now))
    return tag


def source_is_full(db: Session, user_id, watched, now: datetime) -> bool:
    if not config.SOURCE_WATCH_LIMIT_ENABLED:
        return False
    registration = db.get(RegistrationSource, user_id)
    if registration is None:
        return False
    if db.query(SourceException.id).filter(
        SourceException.user_id == user_id, SourceException.revoked_at.is_(None),
        SourceException.expires_at > now,
    ).first():
        return False
    # 'watched' selects distinct unconfirmed merchant IDs under the global lock.
    ids = watched.subquery()
    count = db.query(func.count()).select_from(ids).join(
        RegistrationSource, RegistrationSource.user_id == ids.c.user_id
    ).filter(RegistrationSource.source == registration.source).scalar()
    return count >= config.SOURCE_WATCH_LIMIT


def prune_events(db: Session) -> None:
    cutoff = datetime.now(timezone.utc) - timedelta(hours=24)
    for model in (RegistrationEvent, AdmissionRejection):
        db.query(model).filter(model.created_at <= cutoff).delete(synchronize_session=False)
    db.commit()
