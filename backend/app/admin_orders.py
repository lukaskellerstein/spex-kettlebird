"""New orders in the back office, and marking them shipped."""

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from .auth import require_owner
from .db import Database

router = APIRouter(prefix="/api/admin/orders", dependencies=[Depends(require_owner)])


class OrderLine(BaseModel):
    name: str
    size: int | None
    unit_price: int
    quantity: int


class NewOrder(BaseModel):
    id: int
    created_at: float
    name: str
    email: str
    street: str
    city: str
    postcode: str
    lines: list[OrderLine]
    shipping: int
    total: int


@router.get("")
def new_orders(request: Request) -> list[NewOrder]:
    """Paid and not yet shipped, newest first."""
    db: Database = request.app.state.db
    with db.connect() as conn:
        orders = conn.execute(
            "SELECT * FROM orders WHERE status = 'paid' AND shipped_at IS NULL "
            "ORDER BY created_at DESC, id DESC"
        ).fetchall()
        return [
            NewOrder(
                **{key: order[key] for key in NewOrder.model_fields if key != "lines"},
                lines=[
                    OrderLine(**{key: line[key] for key in OrderLine.model_fields})
                    for line in conn.execute(
                        "SELECT * FROM order_lines WHERE order_id = ? ORDER BY id", (order["id"],)
                    )
                ],
            )
            for order in orders
        ]


@router.post("/{order_id}/shipped")
def mark_shipped(order_id: int, request: Request) -> dict[str, str]:
    db: Database = request.app.state.db
    with db.connect(write=True) as conn:
        changed = conn.execute(
            "UPDATE orders SET shipped_at = ? "
            "WHERE id = ? AND status = 'paid' AND shipped_at IS NULL",
            (request.app.state.clock(), order_id),
        ).rowcount
        if not changed:
            raise HTTPException(409, "Only a paid order that is not yet shipped can be marked")
    return {"status": "ok"}
