import { Link, Route, Routes } from "react-router-dom";
import { useBasket } from "./basket";
import { AdminArea } from "./pages/admin/AdminArea";
import { BasketPage } from "./pages/BasketPage";
import { CheckoutPage } from "./pages/CheckoutPage";
import { FrontPage } from "./pages/FrontPage";
import { LegalPage } from "./pages/LegalPage";
import { OrderPage } from "./pages/OrderPage";
import { ProductPage } from "./pages/ProductPage";

export function App() {
  const count = useBasket().reduce((sum, item) => sum + item.quantity, 0);
  return (
    <>
      <header>
        <h1>
          <Link to="/">Kettlebird</Link>
        </h1>
        <Link to="/basket">Basket ({count})</Link>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<FrontPage />} />
          <Route path="/products/:id" element={<ProductPage />} />
          <Route path="/basket" element={<BasketPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/order/:token" element={<OrderPage />} />
          <Route path="/admin/*" element={<AdminArea />} />
          <Route path="/privacy" element={<LegalPage page="privacy" />} />
          <Route path="/terms" element={<LegalPage page="terms" />} />
          <Route path="/returns" element={<LegalPage page="returns" />} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
      <footer>
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
        <Link to="/returns">Returns</Link>
      </footer>
    </>
  );
}
