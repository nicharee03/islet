from django.urls import path

from email_import import views

urlpatterns = [
    path("gmail/", views.gmail_status, name="gmail-status"),
    path("gmail/connect/", views.gmail_connect, name="gmail-connect"),
    path("gmail/callback/", views.gmail_callback, name="gmail-callback"),
    path("gmail/disconnect/", views.gmail_disconnect, name="gmail-disconnect"),
    path("gmail/check/", views.gmail_check, name="gmail-check"),
    path("notice/agree/", views.agree_to_notice, name="email-notice-agree"),
    path("trackers/<int:tracker_id>/check/", views.check_email, name="email-check"),
    path("trackers/<int:tracker_id>/suggestions/", views.suggestions, name="email-suggestions"),
    path(
        "suggestions/<int:suggestion_id>/accept/",
        views.accept_suggestion,
        name="email-suggestion-accept",
    ),
    path("suggestions/<int:suggestion_id>/", views.reject_suggestion, name="email-suggestion"),
]
