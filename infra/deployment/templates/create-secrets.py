import os
import secrets
import shutil
import tempfile
from pathlib import Path

_SECRET_GENERATORS = {
    'DJANGO_SECRET_KEY': lambda: secrets.token_hex(50),
    'POSTGRES_ADMIN_PASSWORD': lambda: secrets.token_hex(32),
    'POSTGRES_APP_PASSWORD': lambda: secrets.token_hex(32),
    'POSTGRES_MIGRATION_PASSWORD': lambda: secrets.token_hex(32),
    'REDIS_PASSWORD': lambda: secrets.token_hex(32),
    'METRICS_SCRAPE_TOKEN': lambda: secrets.token_hex(32),
    'GRAFANA_ADMIN_PASSWORD': lambda: secrets.token_urlsafe(24),
}


def _parse_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.is_file():
        return values
    for line in path.read_text(encoding='utf-8').splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith('#') or '=' not in stripped:
            continue
        key, value = stripped.split('=', 1)
        values[key.strip()] = value.strip()
    return values


def _write_atomic(path: Path, content: str, *, mode: int = 0o600, uid: int = 0, gid: int = 0) -> None:
    fd, tmp_name = tempfile.mkstemp(prefix='.tmp-', dir=path.parent)
    tmp = Path(tmp_name)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as handle:
            handle.write(content)
        os.chmod(tmp, mode)
        os.chown(tmp, uid, gid)
        tmp.replace(path)
    finally:
        if tmp.exists():
            tmp.unlink()


def main():
    os.umask(0o077)
    target = Path('/srv/pfe/secrets')
    changed = False

    if not target.is_dir():
        staging = Path(tempfile.mkdtemp(prefix='.secrets-', dir=target.parent))
        try:
            values = {name: gen() for name, gen in _SECRET_GENERATORS.items()}
            (staging / 'runtime.conf').write_text(
                ''.join(f'{name}={value}\n' for name, value in values.items()), encoding='utf-8'
            )
            redis_config = staging / 'redis.conf'
            redis_config.write_text(
                f'requirepass {values["REDIS_PASSWORD"]}\nsave ""\nappendonly no\n',
                encoding='utf-8',
            )
            # UID/GID du compte redis dans l'image Alpine officielle.
            os.chown(redis_config, 999, 1000)

            metrics_token = staging / 'prometheus-metrics.token'
            metrics_token.write_text(values['METRICS_SCRAPE_TOKEN'], encoding='utf-8')
            os.chmod(metrics_token, 0o400)
            # UID/GID nobody (65534) utilisé par l'image officielle prom/prometheus.
            os.chown(metrics_token, 65534, 65534)

            staging.rename(target)
            print('CHANGED')
            return
        finally:
            if staging.exists():
                shutil.rmtree(staging)

    runtime_path = target / 'runtime.conf'
    values = _parse_env_file(runtime_path)
    for name, gen in _SECRET_GENERATORS.items():
        if not values.get(name):
            values[name] = gen()
            changed = True

    if changed:
        _write_atomic(
            runtime_path,
            ''.join(f'{name}={value}\n' for name, value in values.items()),
            mode=0o600,
        )

    metrics_token_path = target / 'prometheus-metrics.token'
    expected_token = values['METRICS_SCRAPE_TOKEN']
    if (
        not metrics_token_path.is_file()
        or metrics_token_path.read_text(encoding='utf-8').strip() != expected_token
    ):
        _write_atomic(metrics_token_path, expected_token, mode=0o400, uid=65534, gid=65534)
        changed = True

    if changed:
        print('CHANGED')


if __name__ == '__main__':
    main()
