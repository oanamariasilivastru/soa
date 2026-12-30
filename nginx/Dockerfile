FROM nginx:stable-alpine

# Self-signed TLS certificate for local HTTPS (generated at build time, dev only).
RUN apk add --no-cache openssl \
 && mkdir -p /etc/nginx/certs \
 && openssl req -x509 -nodes -newkey rsa:2048 -days 825 \
      -subj "/CN=localhost" \
      -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" \
      -keyout /etc/nginx/certs/localhost.key \
      -out /etc/nginx/certs/localhost.crt \
 && apk del openssl

COPY nginx.conf /etc/nginx/nginx.conf
COPY proxy_common.conf /etc/nginx/proxy_common.conf

# Swaps in a locally trusted certificate at startup when one is mounted (see scripts/trust-localhost-cert.ps1).
COPY use-local-certs.sh /docker-entrypoint.d/15-use-local-certs.sh
RUN sed -i 's/\r$//' /docker-entrypoint.d/15-use-local-certs.sh && chmod +x /docker-entrypoint.d/15-use-local-certs.sh
