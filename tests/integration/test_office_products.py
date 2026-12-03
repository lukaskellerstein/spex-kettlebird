import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from shop.models import Order, OrderLine, Product
from tests.conftest import make_image_bytes


def photo(name="p.png"):
    return SimpleUploadedFile(name, make_image_bytes((80, 60)), content_type="image/png")


def form_data(**overrides):
    data = {
        "kind": "oolong",
        "name": "Tieguanyin",
        "short_text": "Floral and smooth",
        "price": "14.50",
        "stock": "12",
        "photo": photo(),
    }
    data.update(overrides)
    return data


@pytest.mark.django_db
def test_add_product_appears_under_its_kind(owner_client, client):
    r = owner_client.post("/office/products/new/", form_data())
    assert r.status_code == 302
    product = Product.objects.get()
    assert (product.kind, product.price, product.stock, product.visible) == ("oolong", 1450, 12, True)
    assert product.photo.name.startswith("products/")
    html = client.get("/").content.decode()
    assert "Tieguanyin" in html and "€14.50" in html and 'id="kind-oolong"' in html


@pytest.mark.django_db
def test_edit_text_price_stock_is_reflected_publicly(owner_client, make_product):
    product = make_product(name="Old", price=1000, stock=1)
    page = owner_client.get(f"/office/products/{product.pk}/")
    assert page.status_code == 200 and "10.00" in page.content.decode()
    r = owner_client.post(
        f"/office/products/{product.pk}/",
        {
            "kind": "black",
            "name": "New name",
            "short_text": "New text",
            "price": "11,25",
            "stock": "4",
        },
    )  # no new photo: the existing one is kept
    assert r.status_code == 302
    product.refresh_from_db()
    assert (product.kind, product.name, product.price, product.stock) == ("black", "New name", 1125, 4)
    assert product.photo
    html = owner_client.get("/").content.decode()
    assert "New name" in html and "€11.25" in html and "Old" not in html


@pytest.mark.django_db
def test_hide_removes_from_store_and_blocks_purchase_then_show_returns_it(
    owner_client, client, make_product, fake_stripe
):
    product = make_product(name="Seasonal")
    # A customer already has it in their basket.
    client.post("/basket/add/", {"product_id": product.pk, "quantity": 1})

    assert owner_client.post(f"/office/products/{product.pk}/hide/").status_code == 302
    product.refresh_from_db()
    assert product.visible is False
    assert "Seasonal" not in client.get("/").content.decode()
    assert client.get(f"/products/{product.pk}/").status_code == 404
    # not purchasable: adding is refused and the basket line blocks checkout
    client.post("/basket/add/", {"product_id": product.pk, "quantity": 1})
    basket_html = client.get("/basket/").content.decode()
    assert "No longer available" in basket_html
    assert client.get("/checkout/").status_code == 302
    r = client.post(
        "/checkout/pay/",
        {
            "name": "A B",
            "address": "Some street 1, Town",
            "country": "Czechia",
            "email": "a@example.com",
            "expected_total": 1500,
        },
    )
    assert r.status_code == 409 and Order.objects.count() == 0

    owner_client.post(f"/office/products/{product.pk}/show/")
    assert "Seasonal" in client.get("/").content.decode()
    assert client.get(f"/products/{product.pk}/").status_code == 200


@pytest.mark.django_db
def test_hidden_products_are_marked_in_the_office_list(owner_client, make_product):
    make_product(name="Shy", visible=False)
    html = owner_client.get("/office/products/").content.decode()
    assert "Shy" in html and "Hidden" in html


@pytest.mark.django_db
@pytest.mark.parametrize(
    "override,message",
    [
        ({"price": "-1.00"}, "negative"),
        ({"price": "abc"}, "amount"),
        ({"price": ""}, "required"),
        ({"stock": "-3"}, "greater than or equal to 0"),
        ({"stock": ""}, "required"),
        ({"name": ""}, "required"),
        ({"name": "   "}, "required"),
        ({"short_text": ""}, "required"),
        ({"name": "x" * 121}, "120"),
        ({"short_text": "y" * 501}, "500"),
        ({"kind": "coffee"}, "valid choice"),
    ],
)
def test_invalid_product_is_refused_with_message(owner_client, override, message):
    r = owner_client.post("/office/products/new/", form_data(**override))
    assert r.status_code == 200
    assert message in r.content.decode()
    assert Product.objects.count() == 0


@pytest.mark.django_db
def test_photo_is_required_on_create_and_must_be_an_image(owner_client):
    data = form_data()
    del data["photo"]
    r = owner_client.post("/office/products/new/", data)
    assert r.status_code == 200 and "photo is required" in r.content.decode()
    bad = SimpleUploadedFile("x.png", b"not an image", content_type="image/png")
    r = owner_client.post("/office/products/new/", form_data(photo=bad))
    assert r.status_code == 200 and "valid image" in r.content.decode()
    assert Product.objects.count() == 0


@pytest.mark.django_db
def test_hiding_never_alters_past_order_lines(owner_client, make_product, make_order):
    product = make_product(name="Keeper", price=900)
    order = make_order([(product, 2)])
    owner_client.post(f"/office/products/{product.pk}/hide/")
    owner_client.post(
        f"/office/products/{product.pk}/",
        {"kind": "green", "name": "Renamed", "short_text": "t", "price": "20.00", "stock": "1"},
    )
    line = OrderLine.objects.get(order=order)
    assert (line.product_name, line.unit_price, line.quantity) == ("Keeper", 900, 2)
    assert Product.objects.filter(pk=product.pk).exists()  # never deleted


@pytest.mark.django_db
def test_product_changes_need_sign_in(client, make_product):
    product = make_product()
    assert client.post(f"/office/products/{product.pk}/hide/").status_code == 403
    product.refresh_from_db()
    assert product.visible
