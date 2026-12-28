"""Operator-only CLI. Exceptions bypass only the source watch limit."""
import argparse
from datetime import datetime, timedelta, timezone
from uuid import UUID

from .config import SOURCE_EXCEPTION_HOURS
from .db import SessionLocal
from .models import RegistrationSource, SourceException, User


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("grant", "revoke"))
    parser.add_argument("merchant", type=UUID)
    parser.add_argument("--reason")
    args = parser.parse_args()
    reason = (args.reason or "").strip()
    if args.action == "grant" and not 1 <= len(reason) <= 240:
        parser.error("Provide --reason (1 to 240 characters). Do not include private data.")
    with SessionLocal.begin() as db:
        if not db.get(User, args.merchant, with_for_update=True):
            parser.error("Unknown merchant")
        now = datetime.now(timezone.utc)
        active = db.query(SourceException).filter(
            SourceException.user_id == args.merchant, SourceException.revoked_at.is_(None),
            SourceException.expires_at > now,
        )
        if args.action == "grant":
            if not db.get(RegistrationSource, args.merchant) or active.first():
                parser.error("No registration source or an exception is already active")
            expires = now + timedelta(hours=SOURCE_EXCEPTION_HOURS)
            db.add(SourceException(user_id=args.merchant, reason=reason, created_at=now, expires_at=expires))
            result = f"Exception expires at {expires.isoformat()}"
        else:
            result = f"Exceptions revoked: {active.update({'revoked_at': now})}"
    print(result)


if __name__ == "__main__":
    main()
