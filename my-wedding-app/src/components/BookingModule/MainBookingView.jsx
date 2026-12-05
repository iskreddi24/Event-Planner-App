import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import axiosClient from "../../utils/axiosClient";
import EventTile from "./EventTile.jsx";
import SlotAndHallPicker from "./SlotAndHallPicker.jsx";
import "../../styles/bookingStyles.css";

import birthdayImage from "../../birthdayimg/birthday.jpg";
import weddingImage from "../../weddingimg/wedding.jpg";
import anniversaryImage from "../../anniversaryimages/anniversary.jpg";
import halfSareeImage from "../../halfsareeimg/halfsaree.jpg";

const events = [
  { name: "Wedding", img: weddingImage },
  { name: "Birthday Party", img: birthdayImage },
  { name: "Anniversary", img: anniversaryImage },
  { name: "Half Saree", img: halfSareeImage },
];

export default function MainBookingView() {
  const [selectedEvent, setSelectedEvent] = useState("Wedding");
  const [locations, setLocations] = useState([]);
  const [selectedLocation, setSelectedLocation] = useState("");
  const [selectedArea, setSelectedArea] = useState("");
  const [loadingLocations, setLoadingLocations] = useState(true);
  const [locationError, setLocationError] = useState(null);

  useEffect(() => {
    const fetchLocations = async () => {
      setLoadingLocations(true);
      setLocationError(null);
      try {
        const res = await axiosClient.get("/booking/locations");
        const list = Array.isArray(res.data) ? res.data : [];
        setLocations(list);
        if (list.length > 0) {
          setSelectedLocation(list[0].location);
          if (list[0].areas?.length > 0) setSelectedArea(list[0].areas[0]);
        }
      } catch (error) {
        console.error("Error fetching locations:", error);
        setLocationError("Failed to load available locations.");
      } finally {
        setLoadingLocations(false);
      }
    };
    fetchLocations();
  }, []);

  const currentAreas = locations.find((loc) => loc.location === selectedLocation)?.areas || [];

  return (
    <div className="booking-view">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
        <h2 className="booking-title" style={{ margin: 0 }}>Book Your Special Event</h2>
        <Link to="/quotations" className="ent-btn ent-btn-secondary">
          Need a Custom Multi-Vendor Quote? Open Quotation Builder
        </Link>
      </div>

      <section className="booking-section">
        <h3 className="section-title">1. Choose Event Category</h3>
        <div className="event-grid">
          {events.map((event, idx) => (
            <EventTile
              key={idx}
              event={event}
              isSelected={selectedEvent === event.name}
              onSelect={() => setSelectedEvent(event.name)}
            />
          ))}
        </div>
      </section>

      {selectedEvent && (
        <section className="booking-section location-selector">
          <h3 className="section-title">2. Select City & Area</h3>
          {loadingLocations && <p>Loading available cities and areas...</p>}
          {locationError && <p className="error-message">{locationError}</p>}

          <div className="location-selector-controls">
            <select
              className="location-select"
              value={selectedLocation}
              onChange={(e) => {
                setSelectedLocation(e.target.value);
                setSelectedArea("");
              }}
              disabled={loadingLocations || locations.length === 0}
            >
              <option value="">Select City</option>
              {locations.map((loc) => (
                <option key={loc.location} value={loc.location}>
                  {loc.location}
                </option>
              ))}
            </select>

            <select
              className="location-select"
              value={selectedArea}
              onChange={(e) => setSelectedArea(e.target.value)}
              disabled={!selectedLocation || loadingLocations}
            >
              <option value="">All Areas in {selectedLocation || "City"}</option>
              {currentAreas.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </select>
          </div>
        </section>
      )}

      {selectedLocation && selectedEvent && (
        <section className="booking-section">
          <h3 className="section-title">3. Venue, Date, Slot & Add-On Services</h3>
          <SlotAndHallPicker location={selectedLocation} area={selectedArea} eventType={selectedEvent} />
        </section>
      )}
    </div>
  );
}
