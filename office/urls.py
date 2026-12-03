from django.contrib.auth import views as auth_views
from django.urls import path, reverse_lazy

from . import views

urlpatterns = [
    path("", views.order_new, name="office_home"),
    path("login/", views.ThrottledLoginView.as_view(), name="office_login"),
    path(
        "logout/",
        auth_views.LogoutView.as_view(next_page="/office/login/"),
        name="office_logout",
    ),
    path(
        "password-reset/",
        auth_views.PasswordResetView.as_view(
            template_name="office/password_reset_form.html",
            email_template_name="office/password_reset_email.txt",
            subject_template_name="office/password_reset_subject.txt",
            success_url=reverse_lazy("office_password_reset_done"),
        ),
        name="office_password_reset",
    ),
    path(
        "password-reset/done/",
        auth_views.PasswordResetDoneView.as_view(template_name="office/password_reset_done.html"),
        name="office_password_reset_done",
    ),
    path(
        "password-reset/complete/",
        auth_views.PasswordResetCompleteView.as_view(
            template_name="office/password_reset_complete.html"
        ),
        name="office_password_reset_complete",
    ),
    path(
        "password-reset/<uidb64>/<token>/",
        auth_views.PasswordResetConfirmView.as_view(
            template_name="office/password_reset_confirm.html",
            success_url=reverse_lazy("office_password_reset_complete"),
        ),
        name="office_password_reset_confirm",
    ),
    path("orders/", views.order_all, name="office_orders"),
    path("orders/<str:token>/", views.order_detail, name="office_order"),
    path("orders/<str:token>/ship/", views.order_ship, name="office_order_ship"),
    path("orders/<str:token>/resend-email/", views.order_resend_email, name="office_order_resend"),
    path("products/", views.product_list, name="office_products"),
    path("products/new/", views.product_new, name="office_product_new"),
    path("products/<int:pk>/", views.product_edit, name="office_product"),
    path("products/<int:pk>/hide/", views.product_hide, name="office_product_hide"),
    path("products/<int:pk>/show/", views.product_show, name="office_product_show"),
    path("settings/", views.settings_view, name="office_settings"),
    path("account/", views.account_view, name="office_account"),
]
