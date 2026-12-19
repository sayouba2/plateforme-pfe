#!/usr/bin/env bash
set -euo pipefail
umask 077

if (( $# != 5 )); then
  echo 'Usage: run-command.sh IMAGE_API IMAGE_WEB HOTE SHA SCRIPT_SORTIE' >&2
  exit 2
fi

backend_image=$1
web_image=$2
hostname=$3
revision=$4
output=$5
run_number=${GITHUB_RUN_NUMBER:-}

image_pattern='^ghcr\.io/[a-z0-9]+([._-][a-z0-9]+)*/[a-z0-9]+([._-][a-z0-9]+)*@sha256:[0-9a-f]{64}$'
label='[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?'
hostname_pattern="^${label}(\.${label})+$"

if [[ ! $backend_image =~ $image_pattern || ! $web_image =~ $image_pattern ]]; then
  echo 'Les deux images doivent être référencées par une empreinte SHA-256 sur GHCR.' >&2
  exit 2
fi
if [[ ! $hostname =~ $hostname_pattern || ${#hostname} -gt 253 ]]; then
  echo 'Un nom DNS public valide est requis.' >&2
  exit 2
fi
if [[ ! $revision =~ ^[0-9a-f]{40}$ || ! $run_number =~ ^[1-9][0-9]{0,11}$ ]]; then
  echo 'Le SHA Git et GITHUB_RUN_NUMBER sont requis.' >&2
  exit 2
fi

source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
payload=$(tar -czf - -C "$source_dir" playbook.yml templates | base64 -w 76)
script=$(mktemp -- "${output}.XXXXXX")
trap 'rm -f -- "$script"' EXIT

{
  cat <<'RUN_COMMAND'
#!/usr/bin/env bash
set -euo pipefail
umask 077

state=/var/lib/pfe-delivery
install -d -m 0700 "$state"
exec 9>"$state/deploy.lock"
flock -w 300 9
RUN_COMMAND

  printf 'export BACKEND_IMAGE=%q WEB_IMAGE=%q PFE_HOSTNAME=%q RELEASE_SHA=%q\n' \
    "$backend_image" "$web_image" "$hostname" "$revision"
  printf 'run_number=%q\n' "$run_number"

  cat <<'RUN_COMMAND'
if [[ -f $state/last-success ]]; then
  read -r previous_number previous_sha < "$state/last-success"
  if (( run_number < previous_number )) ||
    { (( run_number == previous_number )) && [[ $RELEASE_SHA != "$previous_sha" ]]; }; then
    echo 'Ce lancement précède la version active.' >&2
    exit 1
  fi
fi

session=$(mktemp -d "$state/session.XXXXXX")
trap 'rm -rf -- "$session"' EXIT
cd "$session"
base64 -d <<'PFE_ANSIBLE_PAYLOAD' | tar -xzf -
RUN_COMMAND

  printf '%s\n' "$payload" PFE_ANSIBLE_PAYLOAD

  cat <<'RUN_COMMAND'
if ! command -v ansible-playbook >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get -o Acquire::Retries=3 update
  apt-get -o DPkg::Lock::Timeout=120 -y install --no-install-recommends ansible-core
fi

ansible-playbook -i localhost, -c local playbook.yml
printf '%s %s\n' "$run_number" "$RELEASE_SHA" > last-success
mv -T -- last-success "$state/last-success"
printf 'PFE_DEPLOYED:%s\n' "$RELEASE_SHA"
RUN_COMMAND
} > "$script"

bash -n "$script"
mv -T -- "$script" "$output"
