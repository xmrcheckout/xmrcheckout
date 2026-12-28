import os


def _get_bool_env(name: str, default: bool = False) -> bool:
    value = os.getenv(name)
    if value is None or value == "":
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _get_env(name: str, default: str | None = None) -> str:
    value = os.getenv(name, default)
    if value is None or value == "":
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value


DATABASE_URL = _get_env("DATABASE_URL")

API_KEYS = [
    key.strip()
    for key in os.getenv("API_KEYS", "").split(",")
    if key.strip()
]

API_KEY_ENCRYPTION_KEY = _get_env("API_KEY_ENCRYPTION_KEY")
INVOICE_RECONCILE_INTERVAL_SECONDS = int(os.getenv("INVOICE_RECONCILE_INTERVAL_SECONDS", "30"))
# Quick checks between full cycles: open invoices of merchants with a recent
# terminal sale, and of merchants whose wallet is already open.
TERMINAL_RECONCILE_INTERVAL_SECONDS = max(1, int(os.getenv("TERMINAL_RECONCILE_INTERVAL_SECONDS", "5")))
INVOICE_DEFAULT_EXPIRY_HOURS = int(os.getenv("INVOICE_DEFAULT_EXPIRY_HOURS", "1"))
INVOICE_ACTIVE_LIMIT = int(os.getenv("INVOICE_ACTIVE_LIMIT", "100"))
INVOICE_CREATION_RATE_LIMIT = int(
    os.getenv("INVOICE_CREATION_RATE_LIMIT", "60")
)
INVOICE_CREATION_RATE_WINDOW_SECONDS = int(
    os.getenv("INVOICE_CREATION_RATE_WINDOW_SECONDS", "60")
)
LATE_PAYMENT_LOOKBACK_HOURS = int(os.getenv("LATE_PAYMENT_LOOKBACK_HOURS", "48"))
# How many merchants without a confirmed payment can have watched invoices at
# once. Each watched merchant costs the reconciler a wallet switch on every
# pass, and accounts are free, so this bounds what new accounts can add to
# every merchant's detection time. Merchants with a confirmed payment are never
# limited by it.
NEW_MERCHANT_WATCH_LIMIT = int(os.getenv("NEW_MERCHANT_WATCH_LIMIT", "20"))
if NEW_MERCHANT_WATCH_LIMIT < 1:
    raise RuntimeError("NEW_MERCHANT_WATCH_LIMIT must be at least 1")
MONERO_WALLET_RPC_LOCK_TIMEOUT_SECONDS = float(
    os.getenv("MONERO_WALLET_RPC_LOCK_TIMEOUT_SECONDS", "15")
)
MONERO_WALLET_READY_TIMEOUT_SECONDS = float(
    os.getenv("MONERO_WALLET_READY_TIMEOUT_SECONDS", "60")
)
MONERO_WALLET_READY_POLL_INTERVAL_SECONDS = float(
    os.getenv("MONERO_WALLET_READY_POLL_INTERVAL_SECONDS", "1")
)
COINGECKO_API_KEY = os.getenv("COINGECKO_API_KEY", "")
# When false, only wallets that already have a merchant record can log in.
SIGNUP_ENABLED = _get_bool_env("SIGNUP_ENABLED", True)

MONERO_WALLET_RPC_URLS = [
    url.strip()
    for url in os.getenv("MONERO_WALLET_RPC_URLS", "").split(",")
    if url.strip()
]
MONERO_WALLET_RPC_USER = os.getenv("MONERO_WALLET_RPC_USER", "")
MONERO_WALLET_RPC_PASSWORD = os.getenv("MONERO_WALLET_RPC_PASSWORD", "")
MONERO_WALLET_RPC_WALLET_PASSWORD = os.getenv("MONERO_WALLET_RPC_WALLET_PASSWORD", "")
MONERO_DAEMON_URL = os.getenv("MONERO_DAEMON_URL")
MONERO_WALLET_RPC_WALLET_DIR = os.getenv("MONERO_WALLET_RPC_WALLET_DIR", "")
QR_STORAGE_DIR = os.getenv("QR_STORAGE_DIR", "/qr")

SUBADDRESS_REUSE_COOLDOWN_SECONDS = int(os.getenv("SUBADDRESS_REUSE_COOLDOWN_SECONDS", "259200"))
if SUBADDRESS_REUSE_COOLDOWN_SECONDS <= 0:
    raise RuntimeError("SUBADDRESS_REUSE_COOLDOWN_SECONDS must be positive")
# A reused address must not still be watched for late payments to its old invoice.
if SUBADDRESS_REUSE_COOLDOWN_SECONDS <= LATE_PAYMENT_LOOKBACK_HOURS * 3600:
    raise RuntimeError(
        "SUBADDRESS_REUSE_COOLDOWN_SECONDS must be longer than LATE_PAYMENT_LOOKBACK_HOURS"
    )


def _positive_limit(name: str, default: int) -> int:
    limit = int(os.getenv(name, str(default)))
    if limit < 1:
        raise RuntimeError(f"{name} must be positive")
    return limit


REGISTRATION_LIMIT_ENABLED = _get_bool_env("REGISTRATION_LIMIT_ENABLED")
SOURCE_WATCH_LIMIT_ENABLED = _get_bool_env("SOURCE_WATCH_LIMIT_ENABLED")
REGISTRATION_HOURLY_LIMIT = _positive_limit("REGISTRATION_HOURLY_LIMIT", 3)
REGISTRATION_DAILY_LIMIT = _positive_limit("REGISTRATION_DAILY_LIMIT", 5)
SOURCE_WATCH_LIMIT = _positive_limit("SOURCE_WATCH_LIMIT", 2)
SOURCE_EXCEPTION_HOURS = _positive_limit("SOURCE_EXCEPTION_HOURS", 24)
REGISTRATION_SOURCE_KEY = os.getenv("REGISTRATION_SOURCE_KEY", "")
REGISTRATION_PROXIES = os.getenv("REGISTRATION_PROXIES", "nginx,ui")
if REGISTRATION_SOURCE_KEY or REGISTRATION_LIMIT_ENABLED or SOURCE_WATCH_LIMIT_ENABLED:
    if len(REGISTRATION_SOURCE_KEY) < 32 or REGISTRATION_SOURCE_KEY == API_KEY_ENCRYPTION_KEY:
        raise RuntimeError("Set a dedicated REGISTRATION_SOURCE_KEY of at least 32 characters")
