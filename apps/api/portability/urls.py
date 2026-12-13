from django.urls import path

from portability import views

urlpatterns = [
    path("export/", views.export, name="portability-export"),
    path("import/", views.import_file, name="portability-import"),
]
