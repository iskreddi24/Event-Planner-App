import React from "react";
import { Outlet, Navigate, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import JueymLogo from "../assets/jueym-logo.png";

function AdminLayout() {
  const { user, isAuthenticated, isAdmin, isSuperAdmin, logout } = useAuth();

  if (!isAuthenticated) return <Navigate to="/login" replace />;

  if (!isAdmin) {
    return (
      <div className="ent-page" style={{ maxWidth: 560, textAlign: "center" }}>
        <div className="ent-card">
          <h1>Access Denied</h1>
          <p>Administrator privileges are required to access the JUEYM Enterprise Control Center.</p>
          <Link to="/dashboard" className="ent-btn ent-btn-primary">
            Return to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: "var(--ent-bg)" }}>
      <header
        className="no-print"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "12px 24px",
          background: "var(--ent-surface)",
          borderBottom: "1px solid var(--ent-border)",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Link to="/" style={{ display: "flex", alignItems: "center" }}>
            <img src={JueymLogo} alt="JUEYM Events" style={{ height: 34 }} />
          </Link>
          <strong>Enterprise Control Center</strong>
          <span className={`ent-badge ${isSuperAdmin ? "ent-badge-danger" : "ent-badge-info"}`}>
            {isSuperAdmin ? "Super Administrator" : "Administrator"}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Link to="/" className="ent-btn ent-btn-secondary ent-btn-sm">Public Site</Link>
          <Link to="/operations" className="ent-btn ent-btn-secondary ent-btn-sm">Operations</Link>
          <span style={{ fontSize: "0.88rem", color: "var(--ent-text-muted)" }}>{user?.name}</span>
          <button type="button" className="ent-btn ent-btn-danger ent-btn-sm" onClick={logout}>
            Logout
          </button>
        </div>
      </header>

      <Outlet />
    </div>
  );
}

export default AdminLayout;
