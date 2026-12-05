import { useState, useEffect, useCallback } from "react";
import axiosClient from "../utils/axiosClient";
import { useAuth } from "../context/AuthContext";
import "../styles/DecorationServiceComp.css";

function DecorationServiceComp() {
  const { isAuthenticated, user } = useAuth();
  const [formData, setFormData] = useState({
    userName: user?.name || "",
    email: user?.email || "",
    phone: user?.phone || "",
    eventType: "",
    theme: "",
    membersCount: "",
    date: "",
    location: "",
    budget: "",
    message: "",
  });

  const [status] = useState("");
  const [bookings, setBookings] = useState([]);
  const [notification, setNotification] = useState(null); // 🔔 Notification state

  useEffect(() => {
    if (user) {
      setFormData((prev) => ({
        ...prev,
        userName: prev.userName || user.name || "",
        email: prev.email || user.email || "",
        phone: prev.phone || user.phone || "",
      }));
    }
  }, [user]);

  const fetchBookings = useCallback(async () => {
    if (!isAuthenticated) {
      setBookings([]);
      return;
    }
    try {
      const res = await axiosClient.get("/decoration");
      setBookings(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      if (err.response?.status !== 401) {
        console.error("Error fetching bookings:", err);
      }
    }
  }, [isAuthenticated]);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  // ✨ Notification helper
  const showNotification = (message, type = "info") => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 3000); // auto-hide in 3 seconds
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await axiosClient.post("/decoration", formData);

      showNotification(
        `🎉 Booking confirmed for your ${formData.eventType || "event"}!`,
        "success"
      );

      setFormData({
        userName: user?.name || "",
        email: user?.email || "",
        phone: user?.phone || "",
        eventType: "",
        theme: "",
        membersCount: "",
        date: "",
        location: "",
        budget: "",
        message: "",
      });

      if (isAuthenticated) {
        fetchBookings();
      } else if (res.data?.booking) {
        setBookings((prev) => [res.data.booking, ...prev]);
      }
    } catch (err) {
      console.error("Error submitting form:", err);
      showNotification("❌ Error submitting booking! Please try again.", "error");
    }
  };

  return (
    <div className="decoration-service-container">
      {/* 🔔 Floating Notification */}
      {notification && (
        <div className={`floating-notification ${notification.type}`}>
          {notification.message}
        </div>
      )}

      {/* Booking Form */}
      <div className="booking-form-card">
        <h2 className="form-title">Decoration Service Booking</h2>
        <form onSubmit={handleSubmit} className="booking-form-content">
          <input
            name="userName"
            value={formData.userName}
            onChange={handleChange}
            placeholder="Your Name"
            required
            className="form-input"
          />
          <input
            name="email"
            value={formData.email}
            onChange={handleChange}
            placeholder="Email"
            required
            className="form-input"
          />
          <input
            name="phone"
            value={formData.phone}
            onChange={handleChange}
            placeholder="Phone"
            required
            className="form-input"
          />
          <input
            name="eventType"
            value={formData.eventType}
            onChange={handleChange}
            placeholder="Event Type (Birthday / Anniversary)"
            required
            className="form-input"
          />
          <input
            name="theme"
            value={formData.theme}
            onChange={handleChange}
            placeholder="Theme"
            className="form-input"
          />
          <input
            name="membersCount"
            type="number"
            value={formData.membersCount}
            onChange={handleChange}
            placeholder="Number of Members"
            required
            className="form-input"
          />
          <input
            name="date"
            type="date"
            value={formData.date}
            onChange={handleChange}
            required
            className="form-input"
          />
          <input
            name="location"
            value={formData.location}
            onChange={handleChange}
            placeholder="Event Location"
            required
            className="form-input"
          />
          <input
            name="budget"
            type="number"
            value={formData.budget}
            onChange={handleChange}
            placeholder="Budget"
            className="form-input"
          />
          <textarea
            name="message"
            value={formData.message}
            onChange={handleChange}
            placeholder="Any special requests..."
            className="form-textarea"
          ></textarea>
          <button type="submit" className="submit-button">
            Book Decoration
          </button>
        </form>

        {status && (
          <p
            className={
              status.includes("Error")
                ? "status-message error"
                : "status-message success"
            }
          >
            {status}
          </p>
        )}
      </div>

      {/* ✅ Previous Bookings Section */}
      <div className="bookings-section">
        <h3 className="bookings-title">Previous Decoration Bookings</h3>
        <div className="bookings-list">
          {bookings.length > 0 ? (
            bookings.map((b) => (
              <div key={b._id} className="booking-card">
                <p>
                  <strong>Name:</strong> {b.userName}
                </p>
                <p>
                  <strong>Event:</strong> {b.eventType}
                </p>
                <p>
                  <strong>Date:</strong> {new Date(b.date).toLocaleDateString()}
                </p>
                <p>
                  <strong>Location:</strong> {b.location}
                </p>
                <p
                  className={`booking-status status-${
                    b.status ? b.status.toLowerCase() : "pending"
                  }`}
                >
                  <strong>Status:</strong> {b.status || "Pending"}
                </p>
              </div>
            ))
          ) : (
            <p className="no-bookings-message">
              {isAuthenticated
                ? "No previous bookings yet."
                : "Log in to view your previous decoration bookings."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default DecorationServiceComp;
