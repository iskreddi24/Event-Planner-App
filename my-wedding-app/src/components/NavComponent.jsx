import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  FaHome,
  FaCompass,
  FaFileInvoiceDollar,
  FaStore,
  FaCalendarCheck,
  FaUserShield,
  FaTachometerAlt,
  FaSignInAlt,
  FaUserPlus,
  FaSignOutAlt,
  FaBars,
  FaTimes,
  FaBell,
  FaMoon,
  FaSun,
  FaTasks,
  FaBuilding,
  FaConciergeBell,
} from "react-icons/fa";
import { useAuth } from "../context/AuthContext";
import axiosClient from "../utils/axiosClient";
import { socket } from "../utils/socket";
import JueymLogo from "../assets/jueym-logo.png";
import "../styles/bookingStyles.css";

function NavComponent() {
  const [showServices, setShowServices] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [darkMode, setDarkMode] = useState(() => document.documentElement.getAttribute("data-theme") === "dark");

  const navigate = useNavigate();
  const { isAuthenticated, user, logout, isAdmin, isVendor, isEventManager } = useAuth();

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  useEffect(() => {
    if (!isAuthenticated) {
      setUnreadCount(0);
      return;
    }
    const loadNotifications = async () => {
      try {
        const res = await axiosClient.get("/crm/notifications");
        setUnreadCount(res.data?.unreadCount || 0);
      } catch {
        // ignore
      }
    };
    loadNotifications();

    const onNewNotif = () => setUnreadCount((c) => c + 1);
    socket.on("notification:new", onNewNotif);
    return () => socket.off("notification:new", onNewNotif);
  }, [isAuthenticated]);

  const closeMenu = () => {
    setIsMenuOpen(false);
    setShowServices(false);
  };

  const handleLogout = async () => {
    await logout();
    closeMenu();
    navigate("/");
  };

  return (
    <header className="header-sticky no-print">
      <nav className="navbar">
        <div className="logo">
          <Link to="/" onClick={closeMenu} style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <img
              src={JueymLogo}
              alt="JUEYM Events Logo"
              className="logo-img"
              style={{ height: "40px", width: "auto" }}
            />
          </Link>
        </div>

        <button className="menu-toggler" onClick={() => setIsMenuOpen(!isMenuOpen)} aria-label="Toggle menu">
          {isMenuOpen ? <FaTimes size={22} /> : <FaBars size={22} />}
        </button>

        <div className={`nav-links ${isMenuOpen ? "nav-open" : ""}`}>
          <Link to="/" onClick={closeMenu}>
            <FaHome className="nav-icon" /> Home
          </Link>

          <Link to="/discover" onClick={closeMenu}>
            <FaCompass className="nav-icon" /> Discover
          </Link>

          <div
            className="dropdown"
            onMouseEnter={() => setShowServices(true)}
            onMouseLeave={() => setShowServices(false)}
          >
            <Link to="/discover" className="services-link" onClick={closeMenu}>
              <FaConciergeBell className="nav-icon" /> Services
            </Link>
            {(showServices || isMenuOpen) && (
              <div className="dropdown-menu">
                <Link to="/exclusive-services" onClick={closeMenu}>Exclusive Services</Link>
                <Link to="/decoration" onClick={closeMenu}>Decoration Services</Link>
                <Link to="/photography" onClick={closeMenu}>Photography & Film</Link>
                <Link to="/vip-wedding" onClick={closeMenu}>VIP Luxury Weddings</Link>
                <Link to="/about" onClick={closeMenu}>About JUEYM</Link>
                <Link to="/blog" onClick={closeMenu}>Event Blog</Link>
                <Link to="/customer-reviews" onClick={closeMenu}>Customer Reviews</Link>
                <Link to="/contact" onClick={closeMenu}>Contact & Inquiries</Link>
              </div>
            )}
          </div>

          <Link to="/bookings" onClick={closeMenu}>
            <FaCalendarCheck className="nav-icon" /> Book Event
          </Link>

          <Link to="/quotations" onClick={closeMenu}>
            <FaFileInvoiceDollar className="nav-icon" /> Quotes
          </Link>

          <Link to="/store" onClick={closeMenu}>
            <FaStore className="nav-icon" /> Store
          </Link>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="ent-btn ent-btn-secondary ent-btn-sm"
            title="Toggle Light / Dark Theme"
            aria-label="Toggle theme"
          >
            {darkMode ? <FaSun /> : <FaMoon />}
          </button>

          {isAuthenticated ? (
            <>
              {isAdmin && (
                <Link to="/admin" className="auth-link admin-link" onClick={closeMenu}>
                  <FaUserShield className="nav-icon" /> Admin
                </Link>
              )}
              {(isEventManager || isAdmin) && (
                <Link to="/operations" className="auth-link" onClick={closeMenu}>
                  <FaTasks className="nav-icon" /> Ops
                </Link>
              )}
              {isVendor ? (
                <Link to="/owner/dashboard" className="auth-link" onClick={closeMenu}>
                  <FaBuilding className="nav-icon" /> Vendor Portal
                </Link>
              ) : (
                <Link to="/dashboard" className="auth-link" onClick={closeMenu} style={{ position: "relative" }}>
                  <FaTachometerAlt className="nav-icon" /> {user?.name?.split(" ")[0] || "Dashboard"}
                  {unreadCount > 0 && (
                    <span
                      style={{
                        marginLeft: 6,
                        background: "#dc2626",
                        color: "#fff",
                        borderRadius: "999px",
                        padding: "1px 6px",
                        fontSize: "0.72rem",
                      }}
                    >
                      <FaBell size={10} /> {unreadCount}
                    </span>
                  )}
                </Link>
              )}
              <button onClick={handleLogout} className="logout-btn" type="button">
                <FaSignOutAlt size={16} /> Logout
              </button>
            </>
          ) : (
            <>
              <Link to="/hall-owner-login" className="auth-link" onClick={closeMenu}>
                <FaBuilding className="nav-icon" /> Vendors
              </Link>
              <Link to="/login" className="auth-link" onClick={closeMenu}>
                <FaSignInAlt className="nav-icon" /> Login
              </Link>
              <Link to="/signup" className="auth-link" onClick={closeMenu}>
                <FaUserPlus className="nav-icon" /> Sign Up
              </Link>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}

export default NavComponent;
