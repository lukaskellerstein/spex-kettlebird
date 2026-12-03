"""Shop models. All money fields are integers in minor units (FR-022)."""

import secrets

from django.db import models
from django.db.models import Q


def new_token():
    return secrets.token_urlsafe(24)


class Product(models.Model):
    KINDS = [
        ("green", "Green tea"),
        ("black", "Black tea"),
        ("oolong", "Oolong tea"),
        ("herbal", "Herbal tea"),
        ("teapot", "Teapots"),
        ("cup", "Cups"),
    ]
    KIND_ORDER = [k for k, _ in KINDS]

    kind = models.CharField(max_length=10, choices=KINDS)
    name = models.CharField(max_length=120)
    short_text = models.CharField(max_length=500)
    photo = models.ImageField(upload_to="products/")
    price = models.IntegerField(help_text="Tax-inclusive price in minor units")
    stock = models.IntegerField(default=0)
    visible = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "id"]
        constraints = [
            models.CheckConstraint(condition=Q(price__gte=0), name="product_price_gte_0"),
            models.CheckConstraint(condition=Q(stock__gte=0), name="product_stock_gte_0"),
        ]

    def __str__(self):
        return self.name


class Order(models.Model):
    PAYMENT_STATUSES = [
        ("pending", "Pending"),
        ("paid", "Paid"),
        ("failed", "Failed"),
        ("refunded", "Refunded"),
    ]
    STATUSES = [("new", "New"), ("shipped", "Shipped")]

    token = models.CharField(max_length=64, unique=True, default=new_token, editable=False)
    customer_name = models.CharField(max_length=200)
    address = models.TextField()
    country = models.CharField(max_length=100, blank=True)
    email = models.EmailField()
    items_total = models.IntegerField()
    shipping = models.IntegerField()
    total = models.IntegerField()
    stripe_session_id = models.CharField(max_length=255, unique=True, null=True, blank=True)
    payment_status = models.CharField(max_length=10, choices=PAYMENT_STATUSES, default="pending")
    status = models.CharField(max_length=10, choices=STATUSES, default="new")
    created_at = models.DateTimeField(auto_now_add=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    shipped_at = models.DateTimeField(null=True, blank=True)
    customer_email_error = models.TextField(null=True, blank=True)
    owner_email_error = models.TextField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(total=models.F("items_total") + models.F("shipping")),
                name="order_total_is_items_plus_shipping",
            ),
        ]

    def __str__(self):
        return f"Order {self.pk}"


class OrderLine(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="order_lines")
    product_name = models.CharField(max_length=120)
    unit_price = models.IntegerField()
    quantity = models.IntegerField()

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gte=1), name="orderline_quantity_gte_1"),
        ]

    @property
    def line_total(self):
        return self.unit_price * self.quantity


class StockHold(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="holds")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="holds")
    quantity = models.IntegerField()
    expires_at = models.DateTimeField()
    released = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gte=1), name="stockhold_quantity_gte_1"),
        ]


class ShopSettings(models.Model):
    shipping_charge = models.IntegerField(default=500)
    terms_text = models.TextField(blank=True, default="")
    privacy_text = models.TextField(blank=True, default="")

    class Meta:
        verbose_name_plural = "shop settings"
        constraints = [
            models.CheckConstraint(
                condition=Q(shipping_charge__gte=0), name="shipping_charge_gte_0"
            ),
        ]

    @classmethod
    def load(cls):
        obj, _ = cls.objects.get_or_create(pk=1, defaults={"shipping_charge": 500})
        return obj
