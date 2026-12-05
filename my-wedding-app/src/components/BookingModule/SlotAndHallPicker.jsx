import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import axiosClient from "../../utils/axiosClient";
import { useAuth } from "../../context/AuthContext";
import StripePaymentPortal from "./StripePaymentPortal";
import "../../styles/bookingStyles.css";

const SLOTS = ["Morning (9 AM - 2 PM)", "Evening (5 PM - 10 PM)", "Full Day"];

const formatDate = (date) => {
  if (!date) return "";
  const d = new Date(date);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
};

export default function SlotAndHallPicker({ location, area, eventType }) {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const [notification, setNotification] = useState(null);
  const [halls, setHalls] = useState([]);
  const [services, setServices] = useState([]);
  const [selectedServiceIds, setSelectedServiceIds] = useState([]);
  const [selectedHall, setSelectedHall] = useState(null);
  const [selectedDate, setSelectedDate] = useState(formatDate(new Date(Date.now() + 7 * 86400000)));
  const [guestCount, setGuestCount] = useState(250);
  const [customerNotes, setCustomerNotes] = useState("");
  const [bookedSlots, setBookedSlots] = useState([]);
  const [isDateBlocked, setIsDateBlocked] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [loading, setLoading] = useState(false);
  const [bookingDetails, setBookingDetails] = useState(null);
  const [confirmedInvoice, setConfirmedInvoice] = useState(null);
  const [fetchError, setFetchError] = useState(null);

  const showNotification = (message, type = "info") => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 4000);
  };

  useEffect(() => {
    const loadCatalog = async () => {
      setLoading(true);
      setFetchError(null);
      try {
        const query = area ? `location=${encodeURIComponent(location)}&area=${encodeURIComponent(area)}` : `location=${encodeURIComponent(location)}`;
        const [hallsRes, svcRes] = await Promise.all([
          axiosClient.get(`/booking/halls?${query}`),
          axiosClient.get("/booking/services"),
        ]);
        const hallList = Array.isArray(hallsRes.data) ? hallsRes.data : [];
        setHalls(hallList);
        setServices(svcRes.data?.services || []);
        setSelectedHall(hallList[0] || null);
      } catch (err) {
        setFetchError(err.response?.data?.message || "Failed to load halls and services.");
      } finally {
        setLoading(false);
      }
    };
    loadCatalog();
  }, [location, area]);

  useEffect(() => {
    if (!selectedHall || !selectedDate) return;
    const checkAvailability = async () => {
      setSelectedSlot(null);
      try {
        const res = await axiosClient.get(`/booking/availability/${selectedHall._id}/${selectedDate}`);
        setBookedSlots(res.data.bookedSlots || []);
        setIsDateBlocked(Boolean(res.data.isDateBlocked));
      } catch {
        setBookedSlots([]);
        setIsDateBlocked(false);
      }
    };
    checkAvailability();
  }, [selectedHall, selectedDate]);

  const toggleService = (id) => {
    setSelectedServiceIds((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  };

  const isSlotBooked = (slot) => {
    if (isDateBlocked) return true;
    if (bookedSlots.includes("Full Day")) return true;
    if (slot === "Full Day" && bookedSlots.length > 0) return true;
    return bookedSlots.includes(slot);
  };

  const estimatedServicesCost = selectedServiceIds.reduce((sum, id) => {
    const svc = services.find((s) => s._id === id);
    if (!svc) return sum;
    return sum + (svc.unit === "per plate" ? svc.basePrice * guestCount : svc.basePrice);
  }, 0);

  const estimatedTotal = (selectedHall?.pricePerDay || 0) + estimatedServicesCost;

  const handleProceedToPayment = async () => {
    if (!isAuthenticated) {
      navigate("/login");
      return;
    }
    if (!selectedHall || !selectedDate || !selectedSlot) {
      showNotification("Please select a venue, date, and available time slot.", "warning");
      return;
    }

    setLoading(true);
    setFetchError(null);
    try {
      const res = await axiosClient.post("/booking/create", {
        hall: selectedHall._id,
        eventType,
        location,
        date: selectedDate,
        timeSlot: selectedSlot,
        guestCount: Number(guestCount),
        selectedServices: selectedServiceIds,
        customerNotes,
      });

      setBookingDetails({
        bookingId: res.data.bookingId,
        referenceNumber: res.data.referenceNumber,
        amount: res.data.amount,
        totalAmount: res.data.totalAmount,
        booking: res.data.booking,
      });
    } catch (err) {
      const msg = err.response?.data?.message || "Slot reservation failed.";
      setFetchError(msg);
      showNotification(msg, "error");
    } finally {
      setLoading(false);
    }
  };

  const handlePaymentSuccess = ({ invoice }) => {
    setBookedSlots((prev) => [...prev, selectedSlot]);
    setBookingDetails(null);
    setSelectedSlot(null);
    setConfirmedInvoice(invoice || null);
    showNotification("Booking confirmed & invoice generated!", "success");
  };

  if (confirmedInvoice) {
    return (
      <div className="ent-card" style={{ maxWidth: 680, margin: "0 auto" }}>
        <div className="ent-alert ent-alert-success">
          Booking Confirmed! Reference: <strong>{confirmedInvoice.bookingRef}</strong> | Invoice:{" "}
          <strong>{confirmedInvoice.invoiceNumber}</strong>
        </div>
        <h3 style={{ marginTop: 0 }}>Payment Receipt & Tax Invoice</h3>
        <p style={{ color: "var(--ent-text-muted)", fontSize: "0.9rem" }}>
          {confirmedInvoice.company?.legalName} — {confirmedInvoice.company?.address}
        </p>
        <div className="ent-table-wrap" style={{ margin: "16px 0" }}>
          <table className="ent-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Amount (INR)</th>
              </tr>
            </thead>
            <tbody>
              {(confirmedInvoice.items || []).map((item, idx) => (
                <tr key={idx}>
                  <td>{item.description}</td>
                  <td>₹{Number(item.amount).toLocaleString("en-IN")}</td>
                </tr>
              ))}
              <tr>
                <td><strong>Total Paid Now ({confirmedInvoice.paymentType})</strong></td>
                <td><strong>₹{Number(confirmedInvoice.amountPaid).toLocaleString("en-IN")}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }} className="no-print">
          <button type="button" className="ent-btn ent-btn-primary" onClick={() => window.print()}>
            Print / Save Invoice PDF
          </button>
          <button type="button" className="ent-btn ent-btn-secondary" onClick={() => navigate("/dashboard")}>
            Track in Customer Dashboard
          </button>
          <button type="button" className="ent-btn ent-btn-secondary" onClick={() => setConfirmedInvoice(null)}>
            Book Another Event
          </button>
        </div>
      </div>
    );
  }

  if (bookingDetails) {
    return (
      <div className="payment-portal-container">
        <div className="ent-alert ent-alert-info">
          Slot temporarily locked under Reference <strong>{bookingDetails.referenceNumber}</strong>. Total Event Cost: ₹
          {Number(bookingDetails.totalAmount).toLocaleString("en-IN")}. Advance Due Now: ₹
          {Number(bookingDetails.amount).toLocaleString("en-IN")}.
        </div>
        <StripePaymentPortal
          bookingId={bookingDetails.bookingId}
          amount={bookingDetails.amount}
          onSuccess={handlePaymentSuccess}
          onCancel={() => setBookingDetails(null)}
        />
      </div>
    );
  }

  return (
    <div className="hall-picker-grid">
      {notification && <div className={`floating-notification ${notification.type}`}>{notification.message}</div>}

      <div className="hall-list">
        <h4 className="hall-picker-title">Select Verified Venue</h4>
        {loading && <p>Loading venues...</p>}
        {!loading && fetchError && <p className="error-message">{fetchError}</p>}
        {!loading && halls.length === 0 && <p className="error-message">No venues found in this selection.</p>}
        {halls.map((hall) => (
          <div
            key={hall._id}
            onClick={() => setSelectedHall(hall)}
            className={`hall-item ${selectedHall?._id === hall._id ? "selected" : ""}`}
          >
            <p className="name">
              {hall.hallName} {hall.isVerified ? "✓" : ""}
            </p>
            <p className="details">
              {hall.area}, {hall.location} · Up to {hall.capacity} Guests
            </p>
            <p className="details">
              <strong>₹{Number(hall.pricePerDay).toLocaleString("en-IN")}</strong> / day · ★ {hall.rating || 4.7}
            </p>
          </div>
        ))}
      </div>

      <div>
        {selectedHall ? (
          <div className="slot-hall-details">
            <h4 className="hall-picker-title">
              Configure Booking for <b>{selectedHall.hallName}</b>
            </h4>

            <div className="ent-form-grid" style={{ marginBottom: 14 }}>
              <div className="ent-field">
                <label>Event Date</label>
                <input
                  className="ent-input"
                  type="date"
                  min={formatDate(new Date())}
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                />
              </div>
              <div className="ent-field">
                <label>Expected Guests (Max {selectedHall.capacity})</label>
                <input
                  className="ent-input"
                  type="number"
                  min={20}
                  max={selectedHall.capacity}
                  value={guestCount}
                  onChange={(e) => setGuestCount(Number(e.target.value))}
                />
              </div>
            </div>

            {isDateBlocked && (
              <div className="ent-alert ent-alert-warning">
                This date has been marked unavailable by the venue manager. Please choose another date.
              </div>
            )}

            <div className="slot-selector-grid">
              {SLOTS.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  disabled={isSlotBooked(slot)}
                  onClick={() => setSelectedSlot(slot)}
                  className={`slot-button ${
                    isSlotBooked(slot) ? "booked" : selectedSlot === slot ? "selected" : "available"
                  }`}
                >
                  {slot}
                  {isSlotBooked(slot) && <span className="slot-booked-text">Unavailable</span>}
                </button>
              ))}
            </div>

            <div style={{ marginTop: 18 }}>
              <label style={{ fontWeight: 600, fontSize: "0.86rem", display: "block", marginBottom: 8 }}>
                Add Optional JUEYM Services (Server-Validated Pricing)
              </label>
              <div style={{ display: "grid", gap: 8 }}>
                {services.slice(0, 5).map((svc) => (
                  <label
                    key={svc._id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "8px 10px",
                      border: "1px solid var(--ent-border)",
                      borderRadius: 8,
                      cursor: "pointer",
                      fontSize: "0.86rem",
                    }}
                  >
                    <span>
                      <input
                        type="checkbox"
                        checked={selectedServiceIds.includes(svc._id)}
                        onChange={() => toggleService(svc._id)}
                        style={{ marginRight: 8 }}
                      />
                      <strong>{svc.category}:</strong> {svc.title}
                    </span>
                    <span>
                      ₹{Number(svc.basePrice).toLocaleString("en-IN")}
                      {svc.unit ? ` ${svc.unit}` : ""}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="ent-field" style={{ marginTop: 14 }}>
              <label>Special Instructions / Theme Preferences</label>
              <textarea
                className="ent-textarea"
                rows={2}
                placeholder="Share decor theme, catering preferences, or rituals..."
                value={customerNotes}
                onChange={(e) => setCustomerNotes(e.target.value)}
              />
            </div>

            <div className="booking-summary-actions" style={{ marginTop: 16 }}>
              <div className="booking-summary-text">
                Estimated Package Total: <strong>₹{estimatedTotal.toLocaleString("en-IN")}</strong> (30% advance locks
                slot; final total calculated server-side)
              </div>

              <button
                type="button"
                onClick={handleProceedToPayment}
                disabled={!selectedHall || !selectedDate || !selectedSlot || loading}
                className="proceed-button"
              >
                {loading
                  ? "Reserving Slot..."
                  : `Lock Slot & Proceed to Payment`}
              </button>
            </div>
          </div>
        ) : (
          <div className="empty-hall-message">
            <p>Select a venue on the left to inspect live slot availability.</p>
          </div>
        )}
      </div>
    </div>
  );
}
