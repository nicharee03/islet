from django.urls import path

from world import views

urlpatterns = [
    path("home/", views.home, name="world-home"),
    path("islands/", views.islands, name="world-islands"),
    path("islands/<int:tracker_id>/", views.island, name="world-island"),
]
