import React, { useState, useEffect } from "react";
import { loadStripe } from "@stripe/stripe-js";
import { Elements, CardElement, useStripe, useElements } from "@stripe/react-stripe-js";
import axiosClient from "../../utils/axiosClient";
import "../../styles/bookingStyles.css";

const STRIPE_KEY = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || "";
const stripePromise = STRIPE_KEY.startsWith("pk_") ? loadStripe(STRIPE_KEY) : null;

function LiveStripeCheckout({ bookingId, orderId, paymentType, amount, onSuccess, onCancel }) {
  const stripe = useStripe();
  const elements = useElements();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!stripe || !elements) return;
    setLoading(true);
    setError(null);

    try {
      const idempotencyKey = `pay_${bookingId || orderId}_${Date.now()}`;
      const intentRes = await axiosClient.post("/payments/create-payment-intent", {
        bookingId,
        orderId,
        paymentType,
        idempotencyKey,
      });

      const confirm = await stripe.confirmCardPayment(intentRes.data.clientSecret, {
        payment_method: { card: elements.getElement(CardElement) },
      });

      if (confirm.error) {
        setError(confirm.error.message);
        setLoading(false);
        return;
      }

      const verifyRes = await axiosClient.post("/payments/verify-and-settle", {
        paymentId: intentRes.data.paymentId,
        providerRef: confirm.paymentIntent.id,
        paymentMethod: "Stripe Card",
      });

      onSuccess(verifyRes.data);
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Payment verification failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="checkout-form">
      <h5>Pay Securely via Stripe</h5>
      <div className="card-element-container">
        <CardElement options={{ style: { base: { fontSize: "16px" } } }} />
      </div>
      {error && <div className="ent-alert ent-alert-error">{error}</div>}
      <div className="payment-amount">
        Payable Amount: <span>₹{Number(amount).toLocaleString("en-IN")}</span>
      </div>
      <div style={{ display: "flex", gap: 10 }}>
        <button type="submit" disabled={!stripe || loading} className="ent-btn ent-btn-primary">
          {loading ? "Verifying..." : `Pay ₹${Number(amount).toLocaleString("en-IN")}`}
        </button>
        {onCancel && (
          <button type="button" className="ent-btn ent-btn-secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function VerifiedSandboxCheckout({ bookingId, orderId, paymentType = "advance", amount, onSuccess, onCancel }) {
  const [method, setMethod] = useState("UPI / Instant Transfer");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const runPayment = async (simulateFailure = false) => {
    setLoading(true);
    setError(null);
    try {
      const idempotencyKey = `pay_${bookingId || orderId}_${paymentType}_${Date.now()}`;
      const intentRes = await axiosClient.post("/payments/create-payment-intent", {
        bookingId,
        orderId,
        paymentType,
        idempotencyKey,
      });

      const verifyRes = await axiosClient.post("/payments/verify-and-settle", {
        paymentId: intentRes.data.paymentId,
        providerRef: intentRes.data.providerRef,
        paymentMethod: method,
        simulateFailure,
      });

      onSuccess(verifyRes.data);
    } catch (err) {
      setError(err.response?.data?.message || "Payment could not be completed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ent-card">
      <h4 style={{ marginTop: 0 }}>Server-Verified Payment Gateway</h4>
      <p style={{ fontSize: "0.86rem", color: "var(--ent-text-muted)" }}>
        Amount is calculated and verified strictly on the server with idempotency protection. Configure{" "}
        <code>STRIPE_SECRET_KEY</code> and <code>VITE_STRIPE_PUBLISHABLE_KEY</code> in environment settings for live
        Stripe card charges.
      </p>

      <div className="ent-field" style={{ marginBottom: 14 }}>
        <label>Payment Method</label>
        <select className="ent-select" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="UPI / Instant Transfer">UPI / Instant Transfer</option>
          <option value="Credit / Debit Card">Credit / Debit Card (Tokenized)</option>
          <option value="Net Banking">Net Banking</option>
        </select>
      </div>

      {error && <div className="ent-alert ent-alert-error">{error}</div>}

      <div style={{ fontSize: "1.1rem", fontWeight: 700, marginBottom: 16 }}>
        Amount Due: ₹{Number(amount).toLocaleString("en-IN")}
      </div>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="ent-btn ent-btn-primary" disabled={loading} onClick={() => runPayment(false)}>
          {loading ? "Verifying with Server..." : `Authorize & Pay ₹${Number(amount).toLocaleString("en-IN")}`}
        </button>
        <button
          type="button"
          className="ent-btn ent-btn-danger"
          disabled={loading}
          onClick={() => runPayment(true)}
          title="Test failed payment handling without confirming booking"
        >
          Simulate Declined Payment
        </button>
        {onCancel && (
          <button type="button" className="ent-btn ent-btn-secondary" onClick={onCancel}>
            Back
          </button>
        )}
      </div>
    </div>
  );
}

export default function StripePaymentPortal({ bookingId, orderId, paymentType = "advance", amount, onSuccess, onCancel }) {
  const [stripeActive, setStripeActive] = useState(false);

  useEffect(() => {
    axiosClient
      .get("/payments/config")
      .then((res) => setStripeActive(Boolean(res.data?.stripeConfigured && stripePromise)))
      .catch(() => setStripeActive(false));
  }, []);

  if (stripeActive && stripePromise) {
    return (
      <Elements stripe={stripePromise}>
        <LiveStripeCheckout
          bookingId={bookingId}
          orderId={orderId}
          paymentType={paymentType}
          amount={amount}
          onSuccess={onSuccess}
          onCancel={onCancel}
        />
      </Elements>
    );
  }

  return (
    <VerifiedSandboxCheckout
      bookingId={bookingId}
      orderId={orderId}
      paymentType={paymentType}
      amount={amount}
      onSuccess={onSuccess}
      onCancel={onCancel}
    />
  );
}
