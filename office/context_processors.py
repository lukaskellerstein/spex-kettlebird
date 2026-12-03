from shop.models import Order


def office_nav(request):
    user = getattr(request, "user", None)
    if not request.path.startswith("/office/") or not (user and user.is_authenticated):
        return {}
    return {
        "new_orders_count": Order.objects.filter(payment_status="paid", status="new").count()
    }
