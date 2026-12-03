#!/usr/bin/env sh
cd "$(dirname "$0")"
node --version || { echo "Instale o Node.js 22.13 ou superior."; exit 1; }
exec node server.js
