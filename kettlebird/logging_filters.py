"""Logging filter that keeps personal data out of logs (FR-020, research §12)."""

import logging
import re

_CHECKOUT = re.compile(r"/checkout/")
_QUERY = re.compile(r"\?\S*")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")


class ScrubCheckoutFilter(logging.Filter):
    """Drop query strings on /checkout/ routes and mask any email address.

    Request bodies are never logged by the application; this filter is the
    safety net for access-style messages that include a path and query string.
    """

    def filter(self, record):
        try:
            message = record.getMessage()
        except Exception:  # pragma: no cover - never break logging
            return True
        scrubbed = message
        if _CHECKOUT.search(scrubbed):
            scrubbed = _QUERY.sub("", scrubbed)
        scrubbed = _EMAIL.sub("[email]", scrubbed)
        if scrubbed != message:
            record.msg = scrubbed
            record.args = ()
        return True
