import pytest

from shop.services import basket


class FakeSession(dict):
    modified = False


class FakeRequest:
    def __init__(self):
        self.session = FakeSession()


@pytest.fixture
def req():
    return FakeRequest()


def test_add_update_remove(req, make_product):
    tea = make_product(stock=10, price=500)
    basket.add(req, tea.pk, 2)
    basket.add(req, tea.pk, 1)
    assert basket.count(req) == 3
    basket.update(req, tea.pk, 5)
    (line,) = basket.lines(req)
    assert (line.quantity, line.unit_price, line.line_total, line.ok) == (5, 500, 2500, True)
    basket.remove(req, tea.pk)
    assert basket.lines(req) == [] and basket.count(req) == 0


@pytest.mark.parametrize("bad", [0, -1, "x", None, 100])
def test_quantity_must_be_a_sane_whole_number(req, make_product, bad):
    tea = make_product()
    with pytest.raises(basket.BasketError):
        basket.add(req, tea.pk, bad)


def test_hidden_product_refused(req, make_product):
    with pytest.raises(basket.BasketError):
        basket.add(req, make_product(visible=False).pk, 1)


def test_out_of_stock_refused(req, make_product):
    with pytest.raises(basket.BasketError):
        basket.add(req, make_product(stock=0).pk, 1)


def test_unknown_product_refused(req, db):
    with pytest.raises(basket.BasketError):
        basket.add(req, 999999, 1)


def test_more_than_available_refused_without_revealing_count(req, make_product):
    tea = make_product(stock=2)
    with pytest.raises(basket.BasketError) as exc:
        basket.add(req, tea.pk, 3)
    assert "2" not in str(exc.value)


def test_repriced_from_current_price(req, make_product):
    tea = make_product(price=500)
    basket.add(req, tea.pk, 2)
    tea.price = 650
    tea.save()
    (line,) = basket.lines(req)
    assert line.unit_price == 650 and line.line_total == 1300


def test_lines_flag_problems(req, make_product):
    tea = make_product(stock=5)
    basket.add(req, tea.pk, 4)
    tea.stock = 2
    tea.save()
    (line,) = basket.lines(req)
    assert not line.ok and "stock" in line.problem.lower()
    tea.stock = 0
    tea.save()
    assert basket.lines(req)[0].problem == "Out of stock"
    tea.stock = 5
    tea.visible = False
    tea.save()
    assert not basket.lines(req)[0].ok


def test_corrupt_session_data_is_ignored(req, make_product):
    req.session[basket.SESSION_KEY] = {"abc": 2, "1": "zz", None: 1}
    assert basket.count(req) == 0
