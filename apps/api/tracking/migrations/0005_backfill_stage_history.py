from django.apps.registry import Apps
from django.db import migrations
from django.db.backends.base.schema import BaseDatabaseSchemaEditor


def backfill(apps: Apps, schema_editor: BaseDatabaseSchemaEditor) -> None:
    """Gives each Item made before Stage history existed an entry for its current Stage."""
    Item = apps.get_model("tracking", "Item")
    StageChange = apps.get_model("tracking", "StageChange")
    StageChange.objects.bulk_create(
        StageChange(item_id=item.pk, from_stage=None, to_stage_id=item.stage_id, at=item.created_at)
        for item in Item.objects.filter(stage_changes__isnull=True).only(
            "id", "stage_id", "created_at"
        )
    )


class Migration(migrations.Migration):
    dependencies = [("tracking", "0004_stage_changes")]

    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
