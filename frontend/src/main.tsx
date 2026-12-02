import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, RouterProvider } from "react-router-dom";
import AdminLayout from "./admin/AdminLayout";
import Orders from "./admin/Orders";
import ProductForm from "./admin/ProductForm";
import Products from "./admin/Products";
import { BasketProvider } from "./basket";
import BasketPage from "./shop/BasketPage";
import Catalogue from "./shop/Catalogue";
import CheckoutPage from "./shop/CheckoutPage";
import Layout from "./shop/Layout";
import OrderPage from "./shop/OrderPage";
import ProductPage from "./shop/ProductPage";
import "./styles.css";

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Catalogue /> },
      { path: "/zbozi/:id", element: <ProductPage /> },
      { path: "/kosik", element: <BasketPage /> },
      { path: "/pokladna", element: <CheckoutPage /> },
      { path: "/objednavka/:token", element: <OrderPage /> },
      {
        path: "*",
        element: (
          <>
            <h1>Stránka nenalezena</h1>
            <Link to="/">Zpět na nabídku</Link>
          </>
        ),
      },
    ],
  },
  {
    path: "/admin",
    element: <AdminLayout />,
    children: [
      { index: true, element: <Orders /> },
      { path: "zbozi", element: <Products /> },
      { path: "zbozi/nove", element: <ProductForm /> },
      { path: "zbozi/:id", element: <ProductForm /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BasketProvider>
      <RouterProvider router={router} />
    </BasketProvider>
  </StrictMode>,
);
