const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const path = require("path");
const http = require("http");
const { Server } = require("socket.io");

const dataStore = require("./services/dataStore.cjs");
const { verifyAccessToken } = require("./config/security.cjs");
const { isAdminRole } = require("./config/rbac.cjs");
const { sanitizeRequestMiddleware, errorHandler } = require("./middleware/errorHandler.cjs");

// Routes
const authRoutes = require("./routes/authRoutes.cjs");
const contactRoutes = require("./routes/contactRoutes.cjs");
const exclusiveServiceRoutes = require("./routes/exclusiveServiceRoutes.cjs");
const decorationServiceRoute = require("./routes/decorationServiceRoute.cjs");
const queryRoutes = require("./routes/queryRoutes.cjs");
const photographyRoutes = require("./routes/photographyRoutes.cjs");
const reviewRoutes = require("./routes/reviewRoutes.cjs");
const ownerRoutes = require("./routes/ownerRoutes.cjs");
const bookingRoutes = require("./routes/bookingRoutes.cjs");
const quotationRoutes = require("./routes/quotationRoutes.cjs");
const paymentRoutes = require("./routes/paymentRoutes.cjs");
const operationsRoutes = require("./routes/operationsRoutes.cjs");
const crmRoutes = require("./routes/crmRoutes.cjs");
const adminRoutes = require("./routes/adminRoutes.cjs");
const vipRoutes = require("./routes/vipRoutes.cjs");
const vipManagementRoutes = require("./routes/vipManagementRoutes.cjs");
const messageRoutes = require("./routes/messageRoute.cjs");
const storeRoutes = require("./routes/storeRoutes.cjs");
const orderRoutes = require("./routes/orderRoutes.cjs");

async function createApp({ enableRateLimit = true } = {}) {
  await dataStore.initDataStore();

  const app = express();
  app.set("trust proxy", 1);

  // Security headers (allow iframe embedding for AI Studio preview; no X-Frame-Options)
  app.use(
    helmet({
      frameguard: false,
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );

  app.use(compression());
  app.use(cookieParser());

  // Strict origin reflection (never wildcard * with credentials)
  const allowedOrigins = new Set(
    [
      process.env.FRONTEND_ORIGIN,
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:5173",
    ].filter(Boolean)
  );

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (allowedOrigins.has(origin) || origin.endsWith(".run.app") || origin.endsWith(".googleusercontent.com")) {
          return cb(null, true);
        }
        return cb(null, false);
      },
      credentials: true,
    })
  );

  // Stripe webhook requires raw body BEFORE express.json
  app.use("/api/payments/webhook", express.raw({ type: "application/json" }));
  app.use("/api/v1/payments/webhook", express.raw({ type: "application/json" }));

  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: true, limit: "2mb" }));
  app.use(sanitizeRequestMiddleware);

  // Rate limiting on auth & API routes
  if (enableRateLimit) {
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 60,
      standardHeaders: true,
      legacyHeaders: false,
      message: { success: false, message: "Too many authentication requests. Please wait and retry." },
    });
    const apiLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 1000,
      standardHeaders: true,
      legacyHeaders: false,
    });
    app.use("/api/auth", authLimiter);
    app.use("/api/v1/auth", authLimiter);
    app.use("/api", apiLimiter);
  }

  // Static uploads (confined strictly to backend/uploads)
  const uploadsDir = path.resolve(__dirname, "uploads");
  app.use("/uploads", express.static(uploadsDir, { fallthrough: true }));

  // Create HTTP server & Authenticated Socket.IO
  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, cb) => cb(null, true),
      credentials: true,
    },
  });

  // Authenticate Socket.IO connections & isolate rooms by user & role
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) {
      socket.user = null;
      return next(); // Allow public catalog room only (no confidential rooms)
    }
    try {
      const decoded = verifyAccessToken(token);
      socket.user = {
        _id: String(decoded._id),
        name: decoded.name,
        role: decoded.role,
      };
      return next();
    } catch {
      socket.user = null;
      return next();
    }
  });

  io.on("connection", (socket) => {
    socket.join("public:catalog");

    if (socket.user) {
      socket.join(`user:${socket.user._id}`);
      socket.join(`vip:${socket.user._id}`);
      if (isAdminRole(socket.user.role)) {
        socket.join("role:admin");
      }
      if (socket.user.role === "event_manager") {
        socket.join("role:operations");
      }
      if (socket.user.role === "support") {
        socket.join("role:support");
      }
    }

    // Authenticated VIP chat handler — persists in store and emits only to authorized room + admins
    socket.on("vipChatMessage", (msg) => {
      if (!socket.user || !msg?.text) return;
      const room = isAdminRole(socket.user.role) && msg.room ? msg.room : `vip:${socket.user._id}`;
      const saved = dataStore.insert("messages", {
        room,
        userId: socket.user._id,
        senderName: socket.user.name,
        senderRole: socket.user.role,
        text: String(msg.text).slice(0, 1000),
      });
      io.to(room).emit("vipChatUpdate", saved);
      io.to("role:admin").emit("vipChatUpdate", saved);
    });
  });

  app.set("io", io);
  app.use((req, res, next) => {
    req.io = io;
    next();
  });

  // Health & API Docs endpoints
  const healthHandler = (req, res) => {
    res.json({
      success: true,
      service: "JUEYM Events Enterprise Platform",
      status: "healthy",
      storageMode: dataStore.isMongoConnected() ? "mongodb" : "persistent_local_store",
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  };
  app.get("/api/health", healthHandler);
  app.get("/api/v1/health", healthHandler);

  // Mount routes under BOTH /api/* (backward-compatible) and /api/v1/* (versioned enterprise API)
  const mountRoutes = (prefix) => {
    app.use(`${prefix}/auth`, authRoutes);
    app.use(`${prefix}/contact`, contactRoutes);
    app.use(`${prefix}/exclusive`, exclusiveServiceRoutes);
    app.use(`${prefix}/decoration`, decorationServiceRoute);
    app.use(`${prefix}/queries`, queryRoutes);
    app.use(`${prefix}/photography`, photographyRoutes);
    app.use(`${prefix}/reviews`, reviewRoutes);
    app.use(`${prefix}/owner`, ownerRoutes);
    app.use(`${prefix}/booking`, bookingRoutes);
    app.use(`${prefix}/quotations`, quotationRoutes);
    app.use(`${prefix}/payments`, paymentRoutes);
    app.use(`${prefix}/operations`, operationsRoutes);
    app.use(`${prefix}/crm`, crmRoutes);
    app.use(`${prefix}/admin`, adminRoutes);
    app.use(`${prefix}/vip`, vipRoutes);
    app.use(`${prefix}/vip/management`, vipManagementRoutes);
    app.use(`${prefix}/messages`, messageRoutes);
    app.use(`${prefix}/store`, storeRoutes);
    app.use(`${prefix}/orders`, orderRoutes);
  };

  mountRoutes("/api");
  mountRoutes("/api/v1");

  // 404 handler strictly for /api/* routes (SPA fallback handles everything else)
  app.use("/api", (req, res) => {
    res.status(404).json({ success: false, message: `API endpoint not found: ${req.method} ${req.originalUrl}` });
  });

  app.use(errorHandler);

  return { app, httpServer, io };
}

module.exports = { createApp };
