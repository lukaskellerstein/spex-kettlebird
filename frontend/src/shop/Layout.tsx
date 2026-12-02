import { Link, Outlet } from "react-router-dom";
import { useBasket } from "../basket";
import { useLoad } from "../hooks";
import { money } from "../text";

export default function Layout() {
  const { count } = useBasket();
  const { data: info } = useLoad<{ test_payments: boolean; shipping: number }>("/info");
  return (
    <>
      {info?.test_payments && (
        <p className="testbar">Zkušební provoz: platby jsou jen na zkoušku, žádné peníze se neplatí.</p>
      )}
      <header>
        <Link to="/" className="brand">Kettlebird</Link>
        <Link to="/kosik" className="basket-link">Košík ({count})</Link>
      </header>
      <main>
        <Outlet />
      </main>
      <footer>
        Doručujeme jen po České republice.{info && ` Doprava ${money(info.shipping)} za objednávku.`}
      </footer>
    </>
  );
}
