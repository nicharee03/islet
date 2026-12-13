from django.conf import settings
from django.contrib import admin
from django.http import FileResponse, HttpRequest
from django.urls import include, path, re_path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/accounts/", include("accounts.urls")),
    path("api/health/", include("health.urls")),
    path("api/email/", include("email_import.urls")),
    path("api/world/", include("world.urls")),
    path("api/portability/", include("portability.urls")),
    path("api/", include("tracking.urls")),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="docs"),
]


def web_app(request: HttpRequest) -> FileResponse:
    """Every other path is a React route: hand back the app's index.html."""
    return FileResponse((settings.WEB_DIST / "index.html").open("rb"))


if (settings.WEB_DIST / "index.html").is_file():
    urlpatterns.append(re_path(r"^(?!api/|admin/|static/).*$", web_app))
