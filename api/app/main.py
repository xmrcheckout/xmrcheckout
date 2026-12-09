import logging
import os

from fastapi import FastAPI
from fastapi.openapi.utils import get_openapi
from fastapi.responses import JSONResponse
from sqlalchemy import text

from .db import Base, engine
from .btcpay_routes import router as btcpay_router
from .payment_links import router as payment_links_router
from .terminals import router as terminals_router
from .routes import router
from .allocation_diagnostics import AllocationError

app = FastAPI(title="xmrcheckout.com API", version="0.1.0")

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper())


@app.exception_handler(AllocationError)
async def allocation_error_response(request, exc):
    content = {"detail": exc.detail, "code": exc.code, "diagnostic_id": exc.diagnostic_id}
    if exc.retry_after_seconds is not None:
        content["retry_after_seconds"] = exc.retry_after_seconds
    return JSONResponse(content, status_code=exc.status_code,
                        headers={**(exc.headers or {}), "Cache-Control": "no-store"})


def custom_openapi():
    if app.openapi_schema:
        return app.openapi_schema
    openapi_schema = get_openapi(
        title=app.title,
        version=app.version,
        description=app.description,
        routes=app.routes,
    )
    openapi_schema.get("paths", {}).pop("/api/core/auth/validate", None)
    openapi_schema.get("paths", {}).pop("/api/core/profile", None)
    app.openapi_schema = openapi_schema
    return app.openapi_schema


app.openapi = custom_openapi


@app.on_event("startup")
def startup():
    lock_acquired = False
    lock_id = 894221741
    with engine.begin() as connection:
        try:
            connection.execute(text("SELECT pg_advisory_lock(:lock_id)"), {"lock_id": lock_id})
            lock_acquired = True
        except Exception:
            lock_acquired = False
        try:
            Base.metadata.create_all(bind=connection)
            # ALTER TABLE and CREATE INDEX lock their table even when there is
            # nothing to change, and a restart that does so while the
            # reconciler reads those tables can deadlock with it. So each
            # change below runs only if the database does not have it yet.
            columns = {
                (row.table_name, row.column_name): row
                for row in connection.execute(
                    text(
                        "SELECT table_name, column_name, column_default, is_nullable "
                        "FROM information_schema.columns WHERE table_schema = current_schema()"
                    )
                )
            }
            indexes = set(
                connection.execute(
                    text("SELECT indexname FROM pg_indexes WHERE schemaname = current_schema()")
                ).scalars()
            )

            def add_column(table, column, definition):
                if (table, column) not in columns:
                    connection.execute(
                        text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {column} {definition}")
                    )

            def column_is(table, column, **expected):
                current = columns.get((table, column))
                return current is not None and all(
                    getattr(current, key) == value for key, value in expected.items()
                )

            def create_index(name, statement):
                if name not in indexes:
                    connection.execute(text(statement))

            add_column("payment_links", "button_text", "VARCHAR(32) NOT NULL DEFAULT 'Buy with Monero'")
            add_column("payment_links", "auto_create_invoice", "BOOLEAN NOT NULL DEFAULT false")
            add_column("payment_links", "confirmation_message", "VARCHAR(2000)")
            add_column("payment_links", "customer_amount", "BOOLEAN NOT NULL DEFAULT false")
            add_column("payment_links", "minimum_amount_xmr", "NUMERIC(18, 12)")
            add_column("invoices", "payment_link_id", "UUID")
            add_column("invoices", "payment_link_attempt_id", "UUID")
            create_index(
                "invoice_payment_link_attempt",
                "CREATE UNIQUE INDEX IF NOT EXISTS invoice_payment_link_attempt ON invoices (payment_link_id, payment_link_attempt_id)",
            )
            add_column("invoices", "terminal_id", "UUID")
            add_column("invoices", "terminal_attempt_id", "UUID")
            create_index(
                "invoice_terminal_attempt",
                "CREATE UNIQUE INDEX IF NOT EXISTS invoice_terminal_attempt ON invoices (terminal_id, terminal_attempt_id)",
            )
            create_index(
                "invoice_terminal_id",
                "CREATE INDEX IF NOT EXISTS invoice_terminal_id ON invoices (terminal_id) WHERE terminal_id IS NOT NULL",
            )
            add_column("terminals", "token_encrypted", "VARCHAR(512)")
            add_column("terminals", "large_sale_amount", "NUMERIC(18, 12)")
            add_column("terminals", "large_sale_confirmation_target", "INTEGER NOT NULL DEFAULT 10")
            add_column("invoices", "user_id", "UUID")
            add_column("invoices", "wallet_address", "VARCHAR")
            add_column("invoices", "subaddress_index", "INTEGER")
            add_column("invoices", "confirmations", "INTEGER DEFAULT 0")
            add_column("invoices", "total_paid_atomic", "BIGINT")
            add_column("invoices", "paid_after_expiry", "BOOLEAN DEFAULT false")
            add_column("invoices", "paid_after_expiry_at", "TIMESTAMP WITH TIME ZONE")
            add_column("invoices", "archived_at", "TIMESTAMP WITH TIME ZONE")
            connection.execute(
                text("UPDATE invoices SET confirmations = 0 WHERE confirmations IS NULL")
            )
            # Existing invoices start as checked now, so already-expired ones
            # are not all re-checked at once; the default is dropped afterwards.
            add_column("invoices", "last_checked_at", "TIMESTAMP WITH TIME ZONE DEFAULT now()")
            if not column_is("invoices", "last_checked_at", column_default=None):
                connection.execute(
                    text("ALTER TABLE invoices ALTER COLUMN last_checked_at DROP DEFAULT")
                )
            create_index(
                "ix_invoices_user_id",
                "CREATE INDEX IF NOT EXISTS ix_invoices_user_id ON invoices (user_id)",
            )
            create_index(
                "ix_invoices_wallet_address",
                "CREATE INDEX IF NOT EXISTS ix_invoices_wallet_address ON invoices (wallet_address)",
            )
            add_column("webhooks", "user_id", "UUID")
            add_column("webhooks", "event_urls", "JSON")
            if not column_is("webhooks", "url", is_nullable="YES"):
                connection.execute(
                    text("ALTER TABLE webhooks ALTER COLUMN url DROP NOT NULL")
                )
            create_index(
                "ix_webhooks_user_id",
                "CREATE INDEX IF NOT EXISTS ix_webhooks_user_id ON webhooks (user_id)",
            )
            create_index(
                "ix_webhook_deliveries_user_id",
                "CREATE INDEX IF NOT EXISTS ix_webhook_deliveries_user_id ON webhook_deliveries (user_id)",
            )
            create_index(
                "ix_webhook_deliveries_webhook_id",
                "CREATE INDEX IF NOT EXISTS ix_webhook_deliveries_webhook_id ON webhook_deliveries (webhook_id)",
            )
            add_column("webhook_deliveries", "invoice_id", "UUID")
            add_column("webhook_deliveries", "invoice_address", "VARCHAR")
            add_column("webhook_deliveries", "invoice_subaddress_index", "INTEGER")
            add_column("webhook_deliveries", "invoice_amount_xmr", "NUMERIC(18, 12)")
            add_column("webhook_deliveries", "invoice_status", "VARCHAR")
            add_column("webhook_deliveries", "payload", "JSON")
            add_column("webhook_deliveries", "kind", "VARCHAR NOT NULL DEFAULT 'native'")
            add_column("webhook_deliveries", "attempt", "INTEGER NOT NULL DEFAULT 1")
            add_column("webhook_deliveries", "next_attempt_at", "TIMESTAMP WITH TIME ZONE")
            create_index(
                "ix_webhook_deliveries_next_attempt_at",
                "CREATE INDEX IF NOT EXISTS ix_webhook_deliveries_next_attempt_at ON webhook_deliveries (next_attempt_at) WHERE next_attempt_at IS NOT NULL",
            )
            add_column("users", "payment_address", "VARCHAR")
            add_column("users", "view_key_encrypted", "VARCHAR")
            add_column("users", "webhook_secret_encrypted", "VARCHAR")
            add_column("users", "next_subaddress_index", "INTEGER DEFAULT 1")
            add_column("users", "subaddress_start_index", "INTEGER DEFAULT 0")
            add_column("users", "default_confirmation_target", "INTEGER DEFAULT 1")
            if not column_is("users", "default_confirmation_target", column_default="1"):
                connection.execute(
                    text(
                        "ALTER TABLE users "
                        "ALTER COLUMN default_confirmation_target SET DEFAULT 1"
                    )
                )
            add_column("users", "default_qr_logo", "VARCHAR DEFAULT 'monero'")
            add_column("users", "default_qr_logo_data_url", "VARCHAR")
            add_column("users", "btcpay_checkout_style", "VARCHAR DEFAULT 'btcpay_classic'")
            if not column_is(
                "users",
                "btcpay_checkout_style",
                column_default="'btcpay_classic'::character varying",
            ):
                connection.execute(
                    text(
                        "ALTER TABLE users "
                        "ALTER COLUMN btcpay_checkout_style SET DEFAULT 'btcpay_classic'"
                    )
                )
            add_column("users", "invoice_creation_window_started_at", "TIMESTAMP WITH TIME ZONE")
            add_column("users", "invoice_creation_count", "INTEGER NOT NULL DEFAULT 0")
            connection.execute(
                text(
                    "UPDATE users SET invoice_creation_count = 0 "
                    "WHERE invoice_creation_count IS NULL"
                )
            )
            add_column("users", "updated_at", "TIMESTAMP WITH TIME ZONE DEFAULT now()")
            connection.execute(
                text(
                    "UPDATE users SET btcpay_checkout_style = 'btcpay_classic' "
                    "WHERE btcpay_checkout_style IS NULL"
                )
            )
            connection.execute(
                text(
                    "UPDATE users "
                    "SET btcpay_checkout_style = 'btcpay_classic' "
                    "WHERE btcpay_checkout_style = 'standard' "
                    "AND NOT EXISTS ("
                    "  SELECT 1 FROM profile_history ph "
                    "  WHERE ph.user_id = users.id AND ph.field_name = 'btcpay_checkout_style'"
                    ")"
                )
            )
            connection.execute(
                text(
                    "UPDATE users SET default_confirmation_target = 1 "
                    "WHERE default_confirmation_target IS NULL"
                )
            )
            connection.execute(
                text(
                    "UPDATE users SET default_qr_logo = 'monero' "
                    "WHERE default_qr_logo IS NULL"
                )
            )
            create_index(
                "ix_users_payment_address",
                "CREATE INDEX IF NOT EXISTS ix_users_payment_address ON users (payment_address)",
            )
            connection.execute(
                text(
                    "CREATE TABLE IF NOT EXISTS system_status ("
                    "name VARCHAR PRIMARY KEY, "
                    "last_reconcile_started_at TIMESTAMP WITH TIME ZONE, "
                    "last_reconcile_completed_at TIMESTAMP WITH TIME ZONE, "
                    "last_reconcile_error VARCHAR, "
                    "wallet_rpc VARCHAR, "
                    "daemon VARCHAR, "
                    "daemon_height INTEGER, "
                    "checked_at TIMESTAMP WITH TIME ZONE, "
                    "updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()"
                    ")"
                )
            )
            add_column("system_status", "last_reconcile_started_at", "TIMESTAMP WITH TIME ZONE")
            add_column("system_status", "last_reconcile_completed_at", "TIMESTAMP WITH TIME ZONE")
            add_column("system_status", "last_reconcile_error", "VARCHAR")
            add_column("system_status", "last_reconcile_attempted_invoices", "INTEGER NOT NULL DEFAULT 0")
            add_column("system_status", "last_reconcile_succeeded_invoices", "INTEGER NOT NULL DEFAULT 0")
            add_column("system_status", "last_reconcile_failed_invoices", "INTEGER NOT NULL DEFAULT 0")
            add_column("system_status", "wallet_rpc", "VARCHAR")
            add_column("system_status", "daemon", "VARCHAR")
            add_column("system_status", "daemon_height", "INTEGER")
            add_column("system_status", "checked_at", "TIMESTAMP WITH TIME ZONE")
            add_column("system_status", "updated_at", "TIMESTAMP WITH TIME ZONE DEFAULT now()")
            connection.execute(
                text(
                    "INSERT INTO system_status (name) VALUES ('reconciler') "
                    "ON CONFLICT (name) DO NOTHING"
                )
            )
            connection.execute(
                text(
                    "INSERT INTO system_status (name) VALUES ('monero_connectivity') "
                    "ON CONFLICT (name) DO NOTHING"
                )
            )
        finally:
            if lock_acquired:
                connection.execute(
                    text("SELECT pg_advisory_unlock(:lock_id)"), {"lock_id": lock_id}
                )


app.include_router(router)
app.include_router(btcpay_router)

app.include_router(payment_links_router)
app.include_router(terminals_router)
