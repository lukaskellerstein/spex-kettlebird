import { Link, Route, Routes } from "react-router-dom";
import { FrontPage } from "./pages/FrontPage";
import { ProductPage } from "./pages/ProductPage";

export function App() {
  return (
    <>
      <header>
        <h1>
          <Link to="/">Kettlebird</Link>
        </h1>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<FrontPage />} />
          <Route path="/products/:id" element={<ProductPage />} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
    </>
  );
}
