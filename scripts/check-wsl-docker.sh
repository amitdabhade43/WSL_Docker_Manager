#!/usr/bin/env bash
set -euo pipefail
echo "WSL user: $USER"
docker --version
docker info --format 'Engine={{.ServerVersion}} Name={{.Name}}'
docker ps
