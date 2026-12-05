import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axiosClient from "../../utils/axiosClient";
import { useAuth } from "../../context/AuthContext";

const VENDOR_CATEGORIES = [
  "Function Hall",
  "Wedding Decorator",
  "Photographer",
  "Caterer",
  "Event Planner",
  "Makeup Artist",
  "DJ & Entertainment",
];

export default function OwnerAuth({ type = "login" }) {
  const isLogin = type === "login";
  const navigate = useNavigate();
  const { login } = useAuth();

  const [formData, setFormData] = useState({
    email: "",
    password: "",
    name: "",
    phone: "",
    vendorCategory: "Function Hall",
    businessName: "",
    hallName: "",
    location: "Hyderabad",
    area: "",
    capacity: "500",
    pricePerDay: "85000",
    documentRef: "",
  });
  const [message, setMessage] = useState(null);
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage(null);

    if (!isLogin && formData.password.length < 8) {
      setMessage({ type: "error", text: "Password must be at least 8 characters." });
      return;
    }

    setLoading(true);
    try {
      if (isLogin) {
        const res = await axiosClient.post("/owner/login", {
          email: formData.email,
          password: formData.password,
        });
        const { owner, token } = res.data;
        login({ ...owner, role: owner.role || "hallOwner" }, token);
        setMessage({ type: "success", text: "Signed in! Redirecting to Vendor Portal..." });
        setTimeout(() => navigate("/owner/dashboard"), 400);
      } else {
        await axiosClient.post("/owner/signup", {
          ...formData,
          capacity: Number(formData.capacity || 300),
          pricePerDay: Number(formData.pricePerDay || 50000),
        });
        setMessage({
          type: "success",
          text: "Vendor registration submitted! You can now sign in while awaiting admin verification.",
        });
        setTimeout(() => navigate("/hall-owner-login"), 1200);
      }
    } catch (err) {
      setMessage({ type: "error", text: err.response?.data?.message || "Request failed." });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ent-page" style={{ maxWidth: 640 }}>
      <div className="ent-page-header">
        <div>
          <h1>{isLogin ? "Vendor & Hall Owner Portal Login" : "Partner / Vendor Onboarding"}</h1>
          <p>Register function halls, decor studios, photographers, caterers, and entertainment providers.</p>
        </div>
      </div>

      {message && <div className={`ent-alert ent-alert-${message.type}`}>{message.text}</div>}

      <form className="ent-card" onSubmit={handleSubmit}>
        <div className="ent-form-grid">
          {!isLogin && (
            <div className="ent-field">
              <label>Owner / Contact Name</label>
              <input className="ent-input" name="name" value={formData.name} onChange={handleChange} required />
            </div>
          )}
          <div className="ent-field">
            <label>Business Email</label>
            <input className="ent-input" type="email" name="email" value={formData.email} onChange={handleChange} required />
          </div>
          <div className="ent-field">
            <label>Password {isLogin ? "" : "(min 8 chars)"}</label>
            <input className="ent-input" type="password" name="password" value={formData.password} onChange={handleChange} required />
          </div>

          {!isLogin && (
            <>
              <div className="ent-field">
                <label>Phone</label>
                <input className="ent-input" name="phone" value={formData.phone} onChange={handleChange} required />
              </div>
              <div className="ent-field">
                <label>Vendor Category</label>
                <select className="ent-select" name="vendorCategory" value={formData.vendorCategory} onChange={handleChange}>
                  {VENDOR_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="ent-field">
                <label>Business / Venue Name</label>
                <input className="ent-input" name="hallName" value={formData.hallName} onChange={handleChange} required />
              </div>
              <div className="ent-field">
                <label>City</label>
                <input className="ent-input" name="location" value={formData.location} onChange={handleChange} required />
              </div>
              <div className="ent-field">
                <label>Area / Locality</label>
                <input className="ent-input" name="area" value={formData.area} onChange={handleChange} required />
              </div>
              <div className="ent-field">
                <label>Max Capacity</label>
                <input className="ent-input" type="number" name="capacity" value={formData.capacity} onChange={handleChange} min={1} required />
              </div>
              <div className="ent-field">
                <label>Base Daily Price (INR)</label>
                <input className="ent-input" type="number" name="pricePerDay" value={formData.pricePerDay} onChange={handleChange} min={1} required />
              </div>
              <div className="ent-field">
                <label>Business Document / Trade License Ref</label>
                <input className="ent-input" name="documentRef" placeholder="e.g., LIC-TS-2026-091" value={formData.documentRef} onChange={handleChange} />
              </div>
            </>
          )}
        </div>

        <button type="submit" className="ent-btn ent-btn-primary" style={{ marginTop: 18, width: "100%" }} disabled={loading}>
          {loading ? "Processing..." : isLogin ? "Sign In to Vendor Portal" : "Submit Vendor Application"}
        </button>

        <div style={{ marginTop: 14, display: "flex", justifyContent: "space-between", fontSize: "0.88rem" }}>
          {isLogin ? (
            <Link to="/hall-owner-signup">New partner? Register your venue or service</Link>
          ) : (
            <Link to="/hall-owner-login">Already registered? Sign in here</Link>
          )}
          <Link to="/login">Customer / Staff Login</Link>
        </div>
      </form>
    </div>
  );
}