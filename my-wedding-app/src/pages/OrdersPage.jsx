import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axiosClient from "../utils/axiosClient";
import { useAuth } from "../context/AuthContext";
import "../styles/OrdersPage.css";

const OrdersPage = () => {
  const { isAuthenticated } = useAuth();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(null);

  const fetchOrders = async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    try {
      const res = await axiosClient.get("/orders/my-orders");
      setOrders(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error("Failed to fetch orders:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [isAuthenticated]);

  const handleReturn = async (orderId) => {
    try {
      await axiosClient.post(`/orders/${orderId}/return`, { reason: "Customer return request" });
      setMsg({ type: "info", text: "Return & refund request submitted to JUEYM Support." });
      fetchOrders();
    } catch (err) {
      setMsg({ type: "error", text: err.response?.data?.message || "Could not submit return request." });
    }
  };

  return (
    <div className="ent-page">
      <div className="ent-page-header">
        <div>
          <h1>My Event Store Orders</h1>
          <p>Real-time order tracking, payment status, and return requests.</p>
        </div>
        <Link to="/store" className="ent-btn ent-btn-primary">Continue Shopping</Link>
      </div>

      {msg && <div className={`ent-alert ent-alert-${msg.type}`}>{msg.text}</div>}

      {!isAuthenticated ? (
        <div className="ent-card">
          <p>Please sign in to view your order history.</p>
          <Link to="/login" className="ent-btn ent-btn-primary">Sign In</Link>
        </div>
      ) : loading ? (
        <div className="ent-loading-screen"><div className="ent-spinner" /></div>
      ) : orders.length === 0 ? (
        <div className="ent-card">
          <p>You have not placed any Event Store orders yet.</p>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 16 }}>
          {orders.map((order) => (
            <div key={order._id} className="ent-card">
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
                <div>
                  <strong>{order.orderNumber}</strong>
                  <div style={{ fontSize: "0.82rem", color: "var(--ent-text-muted)" }}>
                    Placed on {new Date(order.createdAt).toLocaleString()}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span className="ent-badge ent-badge-info">{order.orderStatus}</span>
                  <span className="ent-badge ent-badge-success">{order.paymentStatus}</span>
                </div>
              </div>

              {(order.items || []).map((item, idx) => (
                <div key={idx} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--ent-border)", fontSize: "0.9rem" }}>
                  <span>{item.name} × {item.quantity || 1} {item.variant ? `(${item.variant})` : ""}</span>
                  <span>₹{Number(item.lineTotal || item.price).toLocaleString("en-IN")}</span>
                </div>
              ))}

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, flexWrap: "wrap", gap: 10 }}>
                <strong>Total: ₹{Number(order.totalAmount).toLocaleString("en-IN")}</strong>
                {order.orderStatus !== "Return_Requested" && (
                  <button className="ent-btn ent-btn-secondary ent-btn-sm" onClick={() => handleReturn(order._id)}>
                    Request Return / Refund
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default OrdersPage;
