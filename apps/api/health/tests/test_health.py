from unittest.mock import patch

import pytest
from django.db import DatabaseError, connection
from django.test import Client


@pytest.mark.django_db
def test_health_reports_ok_against_postgresql(client: Client) -> None:
    assert connection.vendor == "postgresql"  # guards the "never SQLite" rule

    response = client.get("/api/health/")

    assert response.status_code == 200
    assert response.json() == {"status": "okay", "database": "ok"}


@pytest.mark.django_db
def test_health_reports_unreachable_database(client: Client) -> None:
    with patch("health.views.connection.cursor", side_effect=DatabaseError):
        response = client.get("/api/health/")

    assert response.status_code == 503
    assert response.json() == {"status": "error", "database": "unreachable"}
