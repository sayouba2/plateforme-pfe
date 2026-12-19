#!/usr/bin/env bash
set -euo pipefail

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT

export GITHUB_RUN_NUMBER=42
printf -v digest '%064d' 0
printf -v revision '%040d' 0
backend="ghcr.io/sayouba2/plateforme-pfe-backend@sha256:$digest"
web="ghcr.io/sayouba2/plateforme-pfe-web@sha256:$digest"
hostname=pfe.example.org
output=$temp/deploy.sh

bash "$here/run-command.sh" "$backend" "$web" "$hostname" "$revision" "$output"
bash -n "$output"
awk '/^base64 -d / { bundling = 1; next }
     /^PFE_ANSIBLE_PAYLOAD$/ { bundling = 0 }
     bundling' "$output" | base64 -d | tar -dzf - -C "$here"

reject() {
  if bash "$here/run-command.sh" "$@" "$temp/invalid.sh" 2>/dev/null; then
    echo 'Une entrée invalide a été acceptée.' >&2
    exit 1
  fi
  test ! -e "$temp/invalid.sh"
}

reject "ghcr.io/sayouba2/plateforme-pfe-backend:latest" "$web" "$hostname" "$revision"
reject "$backend" "$web" 'pfe.example.org$(id)' "$revision"
reject "$backend" "$web" "$hostname" 'main'
GITHUB_RUN_NUMBER=08 reject "$backend" "$web" "$hostname" "$revision"
