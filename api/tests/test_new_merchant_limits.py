"""Limits for merchants without a confirmed payment, against a real PostgreSQL schema."""
import os
from concurrent.futures import ThreadPoolExecutor
from fastapi import Request
from app import config, registration
from app.models import RegistrationEvent, RegistrationSource, SourceException
import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from fastapi import HTTPException
from monero.seed import Seed
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app import invoice_limits
from app.config import DATABASE_URL, LATE_PAYMENT_LOOKBACK_HOURS
from app.db import Base
from app.invoice_limits import NEW_MERCHANT_LOCK_KEY, reserve_invoice_creation
from app.models import Invoice, User


def visitor(ip="192.0.2.1", peer="127.0.0.1"):
    return Request({"type": "http", "client": (peer, 8000),
                    "headers": [(b"x-real-ip", ip.encode()), (b"x-forwarded-for", b"spoofed")]})


@patch.multiple(config, REGISTRATION_PROXIES="127.0.0.1,127.0.0.2", REGISTRATION_SOURCE_KEY="x"*32)
class SourceTests(unittest.TestCase):
    def test_ui_and_nginx_use_same_source(self):
        tag = registration.source_tag
        self.assertEqual(tag(visitor()), tag(visitor("::ffff:192.0.2.1", "127.0.0.2")))
        self.assertNotEqual(tag(visitor()), tag(visitor("192.0.2.2")))
        self.assertEqual(tag(visitor("2001:db8::1")), tag(visitor("2001:db8::2")))
        self.assertNotEqual(tag(visitor("2001:db8::1")), tag(visitor("2001:db8:0:1::1")))

    def test_untrusted_or_invalid_source(self):
        for req in (visitor(peer="127.0.0.3"), visitor(""), visitor("1.2.3.4,1.1.1.1")):
            with self.assertRaises(HTTPException) as error:
                registration.source_tag(req)
            self.assertEqual(error.exception.status_code, 503)


@unittest.skipUnless(os.getenv("SUBADDRESS_DATABASE_TESTS") == "1", "requires isolated PostgreSQL schema")
class NewMerchantLimitTests(unittest.TestCase):
    def setUp(self):
        self.schema = "test_new_merchant_" + uuid4().hex
        self.admin = create_engine(DATABASE_URL)
        with self.admin.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA "{self.schema}"'))
        self.engine = create_engine(DATABASE_URL, connect_args={"options": f"-csearch_path={self.schema}"})
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine, expire_on_commit=False)
        limit = patch.object(invoice_limits, "NEW_MERCHANT_WATCH_LIMIT", 2)
        limit.start()
        self.addCleanup(limit.stop)
        self.addCleanup(self.clean)

    def clean(self):
        self.engine.dispose()
        with self.admin.begin() as conn:
            conn.execute(text(f'DROP SCHEMA "{self.schema}" CASCADE'))
        self.admin.dispose()

    def merchant(self, *invoices):
        """A merchant with invoices given as (status, expires in, last checked at) tuples."""
        user_id = uuid4()
        now = datetime.now(timezone.utc)
        with self.Session.begin() as db:
            db.add(User(id=user_id, payment_address=str(Seed().public_address()), view_key_encrypted="view",
                        api_key_hash=f"hash-{user_id}", api_key_encrypted="key"))
            db.flush()
            for index, (status, expires_in, last_checked) in enumerate(invoices, start=1):
                db.add(self.invoice(user_id, index, status, now + expires_in, last_checked))
        return user_id

    @staticmethod
    def invoice(user_id, index, status, expires_at, last_checked_at=None):
        return Invoice(id=uuid4(), user_id=user_id, address=f"address-{user_id}-{index}", subaddress_index=index,
                       amount_xmr=Decimal("0.01"), status=status, confirmation_target=1, expires_at=expires_at,
                       confirmed_at=expires_at if status == "confirmed" else None, last_checked_at=last_checked_at)

    def create(self, user_id, requested_expiry=None):
        """Reserve and store a pending invoice in one transaction, as the routes do."""
        with self.Session.begin() as db:
            user = reserve_invoice_creation(db, user=db.get(User, user_id), requested_expiry=requested_expiry)
            db.add(self.invoice(user.id, 100 + (user.invoice_creation_count or 0), "pending",
                                datetime.now(timezone.utc) + timedelta(hours=1)))

    def assertLimited(self, user_id, status_code, code, **kwargs):
        with self.assertRaises(HTTPException) as raised:
            self.create(user_id, **kwargs)
        self.assertEqual(raised.exception.status_code, status_code)
        self.assertEqual(raised.exception.headers["X-Checkout-Error"], code)
        return raised.exception

    @patch.multiple(config, REGISTRATION_LIMIT_ENABLED=True, REGISTRATION_HOURLY_LIMIT=3,
                    REGISTRATION_DAILY_LIMIT=5, REGISTRATION_PROXIES="127.0.0.1", REGISTRATION_SOURCE_KEY="x"*32)
    def test_rolling_signup_windows(self):
        def attempt(_):
            try:
                with self.Session.begin() as db:
                    registration.reserve_signup(db, visitor())
                return 201
            except HTTPException as error:
                return error.status_code

        with self.assertRaises(RuntimeError), self.Session.begin() as db:
            registration.reserve_signup(db, visitor())
            raise RuntimeError("signup failed")
        with ThreadPoolExecutor(max_workers=10) as pool:
            results = list(pool.map(attempt, range(50)))
        self.assertEqual(results.count(201), 3)
        self.assertEqual(results.count(429), 47)
        with self.Session.begin() as db:
            db.query(RegistrationEvent).update({"created_at": datetime.now(timezone.utc)-timedelta(hours=2)})
        self.assertEqual([attempt(i) for i in range(3)], [201, 201, 429])
        with self.Session.begin() as db:
            registration.reserve_signup(db, visitor("192.0.2.2"))
            db.query(RegistrationEvent).update({"created_at": datetime.now(timezone.utc)-timedelta(days=2)})
        with self.Session() as db:
            registration.prune_events(db)
            self.assertEqual(db.query(RegistrationEvent).count(), 0)
        self.assertEqual(attempt(0), 201)

    @patch.multiple(config, SOURCE_WATCH_LIMIT_ENABLED=True, SOURCE_WATCH_LIMIT=2)
    @patch.object(invoice_limits, "NEW_MERCHANT_WATCH_LIMIT", 4)
    def test_source_cap_and_review(self):
        first, second, third, fourth, other = (self.merchant() for _ in range(5))
        with self.Session.begin() as db:
            for uid in (first, second, third, fourth, other):
                db.add(RegistrationSource(user_id=uid, source="other" if uid==other else "shared"))
        self.create(first)
        self.create(second)
        self.create(second)
        self.assertLimited(third, 429, "new_merchant_source")
        self.create(other)
        now = datetime.now(timezone.utc)
        with self.Session.begin() as db:
            for uid, expired, revoked in ((third, True, False), (third, False, True)):
                db.add(SourceException(user_id=uid, created_at=now-timedelta(days=2), reason="fixture",
                                       revoked_at=now if revoked else None,
                                       expires_at=now+timedelta(hours=-1 if expired else 1)))
        self.assertLimited(third, 429, "new_merchant_source")
        with self.Session.begin() as db:
            for uid in (third, fourth):
                db.add(SourceException(user_id=uid, created_at=now, reason="fixture", expires_at=now+timedelta(hours=1)))
        self.create(third)
        self.assertLimited(fourth, 429, "new_merchant_capacity")
        with self.Session.begin() as db:
            db.query(Invoice).filter(Invoice.user_id == first).update({"status": "confirmed"})
        self.create(fourth)
        self.create(first)

    def test_new_merchants_beyond_the_limit_wait_and_watched_ones_continue(self):
        first, second, third = self.merchant(), self.merchant(), self.merchant()
        self.create(first)
        self.create(second)
        error = self.assertLimited(third, 429, "new_merchant_capacity")
        self.assertEqual(error.headers["Retry-After"], "3600")
        # Merchants already watched add no wallet switch, so they are not limited.
        self.create(first)
        self.create(second)
        with self.Session() as db:
            self.assertEqual(db.query(Invoice).filter(Invoice.user_id == third).count(), 0)

    def test_merchants_with_a_confirmed_payment_are_never_limited(self):
        self.merchant(("pending", timedelta(hours=1), None))
        self.merchant(("pending", timedelta(hours=1), None))
        proven = self.merchant(("confirmed", -timedelta(days=30), None))
        self.create(proven, requested_expiry=datetime.now(timezone.utc) + timedelta(days=7))
        self.create(proven)

    def test_a_place_is_held_through_the_late_payment_window_only(self):
        window = timedelta(hours=LATE_PAYMENT_LOOKBACK_HOURS)
        after_check = datetime.now(timezone.utc)
        self.merchant(("expired", -window + timedelta(hours=1), after_check))
        self.merchant(("expired", -window - timedelta(hours=1), after_check))
        self.merchant(("invalid", timedelta(hours=1), None))
        # One place is held (inside the window); the other two hold none.
        self.create(self.merchant())
        self.assertLimited(self.merchant(), 429, "new_merchant_capacity")

    def test_new_merchants_can_set_expiry_at_most_24_hours_ahead(self):
        user_id = self.merchant()
        now = datetime.now(timezone.utc)
        self.assertLimited(user_id, 422, "new_merchant_expiry", requested_expiry=now + timedelta(hours=24, minutes=1))
        self.assertLimited(user_id, 422, "new_merchant_expiry", requested_expiry=(now + timedelta(days=3)).replace(tzinfo=None))
        self.create(user_id, requested_expiry=now + timedelta(hours=23, minutes=59))
        self.create(user_id)

    def test_count_and_insert_are_serialized_across_new_merchants(self):
        with patch.object(invoice_limits, "NEW_MERCHANT_WATCH_LIMIT", 1):
            first, second = self.merchant(), self.merchant()
            with self.Session.begin() as held:
                user = reserve_invoice_creation(held, user=held.get(User, first))
                # While the first creation is uncommitted, another new merchant fails fast.
                error = self.assertLimited(second, 503, "new_merchant_capacity")
                self.assertEqual(error.headers["Retry-After"], "5")
                held.add(self.invoice(user.id, 1, "pending", datetime.now(timezone.utc) + timedelta(hours=1)))
            # After it commits, the place is taken.
            self.assertLimited(second, 429, "new_merchant_capacity")

    def test_lock_is_released_when_creation_fails(self):
        with patch.object(invoice_limits, "NEW_MERCHANT_WATCH_LIMIT", 1):
            first, second = self.merchant(), self.merchant()
            with self.assertRaises(RuntimeError):
                with self.Session.begin() as db:
                    reserve_invoice_creation(db, user=db.get(User, first))
                    raise RuntimeError("address allocation failed")
            self.create(second)
            with self.engine.connect() as conn:
                self.assertTrue(conn.execute(text("SELECT pg_try_advisory_lock(:key)"),
                                             {"key": NEW_MERCHANT_LOCK_KEY}).scalar())
                conn.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": NEW_MERCHANT_LOCK_KEY})


if __name__ == "__main__":
    unittest.main()
