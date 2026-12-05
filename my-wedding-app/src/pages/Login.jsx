import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import axiosClient from "../utils/axiosClient";
import "../styles/Auth.css";
import Toast from "../components/common/Toast";
import { useToast } from "../hooks/useToast";

function Login() {
  const [formData, setFormData] = useState({ email: "", password: "" });
  const [claimMode, setClaimMode] = useState(false);
  const [claimData, setClaimData] = useState({ name: "", email: "", password: "" });
  const [submitting, setSubmitting] = useState(false);

  const { login, bootstrapStatus, refreshBootstrapStatus } = useAuth();
  const navigate = useNavigate();
  const { toast, showToast, hideToast } = useToast();

  const routeByRole = (role) => {
    if (role === "super_admin" || role === "admin") navigate("/admin");
    else if (role === "vendor" || role === "hallOwner") navigate("/owner/dashboard");
    else if (role === "event_manager") navigate("/operations");
    else navigate("/dashboard");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.email || !formData.password) {
      showToast("Please enter both email and password.", "error");
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await axiosClient.post("/auth/login", formData);
      if (data?.token && data?.user) {
        login(data.user, data.token);
        showToast("Signed in successfully!", "success");
        setTimeout(() => routeByRole(data.user.role), 400);
      } else {
        showToast("Invalid server response.", "error");
      }
    } catch (error) {
      const errMsg = error.response?.data?.message || "Invalid email or password.";
      showToast(errMsg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaimSuperAdmin = async (e) => {
    e.preventDefault();
    if (!claimData.name || !claimData.email || claimData.password.length < 8) {
      showToast("Name, valid email, and password (8+ characters) are required.", "error");
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await axiosClient.post("/auth/claim-super-admin", claimData);
      if (data?.token && data?.user) {
        login(data.user, data.token);
        await refreshBootstrapStatus();
        showToast("Super Administrator account initialized!", "success");
        setTimeout(() => navigate("/admin"), 400);
      }
    } catch (error) {
      showToast(error.response?.data?.message || "Failed to initialize Super Admin.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      {toast && <Toast message={toast.message} type={toast.type} onClose={hideToast} />}

      <h1 className="auth-title">{claimMode ? "Initialize Super Administrator" : "Sign In to JUEYM Events"}</h1>

      {bootstrapStatus?.requiresClaim && !claimMode && (
        <div
          className="ent-alert ent-alert-info"
          style={{ maxWidth: 420, margin: "0 auto 16px", textAlign: "center" }}
        >
          <strong>First-Run Platform Setup:</strong> No Super Administrator has been claimed yet.{" "}
          <button
            type="button"
            className="ent-btn ent-btn-primary ent-btn-sm"
            style={{ marginTop: 8 }}
            onClick={() => setClaimMode(true)}
          >
            Claim Super Admin Account
          </button>
        </div>
      )}

      {claimMode ? (
        <form className="auth-form" onSubmit={handleClaimSuperAdmin}>
          <p style={{ fontSize: "0.86rem", color: "#57534e", marginBottom: 12 }}>
            Set your initial Super Administrator credentials. This one-time setup locks automatically once claimed.
          </p>
          <label>Full Name</label>
          <input
            type="text"
            value={claimData.name}
            onChange={(e) => setClaimData({ ...claimData, name: e.target.value })}
            required
          />
          <label>Admin Email</label>
          <input
            type="email"
            value={claimData.email}
            onChange={(e) => setClaimData({ ...claimData, email: e.target.value })}
            required
          />
          <label>Strong Password (min 8 chars)</label>
          <input
            type="password"
            minLength={8}
            value={claimData.password}
            onChange={(e) => setClaimData({ ...claimData, password: e.target.value })}
            required
          />
          <button type="submit" className="auth-btn" disabled={submitting}>
            {submitting ? "Initializing..." : "Create Super Admin & Sign In"}
          </button>
          <button
            type="button"
            className="ent-btn ent-btn-secondary"
            style={{ width: "100%", marginTop: 8 }}
            onClick={() => setClaimMode(false)}
          >
            Back to Standard Login
          </button>
        </form>
      ) : (
        <form className="auth-form" onSubmit={handleSubmit}>
          <label>Email</label>
          <input
            type="email"
            name="email"
            value={formData.email}
            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            required
          />

          <label>Password</label>
          <input
            type="password"
            name="password"
            value={formData.password}
            onChange={(e) => setFormData({ ...formData, password: e.target.value })}
            required
          />

          <p className="auth-link-text" style={{ textAlign: "center" }}>
            <Link to="/forgot-password" className="quick-link">
              Forgot Password?
            </Link>
          </p>

          <button type="submit" className="auth-btn" disabled={submitting}>
            {submitting ? "Signing in..." : "Login"}
          </button>

          <div className="auth-links">
            <Link to="/" className="quick-link">Back to Home</Link>
            <Link to="/signup" className="quick-link">Create Customer Account</Link>
          </div>

          <p className="auth-link-text owner-switch-link">
            Are you a <strong>Vendor or Function Hall Owner</strong>?{" "}
            <Link to="/hall-owner-login">Vendor Portal Login</Link>
          </p>
        </form>
      )}
    </div>
  );
}

export default Login;
