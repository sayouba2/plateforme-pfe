"""Garantie d'immutabilité au niveau PostgreSQL (AS-ADM13, #54, #67)."""

from django.db import migrations


def creer_declencheur_immutabilite(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    schema_editor.execute(
        """
        CREATE OR REPLACE FUNCTION audit_interdire_modification()
        RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'Les événements d''audit sont immuables.';
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS audit_evenement_immuable ON audit_evenementaudit;
        CREATE TRIGGER audit_evenement_immuable
        BEFORE UPDATE OR DELETE ON audit_evenementaudit
        FOR EACH ROW
        EXECUTE FUNCTION audit_interdire_modification();
        """
    )


def supprimer_declencheur_immutabilite(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    schema_editor.execute(
        """
        DROP TRIGGER IF EXISTS audit_evenement_immuable ON audit_evenementaudit;
        DROP FUNCTION IF EXISTS audit_interdire_modification();
        """
    )


class Migration(migrations.Migration):
    dependencies = [
        ("audit", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(
            creer_declencheur_immutabilite,
            reverse_code=supprimer_declencheur_immutabilite,
        ),
    ]
