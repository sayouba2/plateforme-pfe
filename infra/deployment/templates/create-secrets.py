import os
import secrets
import shutil
import tempfile
from pathlib import Path


def main():
    target = Path('/srv/pfe/secrets')
    if target.is_dir():
        return

    staging = Path(tempfile.mkdtemp(prefix='.secrets-', dir=target.parent))
    try:
        os.umask(0o077)
        redis_password = secrets.token_hex(32)
        values = {
            'DJANGO_SECRET_KEY': secrets.token_hex(50),
            'POSTGRES_ADMIN_PASSWORD': secrets.token_hex(32),
            'POSTGRES_APP_PASSWORD': secrets.token_hex(32),
            'POSTGRES_MIGRATION_PASSWORD': secrets.token_hex(32),
            'REDIS_PASSWORD': redis_password,
        }
        (staging / 'runtime.conf').write_text(
            ''.join(f'{name}={value}\n' for name, value in values.items()), encoding='utf-8'
        )
        redis_config = staging / 'redis.conf'
        redis_config.write_text(
            f'requirepass {redis_password}\nsave ""\nappendonly no\n', encoding='utf-8'
        )
        # UID/GID du compte redis dans l’image Alpine officielle. Le dossier reste privé pour root.
        os.chown(redis_config, 999, 1000)
        staging.rename(target)
    finally:
        if staging.exists():
            shutil.rmtree(staging)


if __name__ == '__main__':
    main()
