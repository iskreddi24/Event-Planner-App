import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import axiosClient from "../utils/axiosClient";
import { useAuth } from "../context/AuthContext";
import Toast from "../components/common/Toast";
import { useToast } from "../hooks/useToast";
import "../styles/Auth.css";

function SignUp() {
  const [formData, setFormData] = useState({ name: "", email: "", phone: "", password: "" });
  const [submitting, setSubmitting] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const { toast, showToast, hideToast } = useToast();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (formData.password.length < 8) {
      showToast("Password must be at least 8 characters.", "error");
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await axiosClient.post("/auth/register", formData);
      if (data?.token && data?.user) {
        login(data.user, data.token);
        showToast("Account created! Welcome to JUEYM Events.", "success");
        setTimeout(() => navigate("/dashboard"), 500);
      }
    } catch (error) {
      const msg = error.response?.data?.errors?.[0] || error.response?.data?.message || "Registration failed.";
      showToast(msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}
      <h1 className="auth-title">Create Your JUEYM Account</h1>
      <form className="auth-form" onSubmit={handleSubmit}>
        <label>Full Name</label>
        <input
          type="text"
          value={formData.name}
          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
          required
        />
        <label>Email Address</label>
        <input
          type="email"
          value={formData.email}
          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
          required
        />
        <label>Phone Number (Optional)</label>
        <input
          type="tel"
          value={formData.phone}
          onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
        />
        <label>Password (min 8 characters)</label>
        <input
          type="password"
          minLength={8}
          value={formData.password}
          onChange={(e) => setFormData({ ...formData, password: e.target.value })}
          required
        />
        <button type="submit" className="auth-btn" disabled={submitting}>
          {submitting ? "Creating Account..." : "Sign Up"}
        </button>
        <div className="auth-links">
          <Link to="/login" className="quick-link">Already have an account? Login</Link>
          <Link to="/hall-owner-signup" className="quick-link">Register as Vendor</Link>
        </div>
      </form>
    </div>
  );
}

export default SignUp;
