from django.urls import path
from rest_framework.routers import SimpleRouter

from tracking import views

router = SimpleRouter()
router.register("trackers", views.TrackerViewSet, basename="tracker")

urlpatterns = [
    path("templates/", views.templates, name="templates"),
    *router.urls,
]
