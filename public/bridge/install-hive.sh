#!/bin/sh
cd "$(dirname "$0")" || exit 1
exec node ./hive-link.mjs
