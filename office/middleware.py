"""Deny-by-default guard for the back office (Constitution IV, SC-006).

Every path under /office/ needs a signed-in, active Owner, except the login page
and the four password-reset pages. This covers URLs that do not exist too, so
nothing is revealed about the back office to a signed-out visitor.
"""

import re

from django.http import HttpResponseForbidden
from django.shortcuts import redirect

OFFICE_PREFIX = "/office/"
LOGIN_PATH = "/office/login/"

_OPEN_EXACT = {
    LOGIN_PATH,
    "/office/password-reset/",
    "/office/password-reset/done/",
    "/office/password-reset/complete/",
}
_OPEN_CONFIRM = re.compile(r"^/office/password-reset/[^/]+/[^/]+/$")


def is_open_path(path):
    return path in _OPEN_EXACT or bool(_OPEN_CONFIRM.match(path))


class OfficeGuardMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path
        # "/office" (no slash) and anything below it are guarded.
        if path == OFFICE_PREFIX.rstrip("/") or path.startswith(OFFICE_PREFIX):
            user = getattr(request, "user", None)
            signed_in = bool(user and user.is_authenticated and user.is_active)
            if not signed_in and not is_open_path(path):
                if request.method in ("GET", "HEAD"):
                    return redirect(LOGIN_PATH)
                return HttpResponseForbidden("Sign in required.")
        return self.get_response(request)
