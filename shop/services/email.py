"""Transactional emails. Sent after the order transaction commits; a failure is stored on
the order for the owners to see and never undoes the order (Constitution III)."""

import logging

from django.conf import settings
from django.core.mail import EmailMessage
from django.template.loader import render_to_string

from accounts.models import Owner

logger = logging.getLogger(__name__)


def _context(order):
    return {
        "order": order,
        "lines": list(order.lines.all()),
        "currency": settings.CURRENCY,
        "site_url": settings.SITE_URL,
    }


def _send(subject, template, order, to):
    body = render_to_string(f"shop/email/{template}", _context(order))
    EmailMessage(subject, body, settings.DEFAULT_FROM_EMAIL, to).send(fail_silently=False)


def _error_text(exc):
    return f"{type(exc).__name__}: {exc}"[:500]


def send_customer_confirmation(order):
    try:
        _send(
            f"Your Kettlebird order #{order.pk}",
            "customer_confirmation.txt",
            order,
            [order.email],
        )
    except Exception as exc:
        logger.error("order %s: customer email failed (%s)", order.pk, type(exc).__name__)
        order.customer_email_error = _error_text(exc)
        order.save(update_fields=["customer_email_error"])
        return False
    if order.customer_email_error:
        order.customer_email_error = None
        order.save(update_fields=["customer_email_error"])
    return True


def send_owner_notice(order):
    owners = list(Owner.objects.filter(is_active=True).values_list("email", flat=True))
    try:
        if not owners:
            raise RuntimeError("no active owners to notify")
        _send(f"New paid order #{order.pk}", "owner_notice.txt", order, owners)
    except Exception as exc:
        logger.error("order %s: owner notice failed (%s)", order.pk, type(exc).__name__)
        order.owner_email_error = _error_text(exc)
        order.save(update_fields=["owner_email_error"])
        return False
    if order.owner_email_error:
        order.owner_email_error = None
        order.save(update_fields=["owner_email_error"])
    return True


def send_paid_emails(order):
    send_customer_confirmation(order)
    send_owner_notice(order)


def send_refund_notice(order):
    try:
        _send(
            f"Your Kettlebird order #{order.pk} was refunded",
            "refund_notice.txt",
            order,
            [order.email],
        )
    except Exception as exc:
        logger.error("order %s: refund email failed (%s)", order.pk, type(exc).__name__)
        order.customer_email_error = _error_text(exc)
        order.save(update_fields=["customer_email_error"])
        return False
    return True


def resend_confirmation(order):
    """Owners' retry action: resend whichever emails failed (both if neither is recorded)."""
    ok = True
    if order.customer_email_error or not order.owner_email_error:
        ok = send_customer_confirmation(order) and ok
    if order.owner_email_error:
        ok = send_owner_notice(order) and ok
    return ok
