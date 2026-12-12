from rest_framework.authentication import SessionAuthentication
from rest_framework.request import Request


class CsrfSessionAuthentication(SessionAuthentication):
    """Session auth that checks CSRF on every unsafe request, including signed-out ones.

    DRF's own class only checks CSRF once a user is signed in, which would leave sign-in,
    sign-up and password reset open to cross-site requests.
    """

    def authenticate(self, request: Request) -> tuple[object, None] | None:
        self.enforce_csrf(request)  # a no-op for safe methods
        return super().authenticate(request)
