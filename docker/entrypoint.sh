#!/bin/sh
set -eu

export PORT="${PORT:-80}"

mkdir -p /etc/nginx/http.d /run/nginx
envsubst '${PORT}' < /etc/nginx/templates/default.conf.template > /etc/nginx/http.d/default.conf

nginx -t

exec /usr/bin/supervisord -c /etc/supervisord.conf
