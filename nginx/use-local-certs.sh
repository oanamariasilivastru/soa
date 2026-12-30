#!/bin/sh
# Prefer a locally trusted certificate (created by scripts/trust-localhost-cert.ps1 into nginx/certs/)
# over the self-signed one baked into the image.
set -e
if [ -f /etc/nginx/certs-local/localhost.crt ] && [ -f /etc/nginx/certs-local/localhost.key ]; then
  cp /etc/nginx/certs-local/localhost.crt /etc/nginx/certs/localhost.crt
  cp /etc/nginx/certs-local/localhost.key /etc/nginx/certs/localhost.key
  echo "TLS: using the locally trusted certificate from nginx/certs/"
else
  echo "TLS: using the self-signed development certificate"
fi
