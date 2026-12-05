import React, { useState, useEffect, useCallback } from "react";
import axiosClient from "../../utils/axiosClient";
import { useAuth } from "../../context/AuthContext";

export default function OwnerDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [editHall, setEditHall] = useState(null);
  const [blockDateInput, setBlockDateInput] = useState("");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await axiosClient.get("/owner/dashboard");
      setData(res.data);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load vendor portal.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleSaveHall = async (e) => {
    e.preventDefault();
    try {
      await axiosClient.put(`/owner/hall/${editHall._id}`, {
        hallName: editHall.hallName,
        capacity: Number(editHall.capacity),
        pricePerDay: Number(editHall.pricePerDay),
        seasonalMultiplier: Number(editHall.seasonalMultiplier || 1),
        policies: editHall.policies,
        isAvailable: editHall.isAvailable,
      });
      setEditHall(null);
      setFeedback({ type: "success", text: "Venue details & seasonal pricing updated." });
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Update failed." });
    }
  };

  const handleToggleBlockDate = async (hallId) => {
    if (!blockDateInput) return;
    try {
      const res = await axiosClient.post(`/owner/hall/${hallId}/block-date`, { date: blockDateInput });
      setBlockDateInput("");
      setFeedback({
        type: "info",
        text: res.data.isBlocked ? `Date ${blockDateInput} blocked on hall calendar.` : `Date ${blockDateInput} unblocked.`,
      });
      await loadDashboard();
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Failed to update calendar." });
    }
  };

  if (loading) return <div className="ent-loading-screen"><div className="ent-spinner" /><p>Loading Vendor Portal...</p></div>;
  if (error) return <div className="ent-page"><div className="ent-alert ent-alert-error">{error}</div></div>;

  const { vendor, halls = [], bookings = [], metrics = {} } = data || {};

  return (
    <div className="ent-page">
      <div className="ent-page-header">
        <div>
          <h1>Vendor Portal — {vendor?.businessName || user?.name}</h1>
          <p>
            Category: <strong>{vendor?.category || "Function Hall"}</strong> · Verification:{" "}
            <span className={`ent-badge ${vendor?.verificationStatus === "Approved" ? "ent-badge-success" : "ent-badge-warning"}`}>
              {vendor?.verificationStatus || "Pending_Verification"}
            </span>
          </p>
        </div>
      </div>

      {feedback && <div className={`ent-alert ent-alert-${feedback.type}`}>{feedback.text}</div>}

      <div className="ent-grid-4">
        <div className="ent-kpi-card">
          <span className="ent-kpi-label">Total Bookings</span>
          <span className="ent-kpi-value">{metrics.totalBookings || 0}</span>
          <span className="ent-kpi-sub">{metrics.confirmedBookings || 0} Confirmed · {metrics.pendingRequests || 0} Pending</span>
        </div>
        <div className="ent-kpi-card">
          <span className="ent-kpi-label">Gross Revenue</span>
          <span className="ent-kpi-value">₹{Number(metrics.grossRevenue || 0).toLocaleString("en-IN")}</span>
          <span className="ent-kpi-sub">From confirmed events</span>
        </div>
        <div className="ent-kpi-card">
          <span className="ent-kpi-label">Platform Commission ({metrics.commissionRatePercent || 10}%)</span>
          <span className="ent-kpi-value">₹{Number(metrics.platformCommission || 0).toLocaleString("en-IN")}</span>
          <span className="ent-kpi-sub">Standard partner fee</span>
        </div>
        <div className="ent-kpi-card">
          <span className="ent-kpi-label">Net Payout Eligible</span>
          <span className="ent-kpi-value">₹{Number(metrics.netPayout || 0).toLocaleString("en-IN")}</span>
          <span className="ent-kpi-sub">★ {metrics.rating || 4.5} Partner Rating</span>
        </div>
      </div>

      <div className="ent-grid-2">
        <div className="ent-card">
          <h3 style={{ marginTop: 0 }}>Venue & Availability Calendar</h3>
          {halls.length === 0 ? (
            <p style={{ color: "var(--ent-text-muted)" }}>No physical hall linked to this vendor category.</p>
          ) : (
            halls.map((hall) => (
              <div key={hall._id} style={{ border: "1px solid var(--ent-border)", borderRadius: 10, padding: 14, marginBottom: 14 }}>
                {editHall?._id === hall._id ? (
                  <form onSubmit={handleSaveHall} style={{ display: "grid", gap: 10 }}>
                    <div className="ent-field">
                      <label>Hall Name</label>
                      <input className="ent-input" value={editHall.hallName} onChange={(e) => setEditHall({ ...editHall, hallName: e.target.value })} required />
                    </div>
                    <div className="ent-form-grid">
                      <div className="ent-field">
                        <label>Capacity</label>
                        <input className="ent-input" type="number" value={editHall.capacity} onChange={(e) => setEditHall({ ...editHall, capacity: e.target.value })} required />
                      </div>
                      <div className="ent-field">
                        <label>Base Price (INR)</label>
                        <input className="ent-input" type="number" value={editHall.pricePerDay} onChange={(e) => setEditHall({ ...editHall, pricePerDay: e.target.value })} required />
                      </div>
                      <div className="ent-field">
                        <label>Seasonal Pricing Multiplier</label>
                        <input className="ent-input" type="number" step="0.05" min="0.5" max="2.5" value={editHall.seasonalMultiplier || 1} onChange={(e) => setEditHall({ ...editHall, seasonalMultiplier: e.target.value })} />
                      </div>
                    </div>
                    <div className="ent-field">
                      <label>Hall Booking Policy</label>
                      <textarea className="ent-textarea" rows={2} value={editHall.policies || ""} onChange={(e) => setEditHall({ ...editHall, policies: e.target.value })} />
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button type="submit" className="ent-btn ent-btn-primary ent-btn-sm">Save Changes</button>
                      <button type="button" className="ent-btn ent-btn-secondary ent-btn-sm" onClick={() => setEditHall(null)}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <strong>{hall.hallName}</strong>
                      <button className="ent-btn ent-btn-secondary ent-btn-sm" onClick={() => setEditHall(hall)}>Edit Pricing & Info</button>
                    </div>
                    <p style={{ margin: "6px 0", fontSize: "0.88rem", color: "var(--ent-text-muted)" }}>
                      {hall.area}, {hall.location} · Capacity: {hall.capacity} · ₹{Number(hall.pricePerDay).toLocaleString("en-IN")} × {hall.seasonalMultiplier || 1}x
                    </p>
                    <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--ent-border)" }}>
                      <label style={{ fontSize: "0.82rem", fontWeight: 600, display: "block", marginBottom: 6 }}>
                        Block / Unblock Calendar Date
                      </label>
                      <div style={{ display: "flex", gap: 8 }}>
                        <input
                          className="ent-input"
                          type="date"
                          value={blockDateInput}
                          onChange={(e) => setBlockDateInput(e.target.value)}
                        />
                        <button type="button" className="ent-btn ent-btn-primary ent-btn-sm" onClick={() => handleToggleBlockDate(hall._id)}>
                          Toggle Block
                        </button>
                      </div>
                      {(hall.blockedDates || []).length > 0 && (
                        <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {hall.blockedDates.map((d) => (
                            <span key={d} className="ent-badge ent-badge-danger">Blocked: {d}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))
          )}
        </div>

        <div className="ent-card">
          <h3 style={{ marginTop: 0 }}>Assigned & Hall Bookings ({bookings.length})</h3>
          {bookings.length === 0 ? (
            <p style={{ color: "var(--ent-text-muted)" }}>No bookings received yet.</p>
          ) : (
            <div className="ent-table-wrap">
              <table className="ent-table">
                <thead>
                  <tr><th>Ref</th><th>Event & Customer</th><th>Date / Slot</th><th>Status</th><th>Amount</th></tr>
                </thead>
                <tbody>
                  {bookings.map((b) => (
                    <tr key={b._id}>
                      <td><strong>{b.referenceNumber}</strong></td>
                      <td>{b.eventType}<br /><span style={{ fontSize: "0.8rem", color: "var(--ent-text-muted)" }}>{b.customerName}</span></td>
                      <td>{b.date}<br /><span style={{ fontSize: "0.8rem", color: "var(--ent-text-muted)" }}>{b.timeSlot}</span></td>
                      <td><span className="ent-badge ent-badge-info">{b.status}</span></td>
                      <td>₹{Number(b.totalAmount).toLocaleString("en-IN")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}