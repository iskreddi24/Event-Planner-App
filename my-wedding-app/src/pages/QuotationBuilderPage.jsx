import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import axiosClient from "../utils/axiosClient";
import { useAuth } from "../context/AuthContext";
import StripePaymentPortal from "../components/BookingModule/StripePaymentPortal";

export default function QuotationBuilderPage() {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const [halls, setHalls] = useState([]);
  const [services, setServices] = useState([]);
  const [quotations, setQuotations] = useState([]);
  const [selectedServiceIds, setSelectedServiceIds] = useState([]);
  const [form, setForm] = useState({
    eventType: "Wedding",
    eventDate: new Date(Date.now() + 30 * 86400000).toISOString().split("T")[0],
    location: "Hyderabad",
    guestCount: 300,
    hallId: "",
    requirements: "",
  });
  const [feedback, setFeedback] = useState(null);
  const [convertedBooking, setConvertedBooking] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = async () => {
    try {
      const [hallsRes, svcRes] = await Promise.all([
        axiosClient.get("/booking/halls"),
        axiosClient.get("/booking/services"),
      ]);
      setHalls(Array.isArray(hallsRes.data) ? hallsRes.data : []);
      setServices(svcRes.data?.services || []);

      if (isAuthenticated) {
        const qRes = await axiosClient.get("/quotations");
        setQuotations(qRes.data?.quotations || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadData();
  }, [isAuthenticated]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      navigate("/login");
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await axiosClient.post("/quotations/request", {
        ...form,
        guestCount: Number(form.guestCount),
        selectedServiceIds,
      });
      setFeedback({ type: "success", text: `Quotation ${res.data.quotation.quoteNumber} generated! You can accept it directly or wait for a tailored revision.` });
      await loadData();
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Failed to submit quotation request." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespond = async (id, action) => {
    try {
      const res = await axiosClient.post(`/quotations/${id}/respond`, { action });
      if (action === "accept" && res.data?.booking) {
        setConvertedBooking(res.data.booking);
        setFeedback({ type: "success", text: `Quotation accepted and converted to Booking ${res.data.booking.referenceNumber}! Complete advance payment below.` });
      } else {
        setFeedback({ type: "info", text: `Quotation status updated (${action}).` });
      }
      await loadData();
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Action failed." });
    }
  };

  return (
    <div className="ent-page">
      <div className="ent-page-header">
        <div>
          <h1>Custom Event Quotation Builder</h1>
          <p>Configure your venue, decor, photography, and catering to receive a server-verified itemized quotation.</p>
        </div>
      </div>

      {feedback && <div className={`ent-alert ent-alert-${feedback.type}`}>{feedback.text}</div>}

      {convertedBooking && (
        <div style={{ marginBottom: 24 }}>
          <StripePaymentPortal
            bookingId={convertedBooking._id}
            amount={convertedBooking.advanceAmount || convertedBooking.totalAmount}
            paymentType="advance"
            onSuccess={() => {
              setConvertedBooking(null);
              setFeedback({ type: "success", text: "Advance payment verified! Booking confirmed in your dashboard." });
              loadData();
            }}
            onCancel={() => setConvertedBooking(null)}
          />
        </div>
      )}

      <div className="ent-grid-2">
        <form className="ent-card" onSubmit={handleSubmit}>
          <h3 style={{ marginTop: 0 }}>Build Your Event Package</h3>
          <div className="ent-form-grid">
            <div className="ent-field">
              <label>Event Type</label>
              <select className="ent-select" value={form.eventType} onChange={(e) => setForm({ ...form, eventType: e.target.value })}>
                <option value="Wedding">Wedding</option>
                <option value="Half Saree">Half Saree Function</option>
                <option value="Birthday Party">Birthday Party</option>
                <option value="Anniversary">Anniversary</option>
                <option value="Corporate Event">Corporate Event</option>
                <option value="Traditional Event">Traditional Event</option>
              </select>
            </div>
            <div className="ent-field">
              <label>Event Date</label>
              <input className="ent-input" type="date" value={form.eventDate} onChange={(e) => setForm({ ...form, eventDate: e.target.value })} required />
            </div>
            <div className="ent-field">
              <label>City</label>
              <select className="ent-select" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })}>
                <option value="Hyderabad">Hyderabad</option>
                <option value="Tirupati">Tirupati</option>
                <option value="Vijayawada">Vijayawada</option>
              </select>
            </div>
            <div className="ent-field">
              <label>Expected Guests</label>
              <input className="ent-input" type="number" min={20} value={form.guestCount} onChange={(e) => setForm({ ...form, guestCount: e.target.value })} required />
            </div>
          </div>

          <div className="ent-field" style={{ marginTop: 12 }}>
            <label>Preferred Function Hall (Optional)</label>
            <select className="ent-select" value={form.hallId} onChange={(e) => setForm({ ...form, hallId: e.target.value })}>
              <option value="">No venue selected / Own Venue</option>
              {halls.map((h) => (
                <option key={h._id} value={h._id}>
                  {h.hallName} ({h.location}) — ₹{Number(h.pricePerDay).toLocaleString("en-IN")}
                </option>
              ))}
            </select>
          </div>

          <div style={{ marginTop: 14 }}>
            <label style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--ent-text-muted)", display: "block", marginBottom: 8 }}>
              Select Services to Include
            </label>
            <div style={{ display: "grid", gap: 6 }}>
              {services.map((s) => (
                <label key={s._id} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.86rem", padding: "6px 8px", border: "1px solid var(--ent-border)", borderRadius: 6 }}>
                  <span>
                    <input
                      type="checkbox"
                      checked={selectedServiceIds.includes(s._id)}
                      onChange={() =>
                        setSelectedServiceIds((prev) => (prev.includes(s._id) ? prev.filter((x) => x !== s._id) : [...prev, s._id]))
                      }
                      style={{ marginRight: 8 }}
                    />
                    {s.category}: {s.title}
                  </span>
                  <span>₹{Number(s.basePrice).toLocaleString("en-IN")} {s.unit || ""}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="ent-field" style={{ marginTop: 12 }}>
            <label>Custom Requirements & Notes</label>
            <textarea
              className="ent-textarea"
              rows={3}
              value={form.requirements}
              onChange={(e) => setForm({ ...form, requirements: e.target.value })}
              placeholder="Describe stage theme, rituals, menu expectations, or VIP transport needs..."
            />
          </div>

          <button type="submit" className="ent-btn ent-btn-primary" style={{ marginTop: 14, width: "100%" }} disabled={submitting}>
            {submitting ? "Generating Quotation..." : "Generate Itemized Quotation"}
          </button>
        </form>

        <div className="ent-card">
          <h3 style={{ marginTop: 0 }}>My Quotations ({quotations.length})</h3>
          {!isAuthenticated ? (
            <p style={{ color: "var(--ent-text-muted)" }}>Sign in to view and manage your quotations.</p>
          ) : quotations.length === 0 ? (
            <p style={{ color: "var(--ent-text-muted)" }}>No quotations yet. Submit your event details on the left.</p>
          ) : (
            <div style={{ display: "grid", gap: 14 }}>
              {quotations.map((q) => (
                <div key={q._id} style={{ border: "1px solid var(--ent-border)", borderRadius: 10, padding: 14 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <strong>{q.quoteNumber} (v{q.version})</strong>
                    <span className={`ent-badge ${q.status === "Converted" || q.status === "Sent" ? "ent-badge-success" : "ent-badge-warning"}`}>
                      {q.status}
                    </span>
                  </div>
                  <p style={{ margin: "0 0 6px", fontSize: "0.86rem", color: "var(--ent-text-muted)" }}>
                    {q.eventType} · {q.eventDate} · {q.location} · {q.guestCount} Guests
                  </p>
                  <div style={{ fontSize: "0.88rem", marginBottom: 10 }}>
                    Total: <strong>₹{Number(q.grandTotal).toLocaleString("en-IN")}</strong> | Advance ({q.advancePercent}%):{" "}
                    <strong>₹{Number(q.advancePayment).toLocaleString("en-IN")}</strong>
                  </div>
                  {!["Converted", "Rejected"].includes(q.status) && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button className="ent-btn ent-btn-primary ent-btn-sm" onClick={() => handleRespond(q._id, "accept")}>
                        Accept & Convert to Booking
                      </button>
                      <button className="ent-btn ent-btn-secondary ent-btn-sm" onClick={() => handleRespond(q._id, "modify")}>
                        Request Revision
                      </button>
                      <button className="ent-btn ent-btn-danger ent-btn-sm" onClick={() => handleRespond(q._id, "reject")}>
                        Decline
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
