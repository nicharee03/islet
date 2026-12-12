from drf_spectacular.authentication import SessionScheme


class CsrfSessionScheme(SessionScheme):  # type: ignore[no-untyped-call]
    """Documents CsrfSessionAuthentication as the cookie session it is."""

    target_class = "accounts.authentication.CsrfSessionAuthentication"
