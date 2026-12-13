from config.settings import database_from_url


def test_database_url_is_split_into_django_settings() -> None:
    db = database_from_url("postgres://u:p%40ss@db.example.com:6543/islet?sslmode=require")

    assert db["NAME"] == "islet"
    assert db["USER"] == "u"
    assert db["PASSWORD"] == "p@ss"  # noqa: S105 - test value
    assert db["HOST"] == "db.example.com"
    assert db["PORT"] == "6543"
    assert db["OPTIONS"] == {"sslmode": "require"}


def test_database_url_port_defaults_to_5432() -> None:
    assert database_from_url("postgresql://u:p@db/islet")["PORT"] == "5432"
