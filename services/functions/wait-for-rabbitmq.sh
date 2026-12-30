#!/usr/bin/env bash
# When Docker Desktop (re)starts, containers come back in parallel: depends_on only orders
# `docker compose up`. The RabbitMQ trigger connects while the Functions host indexes the
# functions, and a function that fails indexing stays disabled until the host restarts.
# So wait until the broker accepts connections, then start the host ("$@").
set -u

target="${RabbitMQConnection:-amqp://rabbitmq:5672}"
target="${target##*@}"
target="${target#*://}"
target="${target%%/*}"
host="${target%%:*}"
port="${target##*:}"
[ "$port" = "$target" ] && port=5672

for _ in $(seq 1 90); do
  if timeout 3 bash -c "exec 3<>/dev/tcp/$host/$port" 2>/dev/null; then
    echo "RabbitMQ is reachable at $host:$port, starting the Functions host"
    exec "$@"
  fi
  echo "Waiting for RabbitMQ at $host:$port ..."
  sleep 2
done

echo "RabbitMQ at $host:$port is still unreachable, starting the Functions host anyway"
exec "$@"
