import pytest


@pytest.mark.django_db
def test_catalogue_groups_by_kind_with_details(client, make_product):
    make_product(kind="green", name="Sencha", short_text="Grassy and bright", price=1250)
    make_product(kind="black", name="Assam", short_text="Malty", price=900)
    make_product(kind="teapot", name="Clay pot", short_text="Holds 1 litre", price=3400)
    response = client.get("/")
    html = response.content.decode()
    assert response.status_code == 200
    for text in ("Sencha", "Grassy and bright", "€12.50", "Assam", "Clay pot", "In stock"):
        assert text in html
    assert 'id="kind-green"' in html and 'id="kind-black"' in html and 'id="kind-teapot"' in html
    assert 'id="kind-oolong"' not in html  # empty groups are not shown
    # order of groups: tea kinds first, then teapots
    assert html.index("kind-green") < html.index("kind-black") < html.index("kind-teapot")
    assert "<img" in html


@pytest.mark.django_db
def test_hidden_product_is_not_listed_and_404(client, make_product):
    hidden = make_product(name="Secret Blend", visible=False)
    visible = make_product(name="Open Blend")
    html = client.get("/").content.decode()
    assert "Open Blend" in html and "Secret Blend" not in html
    assert client.get(f"/products/{hidden.pk}/").status_code == 404
    assert client.get(f"/products/{visible.pk}/").status_code == 200


@pytest.mark.django_db
def test_out_of_stock_is_shown_and_counts_never_exposed(client, make_product):
    out = make_product(name="Gone Tea", stock=0)
    low = make_product(name="Plenty Tea", stock=7)
    html = client.get("/").content.decode()
    assert "Out of stock" in html and "In stock" in html
    detail = client.get(f"/products/{out.pk}/").content.decode()
    assert "Out of stock" in detail
    assert "disabled" in detail  # add-to-basket control disabled
    detail_low = client.get(f"/products/{low.pk}/").content.decode()
    assert "In stock" in detail_low
    # public pages never expose stock counts
    for page in (html, detail, detail_low):
        assert ">7<" not in page and "7 left" not in page and "7 in stock" not in page


@pytest.mark.django_db
def test_legal_pages(client):
    from shop.models import ShopSettings

    settings_row = ShopSettings.load()
    settings_row.terms_text = "Our terms of sale."
    settings_row.save()
    assert b"Our terms of sale." in client.get("/legal/terms/").content
    assert client.get("/legal/privacy/").status_code == 200
