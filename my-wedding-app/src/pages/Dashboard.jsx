import React, { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import axiosClient from "../utils/axiosClient";
import { useAuth } from "../context/AuthContext";
import StripePaymentPortal from "../components/BookingModule/StripePaymentPortal";

export default function Dashboard() {
  const { user, refreshProfile } = useAuth();
  const [tab, setTab] = useState("bookings");
  const [bookings, setBookings] = useState([]);
  const [quotations, setQuotations] = useState([]);
  const [payments, setPayments] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [orders, setOrders] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);

  const [payingBooking, setPayingBooking] = useState(null);
  const [activeInvoice, setActiveInvoice] = useState(null);
  const [ticketForm, setTicketForm] = useState({ subject: "", category: "Booking", priority: "Medium", message: "" });
  const [profileForm, setProfileForm] = useState({ name: user?.name || "", phone: user?.phone || "" });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [bRes, qRes, pRes, oRes, tRes, nRes] = await Promise.all([
        axiosClient.get("/booking/my-bookings"),
        axiosClient.get("/quotations"),
        axiosClient.get("/payments/my-history"),
        axiosClient.get("/orders/my-orders"),
        axiosClient.get("/crm/tickets"),
        axiosClient.get("/crm/notifications"),
      ]);
      setBookings(bRes.data?.bookings || []);
      setQuotations(qRes.data?.quotations || []);
      setPayments(pRes.data?.payments || []);
      setInvoices(pRes.data?.invoices || []);
      setRefunds(pRes.data?.refunds || []);
      setOrders(Array.isArray(oRes.data) ? oRes.data : []);
      setTickets(tRes.data?.tickets || []);
      setNotifications(nRes.data?.notifications || []);
    } catch (err) {
      console.error("Dashboard load error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCancelBooking = async (bookingId) => {
    try {
      const res = await axiosClient.post(`/booking/${bookingId}/cancel`, { reason: "Customer requested cancellation" });
      setFeedback({
        type: "info",
        text: res.data?.refund
          ? `Booking cancelled. Refund request ${res.data.refund.referenceNumber} (₹${res.data.refund.amount}) created.`
          : "Booking cancelled.",
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Cancellation failed." });
    }
  };

  const handleCreateTicket = async (e) => {
    e.preventDefault();
    try {
      await axiosClient.post("/crm/tickets", ticketForm);
      setTicketForm({ subject: "", category: "Booking", priority: "Medium", message: "" });
      setFeedback({ type: "success", text: "Support ticket created. Our support team will respond shortly." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: err.response?.data?.message || "Failed to create ticket." });
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    try {
      await axiosClient.put("/auth/profile", profileForm);
      await refreshProfile();
      setFeedback({ type: "success", text: "Profile updated." });
    } catch {
      setFeedback({ type: "error", text: "Failed to update profile." });
    }
  };

  const markAllRead = async () => {
    await axiosClient.put("/crm/notifications/read-all");
    await loadAll();
  };

  const totalSpent = payments.filter((p) => p.status === "Succeeded").reduce((s, p) => s + Number(p.amount || 0), 0);

  return (
    <div className="ent-page">
      <div className="ent-page-header">
        <div>
          <h1>Welcome back, {user?.name}</h1>
          <p>Track your event bookings, custom quotations, invoices, store orders, and support conversations.</p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link to="/bookings" className="ent-btn ent-btn-primary">New Event Booking</Link>
          <Link to="/quotations" className="ent-btn ent-btn-secondary">Custom Quote</Link>
          <Link to="/submit-review" className="ent-btn ent-btn-secondary">Write Review</Link>
        </div>
      </div>

      {feedback && <div className={`ent-alert ent-alert-${feedback.type}`}>{feedback.text}</div>}

      <div className="ent-grid-4">
        <div className="ent-kpi-card">
          <span className="ent-kpi-label">Active Bookings</span>
          <span className="ent-kpi-value">{bookings.length}</span>
          <span className="ent-kpi-sub">{bookings.filter((b) => b.status === "Confirmed").length} Confirmed</span>
        </div>
        <div className="ent-kpi-card">
          <span className="ent-kpi-label">Quotations</span>
          <span className="ent-kpi-value">{quotations.length}</span>
          <span className="ent-kpi-sub">Custom event packages</span>
        </div>
        <div className="ent-kpi-card">
          <span className="ent-kpi-label">Verified Payments</span>
          <span className="ent-kpi-value">₹{totalSpent.toLocaleString("en-IN")}</span>
          <span className="ent-kpi-sub">{invoices.length} Invoices available</span>
        </div>
        <div className="ent-kpi-card">
          <span className="ent-kpi-label">Store Orders</span>
          <span className="ent-kpi-value">{orders.length}</span>
          <span className="ent-kpi-sub">{user?.savedItems?.length || 0} Saved items</span>
        </div>
      </div>

      {payingBooking && (
        <div style={{ marginBottom: 24 }}>
          <StripePaymentPortal
            bookingId={payingBooking._id}
            amount={payingBooking.balanceAmount || payingBooking.advanceAmount}
            paymentType={payingBooking.paidAmount > 0 ? "balance" : "advance"}
            onSuccess={({ invoice }) => {
              setPayingBooking(null);
              if (invoice) setActiveInvoice(invoice);
              loadAll();
            }}
            onCancel={() => setPayingBooking(null)}
          />
        </div>
      )}

      {activeInvoice && (
        <div className="ent-modal-backdrop" onClick={() => setActiveInvoice(null)}>
          <div className="ent-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div>
                <h2 style={{ margin: 0 }}>{activeInvoice.company?.legalName || "JUEYM Events"}</h2>
                <p style={{ margin: "4px 0", fontSize: "0.86rem", color: "var(--ent-text-muted)" }}>
                  {activeInvoice.company?.address}
                </p>
              </div>
              <div style={{ textAlign: "right" }}>
                <strong>{activeInvoice.invoiceNumber}</strong>
                <div style={{ fontSize: "0.82rem", color: "var(--ent-text-muted)" }}>
                  {new Date(activeInvoice.issuedAt).toLocaleDateString()}
                </div>
              </div>
            </div>
            <hr style={{ border: "none", borderTop: "1px solid var(--ent-border)", margin: "14px 0" }} />
            <p style={{ fontSize: "0.9rem" }}>
              <strong>Billed To:</strong> {activeInvoice.customerName} ({activeInvoice.customerEmail})
              {activeInvoice.bookingRef && <> · <strong>Ref:</strong> {activeInvoice.bookingRef}</>}
            </p>
            <div className="ent-table-wrap" style={{ margin: "14px 0" }}>
              <table className="ent-table">
                <thead>
                  <tr><th>Description</th><th>Amount (INR)</th></tr>
                </thead>
                <tbody>
                  {(activeInvoice.items || []).map((i, idx) => (
                    <tr key={idx}><td>{i.description}</td><td>₹{Number(i.amount).toLocaleString("en-IN")}</td></tr>
                  ))}
                  {activeInvoice.taxAmount > 0 && (
                    <tr><td>{activeInvoice.company?.taxLabel || "Tax"} ({activeInvoice.taxRatePercent}%)</td><td>₹{Number(activeInvoice.taxAmount).toLocaleString("en-IN")}</td></tr>
                  )}
                  <tr><td><strong>Total Amount</strong></td><td><strong>₹{Number(activeInvoice.totalAmount).toLocaleString("en-IN")}</strong></td></tr>
                  <tr><td><strong>Paid ({activeInvoice.transactionRef})</strong></td><td><strong>₹{Number(activeInvoice.amountPaid).toLocaleString("en-IN")}</strong></td></tr>
                </tbody>
              </table>
            </div>
            <div style={{ display: "flex", gap: 10 }} className="no-print">
              <button className="ent-btn ent-btn-primary" onClick={() => window.print()}>Print / Save PDF</button>
              <button className="ent-btn ent-btn-secondary" onClick={() => setActiveInvoice(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      <div className="ent-tabs">
        {[
          ["bookings", `Bookings (${bookings.length})`],
          ["invoices", `Payments & Invoices (${invoices.length})`],
          ["orders", `Store Orders (${orders.length})`],
          ["support", `Support Tickets (${tickets.length})`],
          ["notifications", `Notifications (${notifications.filter((n) => !n.read).length})`],
          ["wishlist", `Saved (${user?.savedItems?.length || 0})`],
          ["profile", "Profile"],
        ].map(([key, label]) => (
          <button key={key} className={`ent-tab ${tab === key ? "active" : ""}`} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="ent-loading-screen"><div className="ent-spinner" /><p>Loading dashboard...</p></div>
      ) : tab === "bookings" ? (
        <div className="ent-card">
          {bookings.length === 0 ? (
            <p>No bookings yet. <Link to="/bookings">Book your first event</Link>.</p>
          ) : (
            <div className="ent-table-wrap">
              <table className="ent-table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Event & Venue</th>
                    <th>Date & Slot</th>
                    <th>Status</th>
                    <th>Financials</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {bookings.map((b) => (
                    <tr key={b._id}>
                      <td><strong>{b.referenceNumber}</strong></td>
                      <td>{b.eventType}<br /><span style={{ color: "var(--ent-text-muted)", fontSize: "0.82rem" }}>{b.hallName} ({b.location})</span></td>
                      <td>{b.date}<br /><span style={{ fontSize: "0.82rem", color: "var(--ent-text-muted)" }}>{b.timeSlot}</span></td>
                      <td>
                        <span className={`ent-badge ${b.status === "Confirmed" || b.status === "Completed" ? "ent-badge-success" : b.status.includes("Cancel") || b.status.includes("Refund") ? "ent-badge-danger" : "ent-badge-warning"}`}>
                          {b.status}
                        </span>
                      </td>
                      <td>
                        Total: ₹{Number(b.totalAmount).toLocaleString("en-IN")}<br />
                        Paid: ₹{Number(b.paidAmount || 0).toLocaleString("en-IN")} · Bal: ₹{Number(b.balanceAmount || 0).toLocaleString("en-IN")}
                      </td>
                      <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {b.balanceAmount > 0 && !["Cancelled", "Refunded", "Completed"].includes(b.status) && (
                          <button className="ent-btn ent-btn-primary ent-btn-sm" onClick={() => setPayingBooking(b)}>
                            {b.paidAmount > 0 ? "Pay Balance" : "Pay Advance"}
                          </button>
                        )}
                        {!["Cancelled", "Refunded", "Completed"].includes(b.status) && (
                          <button className="ent-btn ent-btn-danger ent-btn-sm" onClick={() => handleCancelBooking(b._id)}>
                            Cancel
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === "invoices" ? (
        <div className="ent-card">
          <h3 style={{ marginTop: 0 }}>Invoices & Refunds</h3>
          {invoices.length === 0 ? (
            <p>No invoices generated yet.</p>
          ) : (
            <div className="ent-table-wrap">
              <table className="ent-table">
                <thead>
                  <tr><th>Invoice #</th><th>Reference</th><th>Date</th><th>Amount Paid</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv._id}>
                      <td><strong>{inv.invoiceNumber}</strong></td>
                      <td>{inv.bookingRef || inv.orderRef || inv.transactionRef}</td>
                      <td>{new Date(inv.issuedAt).toLocaleDateString()}</td>
                      <td>₹{Number(inv.amountPaid).toLocaleString("en-IN")}</td>
                      <td>
                        <button className="ent-btn ent-btn-secondary ent-btn-sm" onClick={() => setActiveInvoice(inv)}>
                          View / Download PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {refunds.length > 0 && (
            <div style={{ marginTop: 20 }}>
              <h4>Refund Requests</h4>
              {refunds.map((r) => (
                <div key={r._id} style={{ padding: 10, border: "1px solid var(--ent-border)", borderRadius: 8, marginBottom: 8 }}>
                  <strong>{r.referenceNumber}</strong> — ₹{Number(r.amount).toLocaleString("en-IN")} · Status:{" "}
                  <span className="ent-badge ent-badge-info">{r.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === "orders" ? (
        <div className="ent-card">
          {orders.length === 0 ? (
            <p>No store orders yet. <Link to="/store">Visit Event Store</Link>.</p>
          ) : (
            <div className="ent-table-wrap">
              <table className="ent-table">
                <thead>
                  <tr><th>Order #</th><th>Items</th><th>Total</th><th>Order Status</th><th>Payment</th></tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o._id}>
                      <td><strong>{o.orderNumber}</strong></td>
                      <td>{(o.items || []).map((i) => `${i.name} ×${i.quantity || 1}`).join(", ")}</td>
                      <td>₹{Number(o.totalAmount).toLocaleString("en-IN")}</td>
                      <td><span className="ent-badge ent-badge-info">{o.orderStatus}</span></td>
                      <td><span className="ent-badge ent-badge-success">{o.paymentStatus}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === "support" ? (
        <div className="ent-grid-2">
          <form className="ent-card" onSubmit={handleCreateTicket}>
            <h3 style={{ marginTop: 0 }}>Open Support Ticket</h3>
            <div className="ent-field" style={{ marginBottom: 10 }}>
              <label>Subject</label>
              <input className="ent-input" value={ticketForm.subject} onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })} required />
            </div>
            <div className="ent-form-grid" style={{ marginBottom: 10 }}>
              <div className="ent-field">
                <label>Category</label>
                <select className="ent-select" value={ticketForm.category} onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value })}>
                  <option value="Booking">Booking</option>
                  <option value="Payment">Payment / Refund</option>
                  <option value="Store">Event Store Order</option>
                  <option value="General">General</option>
                </select>
              </div>
              <div className="ent-field">
                <label>Priority</label>
                <select className="ent-select" value={ticketForm.priority} onChange={(e) => setTicketForm({ ...ticketForm, priority: e.target.value })}>
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                </select>
              </div>
            </div>
            <div className="ent-field" style={{ marginBottom: 12 }}>
              <label>Message</label>
              <textarea className="ent-textarea" rows={3} value={ticketForm.message} onChange={(e) => setTicketForm({ ...ticketForm, message: e.target.value })} required />
            </div>
            <button type="submit" className="ent-btn ent-btn-primary">Submit Ticket</button>
          </form>

          <div className="ent-card">
            <h3 style={{ marginTop: 0 }}>My Tickets</h3>
            {tickets.length === 0 ? (
              <p style={{ color: "var(--ent-text-muted)" }}>No support tickets opened.</p>
            ) : (
              tickets.map((t) => (
                <div key={t._id} style={{ border: "1px solid var(--ent-border)", borderRadius: 8, padding: 12, marginBottom: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <strong>{t.ticketNumber}: {t.subject}</strong>
                    <span className="ent-badge ent-badge-info">{t.status}</span>
                  </div>
                  {(t.replies || []).map((r, i) => (
                    <p key={i} style={{ margin: "6px 0 0", fontSize: "0.85rem", color: "var(--ent-text-muted)" }}>
                      <strong>{r.authorName}:</strong> {r.text}
                    </p>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === "notifications" ? (
        <div className="ent-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Notification Center</h3>
            <button className="ent-btn ent-btn-secondary ent-btn-sm" onClick={markAllRead}>Mark All Read</button>
          </div>
          {notifications.length === 0 ? (
            <p>No notifications yet.</p>
          ) : (
            notifications.map((n) => (
              <div key={n._id} style={{ padding: 12, borderBottom: "1px solid var(--ent-border)", opacity: n.read ? 0.7 : 1 }}>
                <strong>{n.title}</strong> {!n.read && <span className="ent-badge ent-badge-info">New</span>}
                <p style={{ margin: "4px 0 0", fontSize: "0.88rem", color: "var(--ent-text-muted)" }}>{n.message}</p>
              </div>
            ))
          )}
        </div>
      ) : tab === "wishlist" ? (
        <div className="ent-card">
          <h3 style={{ marginTop: 0 }}>Saved Venues & Services</h3>
          {(user?.savedItems || []).length === 0 ? (
            <p>No saved items yet. <Link to="/discover">Explore venues</Link>.</p>
          ) : (
            <div className="ent-grid-3">
              {user.savedItems.map((item, idx) => (
                <div key={idx} style={{ border: "1px solid var(--ent-border)", borderRadius: 10, padding: 14 }}>
                  <strong>{item.title}</strong>
                  <p style={{ margin: "6px 0", color: "var(--ent-text-muted)" }}>₹{Number(item.price).toLocaleString("en-IN")}</p>
                  <Link to="/bookings" className="ent-btn ent-btn-primary ent-btn-sm">Book Now</Link>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <form className="ent-card" style={{ maxWidth: 520 }} onSubmit={handleSaveProfile}>
          <h3 style={{ marginTop: 0 }}>Personal Profile</h3>
          <div className="ent-field" style={{ marginBottom: 12 }}>
            <label>Full Name</label>
            <input className="ent-input" value={profileForm.name} onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })} required />
          </div>
          <div className="ent-field" style={{ marginBottom: 12 }}>
            <label>Email</label>
            <input className="ent-input" value={user?.email || ""} disabled />
          </div>
          <div className="ent-field" style={{ marginBottom: 14 }}>
            <label>Phone</label>
            <input className="ent-input" value={profileForm.phone} onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })} />
          </div>
          <button type="submit" className="ent-btn ent-btn-primary">Save Profile</button>
        </form>
      )}
    </div>
  );
}
