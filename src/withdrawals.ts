import { nowIso, tx, type Db } from './db.ts';
import { orderNumber } from './orders.ts';

/** A customer withdrew from the contract (odstoupení od smlouvy) through the online form. */
export type Withdrawal = {
  id: number;
  orderId: number;
  orderNumber: string;
  name: string;
  email: string;
  /** What goes back, in the customer's words. Empty: the whole order. */
  itemsNote: string;
  createdAt: string;
  handledAt: string | null;
  handledBy: string | null;
};

type Row = {
  id: number;
  order_id: number;
  name: string;
  email: string;
  items_note: string;
  created_at: string;
  handled_at: string | null;
  handled_by_name: string | null;
};

const SELECT = `
  SELECT w.*, a.name AS handled_by_name
  FROM withdrawals w LEFT JOIN admins a ON a.id = w.handled_by`;

function toWithdrawal(r: Row): Withdrawal {
  return {
    id: r.id,
    orderId: r.order_id,
    orderNumber: orderNumber(r.order_id),
    name: r.name,
    email: r.email,
    itemsNote: r.items_note,
    createdAt: r.created_at,
    handledAt: r.handled_at,
    handledBy: r.handled_by_name,
  };
}

/** Saves a withdrawal. The same form id twice returns the first row (double click, reload). */
export function createWithdrawal(
  db: Db,
  input: { formId: string; orderId: number; name: string; email: string; itemsNote: string },
): { withdrawal: Withdrawal; duplicate: boolean } {
  return tx(db, () => {
    const first = db.prepare(`${SELECT} WHERE w.form_id = ?`).get(input.formId) as Row | undefined;
    if (first) return { withdrawal: toWithdrawal(first), duplicate: true };
    const r = db
      .prepare(
        `INSERT INTO withdrawals (form_id, order_id, name, email, items_note, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(input.formId, input.orderId, input.name, input.email, input.itemsNote, nowIso());
    const row = db.prepare(`${SELECT} WHERE w.id = ?`).get(Number(r.lastInsertRowid)) as Row;
    return { withdrawal: toWithdrawal(row), duplicate: false };
  });
}

export function withdrawalsForOrder(db: Db, orderId: number): Withdrawal[] {
  return (db.prepare(`${SELECT} WHERE w.order_id = ? ORDER BY w.id`).all(orderId) as Row[]).map(toWithdrawal);
}

export function openWithdrawals(db: Db): Withdrawal[] {
  return (db.prepare(`${SELECT} WHERE w.handled_at IS NULL ORDER BY w.created_at`).all() as Row[]).map(toWithdrawal);
}

export function getWithdrawal(db: Db, id: number): Withdrawal | null {
  const row = db.prepare(`${SELECT} WHERE w.id = ?`).get(id) as Row | undefined;
  return row ? toWithdrawal(row) : null;
}

/** The owners returned the money (and got the goods back). Returns false if it was already handled. */
export function markWithdrawalHandled(db: Db, id: number, adminId: number): boolean {
  return (
    db
      .prepare('UPDATE withdrawals SET handled_at = ?, handled_by = ? WHERE id = ? AND handled_at IS NULL')
      .run(nowIso(), adminId, id).changes === 1
  );
}
