import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axiosClient from "../../utils/axiosClient";
import { socket } from "../../utils/socket";
import { useCart } from "../../context/CartContext";
import "../../styles/StoreFront.css";

export default function StoreFront() {
  const { addToCart, itemCount } = useCart();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedCat, setSelectedCat] = useState("All");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("newest");
  const [loading, setLoading] = useState(true);
  const [toastMsg, setToastMsg] = useState("");

  const loadStore = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedCat !== "All") params.set("category", selectedCat);
      if (search) params.set("q", search);
      if (sort !== "newest") params.set("sort", sort);

      const [prodRes, catRes] = await Promise.all([
        axiosClient.get(`/store/products?${params.toString()}`),
        axiosClient.get("/store/categories"),
      ]);
      setProducts(prodRes.data?.items || []);
      setCategories(Array.isArray(catRes.data) ? catRes.data : []);
    } catch (err) {
      console.error("Store load error:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(loadStore, 200);
    return () => clearTimeout(t);
  }, [selectedCat, search, sort]);

  useEffect(() => {
    const onAdded = (p) => setProducts((prev) => (prev.some((x) => x._id === p._id) ? prev : [p, ...prev]));
    const onUpdated = (p) => setProducts((prev) => prev.map((x) => (x._id === p._id ? p : x)));
    const onDeleted = ({ id }) => setProducts((prev) => prev.filter((x) => x._id !== id));

    socket.on("productAdded", onAdded);
    socket.on("productUpdated", onUpdated);
    socket.on("productDeleted", onDeleted);
    return () => {
      socket.off("productAdded", onAdded);
      socket.off("productUpdated", onUpdated);
      socket.off("productDeleted", onDeleted);
    };
  }, []);

  const handleAdd = (p) => {
    addToCart(p, 1, p.variants?.[0] || "");
    setToastMsg(`Added "${p.name}" to cart.`);
    setTimeout(() => setToastMsg(""), 2500);
  };

  return (
    <div className="ent-page">
      <div className="ent-page-header">
        <div>
          <h1>JUEYM Event Store & Marketplace</h1>
          <p>Curated decor essentials, bridal accessories, return gift hampers, and lighting kits with live inventory.</p>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <Link to="/cart" className="ent-btn ent-btn-primary">
            View Cart ({itemCount})
          </Link>
          <Link to="/orders" className="ent-btn ent-btn-secondary">
            My Orders
          </Link>
        </div>
      </div>

      {toastMsg && <div className="ent-alert ent-alert-success">{toastMsg}</div>}

      <div className="ent-card" style={{ marginBottom: 20 }}>
        <div className="ent-form-grid">
          <div className="ent-field">
            <label>Search Products / SKU</label>
            <input
              className="ent-input"
              placeholder="Search brass urli, gift hamper, lights..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="ent-field">
            <label>Category</label>
            <select className="ent-select" value={selectedCat} onChange={(e) => setSelectedCat(e.target.value)}>
              <option value="All">All Categories</option>
              {categories.map((c) => (
                <option key={c._id} value={c.name}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="ent-field">
            <label>Sort By</label>
            <select className="ent-select" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="newest">Newest Arrivals</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="rating">Top Rated</option>
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="ent-loading-screen"><div className="ent-spinner" /></div>
      ) : products.length === 0 ? (
        <div className="ent-card"><p>No products match your filter.</p></div>
      ) : (
        <div className="ent-grid-3">
          {products.map((p) => (
            <div key={p._id} className="ent-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10 }}>
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span className="ent-badge ent-badge-neutral">{p.category?.name || "Essentials"}</span>
                  <span className={`ent-badge ${p.availableStock > 0 ? (p.isLowStock ? "ent-badge-warning" : "ent-badge-success") : "ent-badge-danger"}`}>
                    {p.availableStock > 0 ? `${p.availableStock} in stock` : "Out of stock"}
                  </span>
                </div>
                <h3 style={{ margin: "4px 0", fontSize: "1.05rem" }}>{p.name}</h3>
                <p style={{ fontSize: "0.84rem", color: "var(--ent-text-muted)", margin: "0 0 8px" }}>{p.description}</p>
                {p.sku && <div style={{ fontSize: "0.75rem", color: "var(--ent-text-muted)" }}>SKU: {p.sku}</div>}
              </div>
              <div>
                <div style={{ fontSize: "1.2rem", fontWeight: 700, marginBottom: 10 }}>
                  ₹{Number(p.price).toLocaleString("en-IN")}
                </div>
                <button
                  type="button"
                  className="ent-btn ent-btn-primary"
                  style={{ width: "100%" }}
                  disabled={p.availableStock <= 0}
                  onClick={() => handleAdd(p)}
                >
                  {p.availableStock > 0 ? "Add to Cart" : "Out of Stock"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
