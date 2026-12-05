import React, { useState, useEffect, useCallback } from "react";
import axiosClient from "../utils/axiosClient";
import { useAuth } from "../context/AuthContext";
import { socket } from "../utils/socket";

const ADMIN_TABS = [
  { id: "overview", label: "Overview & Analytics" },
  { id: "bookings", label: "Bookings" },
  { id: "quotations", label: "Quotations" },
  { id: "vendors", label: "Vendors & Halls" },
  { id: "store", label: "Store & Inventory" },
  { id: "orders", label: "Orders" },
  { id: "finance", label: "Payments & Refunds" },
  { id: "crm", label: "CRM Leads & Support" },
  { id: "coupons", label: "Promotions & Coupons" },
  { id: "users", label: "Users & Staff RBAC" },
  { id: "audit", label: "Audit Logs" },
  { id: "settings", label: "Platform Settings" },
];

export default function AdminDashboard() {
  const { isSuperAdmin } = useAuth();
  const [section, setSection] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(null);

  const [overview, setOverview] = useState({ kpis: {}, analytics: {} });
  const [bookings, setBookings] = useState([]);
  const [quotations, setQuotations] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [orders, setOrders] = useState([]);
  const [finance, setFinance] = useState({ payments: [], refunds: [], invoices: [] });
  const [leads, setLeads] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [coupons, setCoupons] = useState([]);
  const [users, setUsers] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [settings, setSettings] = useState(null);

  // Forms
  const [newProduct, setNewProduct] = useState({ name: "", price: "", stock: "25", category: "", description: "", sku: "" });
  const [newCoupon, setNewCoupon] = useState({ code: "", description: "", discountType: "percent", discountValue: "10", minOrderAmount: "1000" });
  const [newStaff, setNewStaff] = useState({ name: "", email: "", password: "", role: "event_manager" });
  const [ticketReply, setTicketReply] = useState({});
  const [quoteDiscount, setQuoteDiscount] = useState({});

  const notify = (type, text) => {
    setMsg({ type, text });
    setTimeout(() => setMsg(null), 4000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, bk, qt, vn, pr, ct, od, fn, ld, tk, cp, us, au, st] = await Promise.all([
        axiosClient.get("/admin/overview"),
        axiosClient.get("/booking/all"),
        axiosClient.get("/quotations"),
        axiosClient.get("/admin/vendors"),
        axiosClient.get("/store/products?includeInactive=true"),
        axiosClient.get("/store/categories"),
        axiosClient.get("/orders/all"),
        axiosClient.get("/payments/all"),
        axiosClient.get("/crm/leads"),
        axiosClient.get("/crm/tickets"),
        axiosClient.get("/admin/coupons"),
        axiosClient.get("/admin/users"),
        axiosClient.get("/admin/audit-logs"),
        axiosClient.get("/admin/settings"),
      ]);

      setOverview(ov.data || { kpis: {}, analytics: {} });
      setBookings(bk.data?.bookings || []);
      setQuotations(qt.data?.quotations || []);
      setVendors(vn.data?.vendors || []);
      setProducts(pr.data?.items || []);
      setCategories(Array.isArray(ct.data) ? ct.data : []);
      setOrders(od.data?.orders || []);
      setFinance(fn.data || { payments: [], refunds: [], invoices: [] });
      setLeads(ld.data?.leads || []);
      setTickets(tk.data?.tickets || []);
      setCoupons(cp.data?.coupons || []);
      setUsers(us.data?.users || []);
      setAuditLogs(au.data?.logs || []);
      setSettings(st.data?.settings || null);
    } catch (err) {
      notify("error", err.response?.data?.message || "Failed to load admin data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const onLiveEvent = () => loadAll();
    socket.on("booking:updated", onLiveEvent);
    socket.on("payment:verified", onLiveEvent);
    return () => {
      socket.off("booking:updated", onLiveEvent);
      socket.off("payment:verified", onLiveEvent);
    };
  }, [loadAll]);

  const updateBookingStatus = async (id, status, assignedEventManagerId) => {
    try {
      await axiosClient.put(`/booking/${id}/status`, { status, assignedEventManagerId });
      notify("success", "Booking updated.");
      loadAll();
    } catch (err) {
      notify("error", err.response?.data?.message || "Update failed.");
    }
  };

  const sendQuotation = async (q) => {
    try {
      const discount = Number(quoteDiscount[q._id] || 0);
      await axiosClient.put(`/quotations/${q._id}/prepare`, {
        components: q.components,
        discount,
        note: "Reviewed and finalized by JUEYM Admin",
      });
      notify("success", `Quotation ${q.quoteNumber} sent to customer.`);
      loadAll();
    } catch (err) {
      notify("error", err.response?.data?.message || "Failed to send quotation.");
    }
  };

  const verifyVendor = async (id, verificationStatus) => {
    await axiosClient.put(`/admin/vendors/${id}/verify`, { verificationStatus });
    notify("success", `Vendor marked ${verificationStatus}.`);
    loadAll();
  };

  const handleAddProduct = async (e) => {
    e.preventDefault();
    try {
      await axiosClient.post("/store/products", {
        ...newProduct,
        price: Number(newProduct.price),
        stock: Number(newProduct.stock),
      });
      setNewProduct({ name: "", price: "", stock: "25", category: "", description: "", sku: "" });
      notify("success", "Product added to Event Store.");
      loadAll();
    } catch (err) {
      notify("error", err.response?.data?.message || "Failed to add product.");
    }
  };

  const adjustStock = async (p, delta) => {
    await axiosClient.put(`/store/products/${p._id}`, {
      stock: Math.max(0, Number(p.stock) + delta),
      stockReason: delta > 0 ? "Restock" : "Manual reduction",
    });
    loadAll();
  };

  const handleOrderStatus = async (id, orderStatus) => {
    await axiosClient.put(`/orders/${id}/status`, { orderStatus });
    notify("success", `Order updated to ${orderStatus}.`);
    loadAll();
  };

  const handleRefundAction = async (id, status) => {
    await axiosClient.put(`/payments/refunds/${id}/process`, { status });
    notify("success", `Refund marked ${status}.`);
    loadAll();
  };

  const handleLeadStage = async (id, stage) => {
    await axiosClient.put(`/crm/leads/${id}`, { stage });
    loadAll();
  };

  const handleReplyTicket = async (id, status) => {
    const text = ticketReply[id] || "";
    await axiosClient.post(`/crm/tickets/${id}/reply`, { text, status });
    setTicketReply((prev) => ({ ...prev, [id]: "" }));
    notify("success", "Ticket updated.");
    loadAll();
  };

  const handleAddCoupon = async (e) => {
    e.preventDefault();
    try {
      await axiosClient.post("/admin/coupons", {
        ...newCoupon,
        discountValue: Number(newCoupon.discountValue),
        minOrderAmount: Number(newCoupon.minOrderAmount),
      });
      setNewCoupon({ code: "", description: "", discountType: "percent", discountValue: "10", minOrderAmount: "1000" });
      notify("success", "Promotional coupon created.");
      loadAll();
    } catch (err) {
      notify("error", err.response?.data?.message || "Coupon creation failed.");
    }
  };

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    try {
      await axiosClient.post("/admin/staff", newStaff);
      setNewStaff({ name: "", email: "", password: "", role: "event_manager" });
      notify("success", "Staff account created.");
      loadAll();
    } catch (err) {
      notify("error", err.response?.data?.message || "Failed to create staff account.");
    }
  };

  const handleToggleUserStatus = async (u) => {
    const next = u.status === "suspended" ? "active" : "suspended";
    try {
      await axiosClient.put(`/admin/users/${u._id}/status`, { status: next });
      notify("info", `Account status changed to ${next}.`);
      loadAll();
    } catch (err) {
      notify("error", err.response?.data?.message || "Action not permitted.");
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      await axiosClient.put("/admin/settings", settings);
      notify("success", "Platform settings saved.");
      loadAll();
    } catch (err) {
      notify("error", err.response?.data?.message || "Only Super Administrators can update settings.");
    }
  };

  const handleExportCsv = async () => {
    try {
      const res = await axiosClient.get("/admin/export/bookings.csv", { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = "jueym-bookings-report.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      notify("error", "CSV export failed.");
    }
  };

  const k = overview.kpis || {};
  const an = overview.analytics || {};
  const managers = users.filter((u) => u.role === "event_manager" || u.role === "admin" || u.role === "super_admin");

  return (
    <div className="ent-shell">
      <aside className="ent-sidebar no-print">
        <div className="ent-sidebar-title">Administration</div>
        {ADMIN_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`ent-sidebar-btn ${section === t.id ? "active" : ""}`}
            onClick={() => setSection(t.id)}
          >
            {t.label}
          </button>
        ))}
      </aside>

      <main className="ent-shell-main">
        {msg && <div className={`ent-alert ent-alert-${msg.type}`}>{msg.text}</div>}

        {loading ? (
          <div className="ent-loading-screen"><div className="ent-spinner" /><p>Loading live enterprise metrics...</p></div>
        ) : section === "overview" ? (
          <>
            <div className="ent-page-header">
              <div>
                <h1>Executive Overview & Real-Time Analytics</h1>
                <p>All figures are aggregated directly from verified platform records.</p>
              </div>
              <div style={{ display: "flex", gap: 8 }} className="no-print">
                <button className="ent-btn ent-btn-secondary ent-btn-sm" onClick={handleExportCsv}>Export Bookings CSV</button>
                <button className="ent-btn ent-btn-secondary ent-btn-sm" onClick={() => window.print()}>Print Report</button>
              </div>
            </div>

            <div className="ent-grid-4">
              <div className="ent-kpi-card">
                <span className="ent-kpi-label">Total Revenue</span>
                <span className="ent-kpi-value">₹{Number(k.totalRevenue || 0).toLocaleString("en-IN")}</span>
                <span className="ent-kpi-sub">Bookings ₹{Number(k.bookingRevenue || 0).toLocaleString("en-IN")} · Store ₹{Number(k.storeRevenue || 0).toLocaleString("en-IN")}</span>
              </div>
              <div className="ent-kpi-card">
                <span className="ent-kpi-label">Net Profit</span>
                <span className="ent-kpi-value">₹{Number(k.netProfit || 0).toLocaleString("en-IN")}</span>
                <span className="ent-kpi-sub">Expenses ₹{Number(k.totalExpenses || 0).toLocaleString("en-IN")} · Refunds ₹{Number(k.totalRefunds || 0).toLocaleString("en-IN")}</span>
              </div>
              <div className="ent-kpi-card">
                <span className="ent-kpi-label">Bookings & Events</span>
                <span className="ent-kpi-value">{k.totalBookings || 0}</span>
                <span className="ent-kpi-sub">{k.confirmedBookings || 0} Confirmed · {k.upcomingEvents || 0} Upcoming</span>
              </div>
              <div className="ent-kpi-card">
                <span className="ent-kpi-label">Outstanding Balances</span>
                <span className="ent-kpi-value">₹{Number(k.outstandingPayments || 0).toLocaleString("en-IN")}</span>
                <span className="ent-kpi-sub">Commission Est: ₹{Number(k.vendorCommissions || 0).toLocaleString("en-IN")}</span>
              </div>
              <div className="ent-kpi-card">
                <span className="ent-kpi-label">Customers</span>
                <span className="ent-kpi-value">{k.totalCustomers || 0}</span>
                <span className="ent-kpi-sub">{k.totalOrders || 0} Marketplace Orders</span>
              </div>
              <div className="ent-kpi-card">
                <span className="ent-kpi-label">Vendors</span>
                <span className="ent-kpi-value">{k.totalVendors || 0}</span>
                <span className="ent-kpi-sub">{k.pendingVendorApprovals || 0} Pending Approval</span>
              </div>
              <div className="ent-kpi-card">
                <span className="ent-kpi-label">CRM Leads</span>
                <span className="ent-kpi-value">{k.totalLeads || 0}</span>
                <span className="ent-kpi-sub">Conversion: {an.leadConversionRate || 0}%</span>
              </div>
              <div className="ent-kpi-card">
                <span className="ent-kpi-label">Open Support Tickets</span>
                <span className="ent-kpi-value">{k.openTickets || 0}</span>
                <span className="ent-kpi-sub">Active customer conversations</span>
              </div>
            </div>

            <div className="ent-grid-2">
              <div className="ent-card">
                <h3 style={{ marginTop: 0 }}>Revenue by Event Category</h3>
                {Object.keys(an.revenueByCategory || {}).length === 0 ? (
                  <p style={{ color: "var(--ent-text-muted)" }}>No settled booking revenue recorded yet.</p>
                ) : (
                  Object.entries(an.revenueByCategory).map(([cat, amt]) => {
                    const pct = k.bookingRevenue > 0 ? Math.min(100, Math.round((amt / k.bookingRevenue) * 100)) : 0;
                    return (
                      <div key={cat} style={{ marginBottom: 12 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.86rem", marginBottom: 4 }}>
                          <span>{cat}</span><strong>₹{Number(amt).toLocaleString("en-IN")} ({pct}%)</strong>
                        </div>
                        <div className="ent-bar-track"><div className="ent-bar-fill" style={{ width: `${pct}%` }} /></div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="ent-card">
                <h3 style={{ marginTop: 0 }}>Revenue by Location</h3>
                {Object.keys(an.revenueByLocation || {}).length === 0 ? (
                  <p style={{ color: "var(--ent-text-muted)" }}>No location revenue recorded yet.</p>
                ) : (
                  Object.entries(an.revenueByLocation).map(([loc, amt]) => {
                    const pct = k.bookingRevenue > 0 ? Math.min(100, Math.round((amt / k.bookingRevenue) * 100)) : 0;
                    return (
                      <div key={loc} style={{ marginBottom: 12 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.86rem", marginBottom: 4 }}>
                          <span>{loc}</span><strong>₹{Number(amt).toLocaleString("en-IN")} ({pct}%)</strong>
                        </div>
                        <div className="ent-bar-track"><div className="ent-bar-fill" style={{ width: `${pct}%` }} /></div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>
        ) : section === "bookings" ? (
          <div className="ent-card">
            <h2 style={{ marginTop: 0 }}>Booking Management ({bookings.length})</h2>
            <div className="ent-table-wrap">
              <table className="ent-table">
                <thead>
                  <tr><th>Ref</th><th>Customer</th><th>Event & Venue</th><th>Date</th><th>Total / Paid</th><th>Status</th><th>Assign Manager</th></tr>
                </thead>
                <tbody>
                  {bookings.map((b) => (
                    <tr key={b._id}>
                      <td><strong>{b.referenceNumber}</strong></td>
                      <td>{b.customerName}<br /><span style={{ fontSize: "0.78rem", color: "var(--ent-text-muted)" }}>{b.customerEmail}</span></td>
                      <td>{b.eventType} · {b.hallName}</td>
                      <td>{b.date}<br /><span style={{ fontSize: "0.78rem" }}>{b.timeSlot}</span></td>
                      <td>₹{Number(b.totalAmount).toLocaleString("en-IN")} / ₹{Number(b.paidAmount || 0).toLocaleString("en-IN")}</td>
                      <td>
                        <select className="ent-select" value={b.status} onChange={(e) => updateBookingStatus(b._id, e.target.value, b.assignedEventManagerId)}>
                          {["Pending_Approval", "Awaiting_Payment", "Confirmed", "In_Progress", "Completed", "Cancelled", "Refund_Pending", "Refunded"].map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select className="ent-select" value={b.assignedEventManagerId || ""} onChange={(e) => updateBookingStatus(b._id, b.status, e.target.value || null)}>
                          <option value="">Unassigned</option>
                          {managers.map((m) => <option key={m._id} value={m._id}>{m.name} ({m.role})</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : section === "quotations" ? (
          <div className="ent-card">
            <h2 style={{ marginTop: 0 }}>Quotation Management ({quotations.length})</h2>
            <div className="ent-table-wrap">
              <table className="ent-table">
                <thead>
                  <tr><th>Quote #</th><th>Customer</th><th>Event</th><th>Total</th><th>Status</th><th>Discount & Send</th></tr>
                </thead>
                <tbody>
                  {quotations.map((q) => (
                    <tr key={q._id}>
                      <td><strong>{q.quoteNumber}</strong> (v{q.version})</td>
                      <td>{q.customerName}</td>
                      <td>{q.eventType} · {q.eventDate} · {q.location}</td>
                      <td>₹{Number(q.grandTotal).toLocaleString("en-IN")}</td>
                      <td><span className="ent-badge ent-badge-info">{q.status}</span></td>
                      <td style={{ display: "flex", gap: 6 }}>
                        <input
                          className="ent-input"
                          style={{ width: 90 }}
                          type="number"
                          placeholder="Disc ₹"
                          value={quoteDiscount[q._id] || ""}
                          onChange={(e) => setQuoteDiscount({ ...quoteDiscount, [q._id]: e.target.value })}
                        />
                        <button className="ent-btn ent-btn-primary ent-btn-sm" onClick={() => sendQuotation(q)}>
                          Send Revised Quote
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : section === "vendors" ? (
          <div className="ent-card">
            <h2 style={{ marginTop: 0 }}>Vendor & Hall Verification ({vendors.length})</h2>
            <div className="ent-table-wrap">
              <table className="ent-table">
                <thead>
                  <tr><th>Business</th><th>Owner</th><th>Category</th><th>Location</th><th>Status</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {vendors.map((v) => (
                    <tr key={v._id}>
                      <td><strong>{v.businessName}</strong></td>
                      <td>{v.ownerName}<br /><span style={{ fontSize: "0.8rem", color: "var(--ent-text-muted)" }}>{v.email}</span></td>
                      <td>{v.category}</td>
                      <td>{v.area}, {v.location}</td>
                      <td><span className={`ent-badge ${v.verificationStatus === "Approved" ? "ent-badge-success" : "ent-badge-warning"}`}>{v.verificationStatus}</span></td>
                      <td style={{ display: "flex", gap: 6 }}>
                        <button className="ent-btn ent-btn-primary ent-btn-sm" onClick={() => verifyVendor(v._id, "Approved")}>Approve</button>
                        <button className="ent-btn ent-btn-danger ent-btn-sm" onClick={() => verifyVendor(v._id, "Rejected")}>Reject</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : section === "store" ? (
          <div className="ent-grid-2">
            <form className="ent-card" onSubmit={handleAddProduct}>
              <h3 style={{ marginTop: 0 }}>Add Store Product</h3>
              <div className="ent-form-grid">
                <div className="ent-field"><label>Name</label><input className="ent-input" value={newProduct.name} onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })} required /></div>
                <div className="ent-field"><label>SKU</label><input className="ent-input" value={newProduct.sku} onChange={(e) => setNewProduct({ ...newProduct, sku: e.target.value })} placeholder="Auto if empty" /></div>
                <div className="ent-field"><label>Price (INR)</label><input className="ent-input" type="number" value={newProduct.price} onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })} required /></div>
                <div className="ent-field"><label>Initial Stock</label><input className="ent-input" type="number" value={newProduct.stock} onChange={(e) => setNewProduct({ ...newProduct, stock: e.target.value })} required /></div>
                <div className="ent-field">
                  <label>Category</label>
                  <select className="ent-select" value={newProduct.category} onChange={(e) => setNewProduct({ ...newProduct, category: e.target.value })}>
                    <option value="">Select Category</option>
                    {categories.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="ent-field" style={{ marginTop: 10 }}>
                <label>Description</label>
                <textarea className="ent-textarea" rows={2} value={newProduct.description} onChange={(e) => setNewProduct({ ...newProduct, description: e.target.value })} />
              </div>
              <button type="submit" className="ent-btn ent-btn-primary" style={{ marginTop: 12 }}>Create Product</button>
            </form>

            <div className="ent-card">
              <h3 style={{ marginTop: 0 }}>Inventory & Low-Stock Monitor ({products.length})</h3>
              <div className="ent-table-wrap">
                <table className="ent-table">
                  <thead><tr><th>Product</th><th>Price</th><th>Stock</th><th>Adjust</th></tr></thead>
                  <tbody>
                    {products.map((p) => (
                      <tr key={p._id}>
                        <td><strong>{p.name}</strong><br /><span style={{ fontSize: "0.75rem", color: "var(--ent-text-muted)" }}>{p.sku}</span></td>
                        <td>₹{Number(p.price).toLocaleString("en-IN")}</td>
                        <td>
                          <span className={`ent-badge ${p.isLowStock ? "ent-badge-danger" : "ent-badge-success"}`}>{p.stock}</span>
                        </td>
                        <td style={{ display: "flex", gap: 4 }}>
                          <button className="ent-btn ent-btn-secondary ent-btn-sm" onClick={() => adjustStock(p, 10)}>+10</button>
                          <button className="ent-btn ent-btn-secondary ent-btn-sm" onClick={() => adjustStock(p, -5)}>-5</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : section === "orders" ? (
          <div className="ent-card">
            <h2 style={{ marginTop: 0 }}>Store Order Management ({orders.length})</h2>
            <div className="ent-table-wrap">
              <table className="ent-table">
                <thead><tr><th>Order #</th><th>Customer</th><th>Total</th><th>Payment</th><th>Fulfillment Status</th></tr></thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o._id}>
                      <td><strong>{o.orderNumber}</strong></td>
                      <td>{o.customerName}</td>
                      <td>₹{Number(o.totalAmount).toLocaleString("en-IN")}</td>
                      <td><span className="ent-badge ent-badge-success">{o.paymentStatus}</span></td>
                      <td>
                        <select className="ent-select" value={o.orderStatus} onChange={(e) => handleOrderStatus(o._id, e.target.value)}>
                          {["Awaiting_Payment", "Confirmed", "Packed", "Shipped", "Delivered", "Return_Requested", "Refunded"].map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : section === "finance" ? (
          <div className="ent-grid-2">
            <div className="ent-card">
              <h3 style={{ marginTop: 0 }}>Payment Ledger ({finance.payments.length})</h3>
              <div className="ent-table-wrap">
                <table className="ent-table">
                  <thead><tr><th>Tx Ref</th><th>Customer</th><th>Amount</th><th>Status</th></tr></thead>
                  <tbody>
                    {finance.payments.map((p) => (
                      <tr key={p._id}>
                        <td><strong>{p.transactionRef}</strong></td>
                        <td>{p.customerName}</td>
                        <td>₹{Number(p.amount).toLocaleString("en-IN")}</td>
                        <td><span className={`ent-badge ${p.status === "Succeeded" ? "ent-badge-success" : "ent-badge-danger"}`}>{p.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="ent-card">
              <h3 style={{ marginTop: 0 }}>Refund Requests ({finance.refunds.length})</h3>
              {finance.refunds.length === 0 ? (
                <p style={{ color: "var(--ent-text-muted)" }}>No refund requests.</p>
              ) : (
                finance.refunds.map((r) => (
                  <div key={r._id} style={{ border: "1px solid var(--ent-border)", borderRadius: 8, padding: 12, marginBottom: 10 }}>
                    <strong>{r.referenceNumber}</strong> ({r.bookingRef}) — ₹{Number(r.amount).toLocaleString("en-IN")}{" "}
                    <span className="ent-badge ent-badge-info">{r.status}</span>
                    {r.status === "Pending" && (
                      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                        <button className="ent-btn ent-btn-primary ent-btn-sm" onClick={() => handleRefundAction(r._id, "Processed")}>Approve & Process</button>
                        <button className="ent-btn ent-btn-danger ent-btn-sm" onClick={() => handleRefundAction(r._id, "Rejected")}>Reject</button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : section === "crm" ? (
          <div className="ent-grid-2">
            <div className="ent-card">
              <h3 style={{ marginTop: 0 }}>CRM Lead Pipeline ({leads.length})</h3>
              {leads.map((l) => (
                <div key={l._id} style={{ border: "1px solid var(--ent-border)", borderRadius: 8, padding: 12, marginBottom: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong>{l.name} ({l.eventType})</strong>
                    <select className="ent-select" style={{ width: "auto" }} value={l.stage} onChange={(e) => handleLeadStage(l._id, e.target.value)}>
                      {["New Lead", "Contacted", "Qualified", "Quotation Sent", "Negotiation", "Converted", "Lost"].map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>
                  <p style={{ margin: "4px 0 0", fontSize: "0.82rem", color: "var(--ent-text-muted)" }}>
                    {l.email} · {l.location} · Source: {l.source}
                  </p>
                </div>
              ))}
            </div>
            <div className="ent-card">
              <h3 style={{ marginTop: 0 }}>Customer Support Tickets ({tickets.length})</h3>
              {tickets.map((t) => (
                <div key={t._id} style={{ border: "1px solid var(--ent-border)", borderRadius: 8, padding: 12, marginBottom: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <strong>{t.ticketNumber}: {t.subject}</strong>
                    <span className="ent-badge ent-badge-warning">{t.status}</span>
                  </div>
                  {(t.replies || []).map((r, i) => (
                    <p key={i} style={{ fontSize: "0.83rem", margin: "4px 0", color: "var(--ent-text-muted)" }}>
                      <strong>{r.authorName}:</strong> {r.text}
                    </p>
                  ))}
                  <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                    <input
                      className="ent-input"
                      placeholder="Reply to customer..."
                      value={ticketReply[t._id] || ""}
                      onChange={(e) => setTicketReply({ ...ticketReply, [t._id]: e.target.value })}
                    />
                    <button className="ent-btn ent-btn-primary ent-btn-sm" onClick={() => handleReplyTicket(t._id, "In_Progress")}>Reply</button>
                    <button className="ent-btn ent-btn-secondary ent-btn-sm" onClick={() => handleReplyTicket(t._id, "Resolved")}>Resolve</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : section === "coupons" ? (
          <div className="ent-grid-2">
            <form className="ent-card" onSubmit={handleAddCoupon}>
              <h3 style={{ marginTop: 0 }}>Create Promotional Coupon</h3>
              <div className="ent-form-grid">
                <div className="ent-field"><label>Code</label><input className="ent-input" value={newCoupon.code} onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value.toUpperCase() })} required /></div>
                <div className="ent-field">
                  <label>Type</label>
                  <select className="ent-select" value={newCoupon.discountType} onChange={(e) => setNewCoupon({ ...newCoupon, discountType: e.target.value })}>
                    <option value="percent">Percentage (%)</option>
                    <option value="flat">Flat Amount (INR)</option>
                  </select>
                </div>
                <div className="ent-field"><label>Value</label><input className="ent-input" type="number" value={newCoupon.discountValue} onChange={(e) => setNewCoupon({ ...newCoupon, discountValue: e.target.value })} required /></div>
                <div className="ent-field"><label>Min Order (INR)</label><input className="ent-input" type="number" value={newCoupon.minOrderAmount} onChange={(e) => setNewCoupon({ ...newCoupon, minOrderAmount: e.target.value })} /></div>
              </div>
              <div className="ent-field" style={{ marginTop: 10 }}>
                <label>Description</label>
                <input className="ent-input" value={newCoupon.description} onChange={(e) => setNewCoupon({ ...newCoupon, description: e.target.value })} />
              </div>
              <button type="submit" className="ent-btn ent-btn-primary" style={{ marginTop: 12 }}>Create Coupon</button>
            </form>
            <div className="ent-card">
              <h3 style={{ marginTop: 0 }}>Active Campaigns ({coupons.length})</h3>
              {coupons.map((c) => (
                <div key={c._id} style={{ padding: "10px 0", borderBottom: "1px solid var(--ent-border)" }}>
                  <strong>{c.code}</strong> — {c.discountType === "percent" ? `${c.discountValue}%` : `₹${c.discountValue}`} off · Used {c.usedCount}/{c.usageLimit}
                  <div style={{ fontSize: "0.82rem", color: "var(--ent-text-muted)" }}>{c.description}</div>
                </div>
              ))}
            </div>
          </div>
        ) : section === "users" ? (
          <div className="ent-grid-2">
            {isSuperAdmin && (
              <form className="ent-card" onSubmit={handleCreateStaff}>
                <h3 style={{ marginTop: 0 }}>Provision Staff Account (Super Admin Only)</h3>
                <div className="ent-form-grid">
                  <div className="ent-field"><label>Full Name</label><input className="ent-input" value={newStaff.name} onChange={(e) => setNewStaff({ ...newStaff, name: e.target.value })} required /></div>
                  <div className="ent-field"><label>Email</label><input className="ent-input" type="email" value={newStaff.email} onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })} required /></div>
                  <div className="ent-field"><label>Temporary Password (8+ chars)</label><input className="ent-input" type="password" minLength={8} value={newStaff.password} onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })} required /></div>
                  <div className="ent-field">
                    <label>Role</label>
                    <select className="ent-select" value={newStaff.role} onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })}>
                      <option value="event_manager">Event Manager / Employee</option>
                      <option value="support">Customer Support</option>
                      <option value="admin">Administrator</option>
                    </select>
                  </div>
                </div>
                <button type="submit" className="ent-btn ent-btn-primary" style={{ marginTop: 12 }}>Create Staff Account</button>
              </form>
            )}
            <div className="ent-card">
              <h3 style={{ marginTop: 0 }}>All Platform Accounts ({users.length})</h3>
              <div className="ent-table-wrap">
                <table className="ent-table">
                  <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u._id}>
                        <td>{u.name}</td>
                        <td>{u.email}</td>
                        <td><span className="ent-badge ent-badge-info">{u.role}</span></td>
                        <td><span className={`ent-badge ${u.status === "suspended" ? "ent-badge-danger" : "ent-badge-success"}`}>{u.status}</span></td>
                        <td>
                          {u.role !== "super_admin" && (
                            <button className="ent-btn ent-btn-secondary ent-btn-sm" onClick={() => handleToggleUserStatus(u)}>
                              {u.status === "suspended" ? "Activate" : "Suspend"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : section === "audit" ? (
          <div className="ent-card">
            <h2 style={{ marginTop: 0 }}>Immutable Security & Business Audit Logs ({auditLogs.length})</h2>
            <div className="ent-table-wrap">
              <table className="ent-table">
                <thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
                <tbody>
                  {auditLogs.map((log) => (
                    <tr key={log._id}>
                      <td style={{ whiteSpace: "nowrap" }}>{new Date(log.createdAt).toLocaleString()}</td>
                      <td>{log.actorName} ({log.actorRole})</td>
                      <td><span className="ent-badge ent-badge-neutral">{log.action}</span></td>
                      <td>{log.entityType}</td>
                      <td style={{ fontSize: "0.8rem", color: "var(--ent-text-muted)" }}>{JSON.stringify(log.details || {})}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <form className="ent-card" style={{ maxWidth: 680 }} onSubmit={handleSaveSettings}>
            <h2 style={{ marginTop: 0 }}>Platform Settings & Financial Policies</h2>
            {!isSuperAdmin && (
              <div className="ent-alert ent-alert-warning">View-only mode: Only Super Administrators can modify system-wide settings.</div>
            )}
            {settings && (
              <div className="ent-form-grid">
                <div className="ent-field"><label>Company Legal Name</label><input className="ent-input" value={settings.companyLegalName || ""} onChange={(e) => setSettings({ ...settings, companyLegalName: e.target.value })} disabled={!isSuperAdmin} /></div>
                <div className="ent-field"><label>Company Address</label><input className="ent-input" value={settings.companyAddress || ""} onChange={(e) => setSettings({ ...settings, companyAddress: e.target.value })} disabled={!isSuperAdmin} /></div>
                <div className="ent-field"><label>Tax Label (e.g., GST / Tax)</label><input className="ent-input" value={settings.taxLabel || ""} onChange={(e) => setSettings({ ...settings, taxLabel: e.target.value })} disabled={!isSuperAdmin} /></div>
                <div className="ent-field"><label>Tax Registration ID (if applicable)</label><input className="ent-input" value={settings.taxRegistrationId || ""} onChange={(e) => setSettings({ ...settings, taxRegistrationId: e.target.value })} disabled={!isSuperAdmin} /></div>
                <div className="ent-field"><label>Tax Rate (%)</label><input className="ent-input" type="number" step="0.5" value={settings.taxRatePercent || 0} onChange={(e) => setSettings({ ...settings, taxRatePercent: Number(e.target.value) })} disabled={!isSuperAdmin} /></div>
                <div className="ent-field"><label>Vendor Commission (%)</label><input className="ent-input" type="number" step="0.5" value={settings.commissionRatePercent || 10} onChange={(e) => setSettings({ ...settings, commissionRatePercent: Number(e.target.value) })} disabled={!isSuperAdmin} /></div>
                <div className="ent-field"><label>Default Advance Payment (%)</label><input className="ent-input" type="number" value={settings.advancePaymentPercent || 30} onChange={(e) => setSettings({ ...settings, advancePaymentPercent: Number(e.target.value) })} disabled={!isSuperAdmin} /></div>
                <div className="ent-field"><label>Slot Reservation Hold (minutes)</label><input className="ent-input" type="number" value={settings.reservationHoldMinutes || 20} onChange={(e) => setSettings({ ...settings, reservationHoldMinutes: Number(e.target.value) })} disabled={!isSuperAdmin} /></div>
              </div>
            )}
            {isSuperAdmin && (
              <button type="submit" className="ent-btn ent-btn-primary" style={{ marginTop: 16 }}>
                Save System Settings
              </button>
            )}
          </form>
        )}
      </main>
    </div>
  );
}