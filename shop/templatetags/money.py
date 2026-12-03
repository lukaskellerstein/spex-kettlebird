from django import template
from django.conf import settings

from shop.services.money import format_money

register = template.Library()


@register.filter
def money(minor):
    return format_money(minor, settings.CURRENCY)
