import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import axiosClient from "../utils/axiosClient";
import { useAuth } from "../context/AuthContext";
import { FaHeart, FaRegHeart, FaBalanceScale, FaSearch, FaMapMarkerAlt, FaStar, FaUsers } from "react-icons/fa";

export default function DiscoveryHub() {
  const { isAuthenticated, user, refreshProfile } = useAuth();
  const navigate = useNavigate();

  const [tab, setTab] = useState("halls");
  const [halls, setHalls] = useState([]);
  const [services, setServices] = useState([]);
  const [packages, setPackages] = useState([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [location, setLocation] = useState("");
  const [category, setCategory] = useState("All");
  const [maxPrice, setMaxPrice] = useState("");
  const [minCapacity, setMinCapacity] = useState("");
  const [sort, setSort] = useState("rating");
  const [compareIds, setCompareIds] = useState([]);

  const savedKeys = new Set((user?.savedItems || []).map((i) => `${i.itemType}:${i.itemId}`));

  useEffect(() => {
    const fetchDiscovery = async () => {
      setLoading(true);
      try {
        const hallParams = new URLSearchParams();
        if (search) hallParams.set("q", search);
        if (location) hallParams.set("location", location);
        if (maxPrice) hallParams.set("maxPrice", maxPrice);
        if (minCapacity) hallParams.set("minCapacity", minCapacity);
        if (sort) hallParams.set("sort", sort);

        const svcParams = new URLSearchParams();
        if (search) svcParams.set("q", search);
        if (location) svcParams.set("location", location);
        if (category !== "All") svcParams.set("category", category);
        if (maxPrice) svcParams.set("maxPrice", maxPrice);
        if (sort) svcParams.set("sort", sort);

        const [hallsRes, svcRes] = await Promise.all([
          axiosClient.get(`/booking/halls?${hallParams.toString()}`),
          axiosClient.get(`/booking/services?${svcParams.toString()}`),
        ]);
        setHalls(Array.isArray(hallsRes.data) ? hallsRes.data : []);
        setServices(svcRes.data?.services || []);
        setPackages(svcRes.data?.packages || []);
      } catch (err) {
        console.error("Discovery fetch error:", err);
      } finally {
        setLoading(false);
      }
    };
    const timer = setTimeout(fetchDiscovery, 250);
    return () => clearTimeout(timer);
  }, [search, location, category, maxPrice, minCapacity, sort]);

  const handleToggleWishlist = async (itemId, itemType, title, price, image) => {
    if (!isAuthenticated) {
      navigate("/login");
      return;
    }
    try {
      await axiosClient.post("/auth/wishlist", { itemId, itemType, title, price, image });
      await refreshProfile();
    } catch {
      // ignore
    }
  };

  const toggleCompare = (id) => {
    setCompareIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 3 ? [...prev, id] : prev));
  };

  const comparedHalls = halls.filter((h) => compareIds.includes(h._id));

  return (
    <div className="ent-page">
      <div className="ent-page-header">
        <div>
          <h1>Discover Venues, Services & Event Packages</h1>
          <p>Search verified function halls, decorators, photographers, caterers, and turnkey packages across South India.</p>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <Link to="/quotations" className="ent-btn ent-btn-primary">
            Request Custom Quotation
          </Link>
          <Link to="/bookings" className="ent-btn ent-btn-secondary">
            Direct Slot Booking
          </Link>
        </div>
      </div>

      <div className="ent-card" style={{ marginBottom: 22 }}>
        <div className="ent-form-grid">
          <div className="ent-field">
            <label><FaSearch /> Search Venues & Services</label>
            <input
              className="ent-input"
              placeholder="e.g., Jubilee Hills, Floral Mandap, Catering..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="ent-field">
            <label>City / Location</label>
            <select className="ent-select" value={location} onChange={(e) => setLocation(e.target.value)}>
              <option value="">All Locations</option>
              <option value="Hyderabad">Hyderabad</option>
              <option value="Tirupati">Tirupati</option>
              <option value="Vijayawada">Vijayawada</option>
            </select>
          </div>
          {tab === "services" ? (
            <div className="ent-field">
              <label>Service Category</label>
              <select className="ent-select" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="All">All Categories</option>
                <option value="Decoration">Decoration</option>
                <option value="Photography">Photography</option>
                <option value="Catering">Catering</option>
                <option value="Corporate">Corporate</option>
              </select>
            </div>
          ) : (
            <div className="ent-field">
              <label>Min Guest Capacity</label>
              <input
                className="ent-input"
                type="number"
                placeholder="e.g., 300"
                value={minCapacity}
                onChange={(e) => setMinCapacity(e.target.value)}
              />
            </div>
          )}
          <div className="ent-field">
            <label>Max Budget (INR)</label>
            <input
              className="ent-input"
              type="number"
              placeholder="e.g., 150000"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
            />
          </div>
          <div className="ent-field">
            <label>Sort By</label>
            <select className="ent-select" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="rating">Highest Rated</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              {tab === "halls" && <option value="capacity">Largest Capacity</option>}
            </select>
          </div>
        </div>
      </div>

      <div className="ent-tabs">
        <button className={`ent-tab ${tab === "halls" ? "active" : ""}`} onClick={() => setTab("halls")}>
          Function Halls ({halls.length})
        </button>
        <button className={`ent-tab ${tab === "services" ? "active" : ""}`} onClick={() => setTab("services")}>
          Event Services ({services.length})
        </button>
        <button className={`ent-tab ${tab === "packages" ? "active" : ""}`} onClick={() => setTab("packages")}>
          Turnkey Packages ({packages.length})
        </button>
      </div>

      {comparedHalls.length >= 2 && tab === "halls" && (
        <div className="ent-card" style={{ marginBottom: 22, borderColor: "var(--ent-primary)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}><FaBalanceScale /> Venue Comparison ({comparedHalls.length}/3)</h3>
            <button className="ent-btn ent-btn-secondary ent-btn-sm" onClick={() => setCompareIds([])}>
              Clear Comparison
            </button>
          </div>
          <div className="ent-table-wrap">
            <table className="ent-table">
              <thead>
                <tr>
                  <th>Attribute</th>
                  {comparedHalls.map((h) => <th key={h._id}>{h.hallName}</th>)}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Location</strong></td>
                  {comparedHalls.map((h) => <td key={h._id}>{h.area}, {h.location}</td>)}
                </tr>
                <tr>
                  <td><strong>Capacity</strong></td>
                  {comparedHalls.map((h) => <td key={h._id}>{h.capacity} Guests</td>)}
                </tr>
                <tr>
                  <td><strong>Price / Day</strong></td>
                  {comparedHalls.map((h) => <td key={h._id}>₹{Number(h.pricePerDay).toLocaleString("en-IN")}</td>)}
                </tr>
                <tr>
                  <td><strong>Facilities</strong></td>
                  {comparedHalls.map((h) => <td key={h._id}>{(h.facilities || []).join(", ")}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {loading ? (
        <div className="ent-loading-screen"><div className="ent-spinner" /><p>Loading live catalog...</p></div>
      ) : tab === "halls" ? (
        <div className="ent-grid-3">
          {halls.map((hall) => {
            const isSaved = savedKeys.has(`hall:${hall._id}`);
            const isCompared = compareIds.includes(hall._id);
            return (
              <div key={hall._id} className="ent-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <h3 style={{ margin: 0, fontSize: "1.1rem" }}>{hall.hallName}</h3>
                    <button
                      type="button"
                      className="ent-btn ent-btn-secondary ent-btn-sm"
                      onClick={() => handleToggleWishlist(hall._id, "hall", hall.hallName, hall.pricePerDay, hall.image)}
                      aria-label="Save venue"
                    >
                      {isSaved ? <FaHeart color="#e11d48" /> : <FaRegHeart />}
                    </button>
                  </div>
                  <p style={{ margin: "6px 0", color: "var(--ent-text-muted)", fontSize: "0.86rem" }}>
                    <FaMapMarkerAlt /> {hall.area}, {hall.location}
                  </p>
                  <div style={{ display: "flex", gap: 12, fontSize: "0.86rem", marginBottom: 10 }}>
                    <span><FaUsers /> {hall.capacity} Guests</span>
                    <span><FaStar color="#d97706" /> {hall.rating || 4.7}</span>
                    {hall.isVerified && <span className="ent-badge ent-badge-success">Verified</span>}
                  </div>
                  <p style={{ fontSize: "0.83rem", color: "var(--ent-text-muted)", margin: "0 0 10px" }}>
                    {(hall.facilities || []).slice(0, 4).join(" · ")}
                  </p>
                </div>
                <div>
                  <div style={{ fontSize: "1.2rem", fontWeight: 700, marginBottom: 10 }}>
                    ₹{Number(hall.pricePerDay).toLocaleString("en-IN")} <span style={{ fontSize: "0.8rem", fontWeight: 400 }}>/ day</span>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <Link to="/bookings" className="ent-btn ent-btn-primary ent-btn-sm">Check Slots & Book</Link>
                    <button
                      type="button"
                      className="ent-btn ent-btn-secondary ent-btn-sm"
                      onClick={() => toggleCompare(hall._id)}
                    >
                      {isCompared ? "Comparing ✓" : "Compare"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : tab === "services" ? (
        <div className="ent-grid-3">
          {services.map((svc) => (
            <div key={svc._id} className="ent-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
              <div>
                <span className="ent-badge ent-badge-info">{svc.category}</span>
                <h3 style={{ margin: "10px 0 6px", fontSize: "1.08rem" }}>{svc.title}</h3>
                <p style={{ fontSize: "0.86rem", color: "var(--ent-text-muted)", margin: "0 0 10px" }}>{svc.description}</p>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: "0.84rem", color: "var(--ent-text-muted)" }}>
                  {(svc.inclusions || []).map((inc, i) => <li key={i}>{inc}</li>)}
                </ul>
              </div>
              <div>
                <div style={{ fontSize: "1.15rem", fontWeight: 700, marginBottom: 10 }}>
                  ₹{Number(svc.basePrice).toLocaleString("en-IN")} {svc.unit || ""}
                </div>
                <Link to="/quotations" className="ent-btn ent-btn-primary ent-btn-sm">
                  Add to Custom Quotation
                </Link>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="ent-grid-3">
          {packages.map((pkg) => (
            <div key={pkg._id} className="ent-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
              <div>
                <span className="ent-badge ent-badge-warning">{pkg.eventType}</span>
                <h3 style={{ margin: "10px 0 6px" }}>{pkg.name}</h3>
                <p style={{ fontSize: "0.88rem", color: "var(--ent-text-muted)" }}>{pkg.description}</p>
                <ul style={{ paddingLeft: 18, fontSize: "0.85rem" }}>
                  {(pkg.inclusions || []).map((inc, i) => <li key={i}>{inc}</li>)}
                </ul>
              </div>
              <div>
                <div style={{ fontSize: "1.25rem", fontWeight: 700, marginBottom: 10 }}>
                  ₹{Number(pkg.basePrice).toLocaleString("en-IN")}
                </div>
                <Link to="/quotations" className="ent-btn ent-btn-primary ent-btn-sm">
                  Customize This Package
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
