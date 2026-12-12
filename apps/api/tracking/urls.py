from django.urls import path
from rest_framework.routers import SimpleRouter

from tracking import views

router = SimpleRouter()
router.register("trackers", views.TrackerViewSet, basename="tracker")
router.register("items", views.ItemViewSet, basename="item")
router.register("notes", views.NoteViewSet, basename="note")

urlpatterns = [
    path("templates/", views.templates, name="templates"),
    *router.urls,
]
