import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCart } from "../../context/CartContext";
import { useAuth } from "../../context/AuthContext";
import axiosClient from "../../utils/axiosClient";
import StripePaymentPortal from "../BookingModule/StripePaymentPortal";
import "../../styles/CheckoutPage.css";

const CheckoutPage = () => {
  const { cart, getTotal, clearCart } = useCart();
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const [paymentMethod, setPaymentMethod] = useState("card");
  const [couponCode, setCouponCode] = useState("");
  const [couponDiscount, setCouponDiscount] = useState(0);
  const [couponMsg, setCouponMsg] = useState(null);
  const [address, setAddress] = useState({ fullName: "", phone: "", street: "", city: "Hyderabad", pincode: "" });
  const [createdOrder, setCreatedOrder] = useState(null);
  const [statusMsg, setStatusMsg] = useState(null);
  const [loading, setLoading] = useState(false);

  const subtotal = getTotal();
  const payable = Math.max(0, subtotal - couponDiscount);

  const applyCoupon = async () => {
    setCouponMsg(null);
    if (!couponCode.trim()) return;
    try {
      const res = await axiosClient.get(`/store/coupons/validate?code=${encodeURIComponent(couponCode)}&subtotal=${subtotal}`);
      setCouponDiscount(res.data.discount || 0);
      setCouponMsg({ type: "success", text: `Coupon ${res.data.coupon.code} applied! Saved ₹${res.data.discount}` });
    } catch (err) {
      setCouponDiscount(0);
      setCouponMsg({ type: "error", text: err.response?.data?.message || "Invalid coupon" });
    }
  };

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate("/login");
      return;
    }
    if (cart.length === 0) return;

    setLoading(true);
    setStatusMsg(null);
    try {
      const res = await axiosClient.post("/orders/create", {
        items: cart.map((item) => ({
          productId: item._id,
          quantity: item.quantity || 1,
          variant: item.variant || "",
        })),
        paymentMethod,
        couponCode: couponDiscount > 0 ? couponCode : "",
        shippingAddress: address,
      });

      const order = res.data.order;
      if (paymentMethod === "cod") {
        clearCart();
        setStatusMsg({ type: "success", text: `Order ${order.orderNumber} confirmed (Cash on Delivery)!` });
        setTimeout(() => navigate("/orders"), 1200);
      } else {
        setCreatedOrder(order);
      }
    } catch (err) {
      setStatusMsg({ type: "error", text: err.response?.data?.message || "Failed to place order." });
    } finally {
      setLoading(false);
    }
  };

  if (createdOrder) {
    return (
      <div className="ent-page" style={{ maxWidth: 680 }}>
        <div className="ent-alert ent-alert-info">
          Order <strong>{createdOrder.orderNumber}</strong> created & inventory reserved. Complete verified payment below.
        </div>
        <StripePaymentPortal
          orderId={createdOrder._id}
          amount={createdOrder.totalAmount}
          paymentType="full"
          onSuccess={() => {
            clearCart();
            navigate("/orders");
          }}
        />
      </div>
    );
  }

  return (
    <div className="ent-page">
      <div className="ent-page-header">
        <div>
          <h1>Event Store Checkout</h1>
          <p>Server-validated pricing, coupon verification, and real-time stock reservation.</p>
        </div>
      </div>

      {statusMsg && <div className={`ent-alert ent-alert-${statusMsg.type}`}>{statusMsg.text}</div>}

      {cart.length === 0 ? (
        <div className="ent-card">
          <p>Your cart is empty. Browse our celebration essentials in the Event Store.</p>
          <button className="ent-btn ent-btn-primary" onClick={() => navigate("/store")}>
            Visit Event Store
          </button>
        </div>
      ) : (
        <div className="ent-grid-2">
          <form className="ent-card" onSubmit={handlePlaceOrder}>
            <h3 style={{ marginTop: 0 }}>Delivery & Payment Details</h3>
            <div className="ent-form-grid">
              <div className="ent-field">
                <label>Recipient Name</label>
                <input className="ent-input" value={address.fullName} onChange={(e) => setAddress({ ...address, fullName: e.target.value })} required />
              </div>
              <div className="ent-field">
                <label>Phone Number</label>
                <input className="ent-input" value={address.phone} onChange={(e) => setAddress({ ...address, phone: e.target.value })} required />
              </div>
            </div>
            <div className="ent-field" style={{ marginTop: 12 }}>
              <label>Street Address</label>
              <input className="ent-input" value={address.street} onChange={(e) => setAddress({ ...address, street: e.target.value })} required />
            </div>
            <div className="ent-form-grid" style={{ marginTop: 12 }}>
              <div className="ent-field">
                <label>City</label>
                <input className="ent-input" value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} required />
              </div>
              <div className="ent-field">
                <label>PIN Code</label>
                <input className="ent-input" value={address.pincode} onChange={(e) => setAddress({ ...address, pincode: e.target.value })} required />
              </div>
            </div>

            <div className="ent-field" style={{ marginTop: 16 }}>
              <label>Payment Method</label>
              <select className="ent-select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                <option value="card">Online Payment (Card / UPI)</option>
                <option value="cod">Cash on Delivery</option>
              </select>
            </div>

            <button type="submit" className="ent-btn ent-btn-primary" style={{ marginTop: 18, width: "100%" }} disabled={loading}>
              {loading ? "Processing Order..." : `Confirm Order (₹${payable.toLocaleString("en-IN")})`}
            </button>
          </form>

          <div className="ent-card">
            <h3 style={{ marginTop: 0 }}>Order Summary</h3>
            {cart.map((item) => (
              <div key={item._id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid var(--ent-border)" }}>
                <span>{item.name} × {item.quantity || 1}</span>
                <strong>₹{(Number(item.price) * Number(item.quantity || 1)).toLocaleString("en-IN")}</strong>
              </div>
            ))}

            <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
              <input
                className="ent-input"
                placeholder="Promo code (e.g. JUEYM10)"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value)}
              />
              <button type="button" className="ent-btn ent-btn-secondary" onClick={applyCoupon}>
                Apply
              </button>
            </div>
            {couponMsg && <div className={`ent-alert ent-alert-${couponMsg.type}`} style={{ marginTop: 10 }}>{couponMsg.text}</div>}

            <div style={{ marginTop: 16, fontSize: "0.95rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Subtotal</span>
                <span>₹{subtotal.toLocaleString("en-IN")}</span>
              </div>
              {couponDiscount > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", color: "var(--ent-success)" }}>
                  <span>Coupon Discount</span>
                  <span>-₹{couponDiscount.toLocaleString("en-IN")}</span>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: "1.15rem", marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--ent-border)" }}>
                <span>Total</span>
                <span>₹{payable.toLocaleString("en-IN")}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CheckoutPage;
