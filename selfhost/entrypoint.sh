#!/bin/sh
set -e
# Apply database migrations before every start; it's a no-op when up to date.
if [ "$1" = "./app" ] && [ "$#" -eq 1 ]; then
  ./app migrate --force --no-interaction
fi
exec "$@"
