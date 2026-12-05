import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import "./App.css";

import NavComponent from "./components/NavComponent";
import Footer from "./components/Footer";
import NotFound from "./components/NotFound";
import LogoIntro from "./components/LogoIntro";
import MainBookingView from "./components/BookingModule/MainBookingView";
import VIPQuickLink from "./components/VIPQuickLink";
import StoreQuickLink from "./components/StoreQuickLink";
import FloatingCartButton from "./components/FloatingCartButton";

import StoreFront from "./components/EventStore/StoreFront";
import CartPage from "./components/EventStore/CartPage";
import CheckoutPage from "./components/EventStore/CheckoutPage";

import HomeComp from "./pages/HomeComp";
import AboutComp from "./pages/AboutComp";
import BlogComp from "./pages/BlogComp";
import ContactComp from "./pages/ContactComp";
import Login from "./pages/Login";
import SignUp from "./pages/SignUp";
import Dashboard from "./pages/Dashboard";
import DiscoveryHub from "./pages/DiscoveryHub";
import QuotationBuilderPage from "./pages/QuotationBuilderPage";
import OperationsPortal from "./pages/OperationsPortal";
import PolicyPage from "./pages/PolicyPage";
import ExclusiveOffers from "./pages/ExclusiveOffers";
import ExclusiveServicesComp from "./pages/ExclusiveServicesComp";
import DecorationServiceComp from "./pages/DecorationServiceComp";
import PhotographyServiceComp from "./pages/PhotographyServiceComp";
import VIPWeddingServiceComp from "./pages/VIPWeddingServiceComp";
import ForgotPassword from "./pages/ForgotPassword";
import CustomerReviewsPage from "./pages/CustomerReviewsPage";
import ReviewContainerPage from "./pages/ReviewContainerPage";
import ResetPassword from "./pages/ResetPassword";
import OrdersPage from "./pages/OrdersPage";

import OwnerAuth from "./pages/Owner/OwnerAuth";
import OwnerDashboard from "./pages/Owner/OwnerDashboard";

import HyderabadComp from "./pages/locations/HyderabadComp";
import TirupatiComp from "./pages/locations/TirupatiComp";
import VijayawadaComp from "./pages/locations/VijayawadaComp";

import AdminLayout from "./admin/AdminLayout";
import AdminDashboard from "./admin/AdminDashboard";
import AdminStoreManagement from "./admin/AdminStoreManagement";

import { AuthProvider, useAuth } from "./context/AuthContext";
import { CartProvider } from "./context/CartContext";

const ProtectedRoute = ({ children }) => {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? children : <Navigate to="/login" replace />;
};

const AdminRoute = ({ children }) => {
  const { isAuthenticated, isAdmin } = useAuth();
  return isAuthenticated && isAdmin ? children : <Navigate to="/login" replace />;
};

const OwnerRoute = ({ children }) => {
  const { isAuthenticated, isVendor, isAdmin } = useAuth();
  return isAuthenticated && (isVendor || isAdmin) ? children : <Navigate to="/hall-owner-login" replace />;
};

const OperationsRoute = ({ children }) => {
  const { isAuthenticated, isEventManager, isAdmin } = useAuth();
  return isAuthenticated && (isEventManager || isAdmin) ? children : <Navigate to="/login" replace />;
};

const MainLayout = ({ children }) => (
  <>
    <NavComponent />
    <main className="main-content">{children}</main>
    <Footer />
  </>
);

function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <LogoIntro />
        <Router>
          <VIPQuickLink />
          <StoreQuickLink />
          <FloatingCartButton />

          <Routes>
            {/* Public Pages */}
            <Route path="/" element={<MainLayout><HomeComp /></MainLayout>} />
            <Route path="/discover" element={<MainLayout><DiscoveryHub /></MainLayout>} />
            <Route path="/quotations" element={<MainLayout><QuotationBuilderPage /></MainLayout>} />
            <Route path="/about" element={<MainLayout><AboutComp /></MainLayout>} />
            <Route path="/blog" element={<MainLayout><BlogComp /></MainLayout>} />
            <Route path="/contact" element={<MainLayout><ContactComp /></MainLayout>} />
            <Route path="/customer-reviews" element={<MainLayout><CustomerReviewsPage /></MainLayout>} />

            {/* Legal & FAQ CMS Pages */}
            <Route path="/faq" element={<MainLayout><PolicyPage slug="faq" /></MainLayout>} />
            <Route path="/privacy-policy" element={<MainLayout><PolicyPage slug="privacy-policy" /></MainLayout>} />
            <Route path="/terms" element={<MainLayout><PolicyPage slug="terms-and-conditions" /></MainLayout>} />
            <Route path="/cancellation-policy" element={<MainLayout><PolicyPage slug="cancellation-policy" /></MainLayout>} />

            {/* Locations */}
            <Route path="/hyderabad" element={<MainLayout><HyderabadComp /></MainLayout>} />
            <Route path="/tirupati" element={<MainLayout><TirupatiComp /></MainLayout>} />
            <Route path="/vijayawada" element={<MainLayout><VijayawadaComp /></MainLayout>} />

            {/* Auth */}
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<SignUp />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password/:token" element={<ResetPassword />} />
            <Route path="/hall-owner-signup" element={<MainLayout><OwnerAuth type="signup" /></MainLayout>} />
            <Route path="/hall-owner-login" element={<MainLayout><OwnerAuth type="login" /></MainLayout>} />

            {/* Vendor Portal */}
            <Route
              path="/owner/dashboard"
              element={<OwnerRoute><MainLayout><OwnerDashboard /></MainLayout></OwnerRoute>}
            />

            {/* Event Operations Portal */}
            <Route
              path="/operations"
              element={<OperationsRoute><MainLayout><OperationsPortal /></MainLayout></OperationsRoute>}
            />

            {/* Protected Customer Routes */}
            <Route
              path="/vip-wedding"
              element={<ProtectedRoute><MainLayout><VIPWeddingServiceComp /></MainLayout></ProtectedRoute>}
            />
            <Route
              path="/dashboard"
              element={<ProtectedRoute><MainLayout><Dashboard /></MainLayout></ProtectedRoute>}
            />
            <Route
              path="/bookings"
              element={<MainLayout><MainBookingView /></MainLayout>}
            />
            <Route
              path="/submit-review"
              element={<ProtectedRoute><MainLayout><ReviewContainerPage /></MainLayout></ProtectedRoute>}
            />

            {/* Services */}
            <Route path="/exclusive-services" element={<MainLayout><ExclusiveServicesComp /></MainLayout>} />
            <Route path="/exclusive" element={<Navigate to="/exclusive-services" replace />} />
            <Route path="/decoration" element={<MainLayout><DecorationServiceComp /></MainLayout>} />
            <Route path="/photography" element={<MainLayout><PhotographyServiceComp /></MainLayout>} />
            <Route path="/exclusive-offers" element={<MainLayout><ExclusiveOffers /></MainLayout>} />

            {/* Event Store */}
            <Route path="/store" element={<MainLayout><StoreFront /></MainLayout>} />
            <Route path="/cart" element={<MainLayout><CartPage /></MainLayout>} />
            <Route path="/checkout" element={<MainLayout><CheckoutPage /></MainLayout>} />
            <Route path="/orders" element={<MainLayout><OrdersPage /></MainLayout>} />

            {/* Enterprise Admin Portal */}
            <Route path="/admin" element={<AdminRoute><AdminLayout /></AdminRoute>}>
              <Route index element={<AdminDashboard />} />
              <Route path="store" element={<AdminStoreManagement />} />
            </Route>

            {/* 404 */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Router>
      </CartProvider>
    </AuthProvider>
  );
}

export default App;
