#!/bin/sh
set -eu

cert_dir="/etc/nginx/certs"
cert_path="${cert_dir}/dev.crt"
key_path="${cert_dir}/dev.key"

if [ ! -f "$cert_path" ] || [ ! -f "$key_path" ]; then
  mkdir -p "$cert_dir"
  rm -f "$cert_path" "$key_path"
  openssl req \
    -x509 \
    -nodes \
    -newkey rsa:2048 \
    -days 365 \
    -keyout "$key_path" \
    -out "$cert_path" \
    -subj "/CN=localhost"
fi

rate=${AUTH_REQUESTS_PER_MINUTE:-30}
burst=${AUTH_REQUEST_BURST:-10}
for value in "$rate" "$burst"; do
  case "$value" in
    *[!0-9]*|0*) echo "Authentication limits must be positive integers" >&2; exit 1 ;;
  esac
done
printf 'limit_req_zone $auth_client zone=auth_limit:10m rate=%sr/m;\n' "$rate" > /tmp/auth-zone.conf
printf 'limit_req zone=auth_limit burst=%s nodelay;\n' "$burst" > /tmp/auth-limit.conf

exec "$@"
