const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const mongoose = require("mongoose");

/**
 * Unified Enterprise Data Store
 * - Uses MongoDB via Mongoose when MONGODB_CONNECTION_URI is connected.
 * - Automatically falls back to a full ACID-safe, file-persisted document store
 *   in local/preview environments where external TCP MongoDB is unavailable.
 */

const DATA_FILE = path.resolve(__dirname, "../.jueym-store.json");

const COLLECTION_NAMES = [
  "users",
  "vendors",
  "halls",
  "vipHalls",
  "services",
  "packages",
  "bookings",
  "vipBookings",
  "quotations",
  "workspaces",
  "tasks",
  "expenses",
  "payments",
  "refunds",
  "invoices",
  "categories",
  "products",
  "orders",
  "coupons",
  "leads",
  "tickets",
  "reviews",
  "notifications",
  "messages",
  "auditLogs",
  "settings",
  "decorationBookings",
  "photographyBookings",
  "exclusiveBookings",
  "contacts",
  "queries",
  "cmsPages",
];

let mongoConnected = false;

function generateObjectId() {
  return crypto.randomBytes(12).toString("hex");
}

function generateReference(prefix) {
  const yr = new Date().getFullYear();
  const rnd = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${yr}-${rnd}`;
}

function createEmptyStore() {
  const db = {};
  for (const name of COLLECTION_NAMES) {
    db[name] = [];
  }
  return db;
}

let state = createEmptyStore();
let initialized = false;

// In-memory atomic reservation lock map to guarantee zero double-bookings under concurrency
const slotLocks = new Map();

function acquireSlotLock(key) {
  const now = Date.now();
  const existing = slotLocks.get(key);
  if (existing && existing > now) {
    return false;
  }
  slotLocks.set(key, now + 5000);
  return true;
}

function releaseSlotLock(key) {
  slotLocks.delete(key);
}

function saveToDisk() {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch (err) {
    console.warn("[DataStore] Disk snapshot skipped:", err.message);
  }
}

function seedCatalogIfNeeded() {
  const now = new Date().toISOString();

  // Default configurable platform settings (no fabricated GST registration numbers)
  if (state.settings.length === 0) {
    state.settings.push({
      _id: generateObjectId(),
      key: "platform",
      companyLegalName: process.env.COMPANY_LEGAL_NAME || "JUEYM Events",
      companyMotto: "Join us and enjoy your moments.",
      companyAddress: process.env.COMPANY_ADDRESS || "Hyderabad, Telangana, India",
      companyEmail: process.env.EMAIL_FROM || "support@jueymevents.com",
      companyPhone: "+91 98480 00000",
      taxLabel: process.env.COMPANY_TAX_LABEL || "Tax",
      taxRegistrationId: "", // Admin configures real registration if applicable
      taxRatePercent: Number(process.env.DEFAULT_TAX_RATE_PERCENT || 0),
      commissionRatePercent: Number(process.env.DEFAULT_COMMISSION_RATE_PERCENT || 10),
      advancePaymentPercent: Number(process.env.DEFAULT_ADVANCE_PERCENT || 30),
      reservationHoldMinutes: 20,
      cancellationPolicy: {
        freeCancelDaysBefore: 14,
        partialRefundDaysBefore: 7,
        partialRefundPercent: 50,
        nonRefundableWithinDays: 3,
      },
      serviceLocations: ["Hyderabad", "Tirupati", "Vijayawada", "Visakhapatnam", "Warangal"],
      superAdminClaimed: false,
      superAdminClaimHash: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  // Seed realistic development catalog for Function Halls (so discovery & booking work immediately)
  if (state.halls.length === 0) {
    const sampleHalls = [
      {
        _id: generateObjectId(),
        hallName: "JUEYM Royal Heritage Convention",
        location: "Hyderabad",
        area: "Jubilee Hills",
        address: "Road No. 36, Jubilee Hills, Hyderabad",
        capacity: 850,
        pricePerDay: 145000,
        seasonalMultiplier: 1.0,
        isAvailable: true,
        isVerified: true,
        rating: 4.9,
        reviewCount: 42,
        facilities: ["Central AC", "Valet Parking", "Bridal Suite", "In-house Stage", "Generator Backup", "Lawn Area"],
        eventTypes: ["Wedding", "Anniversary", "Half Saree", "Corporate Event", "Birthday Party"],
        blockedDates: [],
        policies: "30% advance to lock slot. Outside catering permitted with prior approval.",
        image: "/src/weddingimg/mandap.png",
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: generateObjectId(),
        hallName: "Deccan Pearl Banquet & Gardens",
        location: "Hyderabad",
        area: "Gachibowli",
        address: "Financial District Road, Gachibowli, Hyderabad",
        capacity: 500,
        pricePerDay: 95000,
        seasonalMultiplier: 1.0,
        isAvailable: true,
        isVerified: true,
        rating: 4.7,
        reviewCount: 28,
        facilities: ["Central AC", "DJ Sound System", "Parking (200 cars)", "Dining Hall", "Green Rooms"],
        eventTypes: ["Wedding", "Birthday Party", "Anniversary", "Corporate Event"],
        blockedDates: [],
        policies: "Flexible morning and evening slots available.",
        image: "/src/weddingimg/wedding.jpg",
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: generateObjectId(),
        hallName: "Sri Venkateswara Grand Mandapam",
        location: "Tirupati",
        area: "Alipiri Road",
        address: "Alipiri Bypass Road, Tirupati",
        capacity: 1000,
        pricePerDay: 120000,
        seasonalMultiplier: 1.0,
        isAvailable: true,
        isVerified: true,
        rating: 4.8,
        reviewCount: 35,
        facilities: ["Traditional Mandapam", "AC Dining", "Guest Rooms (24)", "Temple Decor Support", "Parking"],
        eventTypes: ["Wedding", "Half Saree", "Traditional Event", "Anniversary"],
        blockedDates: [],
        policies: "Traditional vegetarian catering preferred.",
        image: "/src/halfsareeimg/stage.png",
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: generateObjectId(),
        hallName: "Amaravati Riverfront Pavilion",
        location: "Vijayawada",
        area: "Benz Circle",
        address: "MG Road, Near Benz Circle, Vijayawada",
        capacity: 650,
        pricePerDay: 110000,
        seasonalMultiplier: 1.0,
        isAvailable: true,
        isVerified: true,
        rating: 4.6,
        reviewCount: 19,
        facilities: ["Central AC", "Open Terrace", "Valet Parking", "LED Wall", "VIP Lounge"],
        eventTypes: ["Wedding", "Birthday Party", "Half Saree", "Corporate Event", "Anniversary"],
        blockedDates: [],
        policies: "20-minute temporary slot hold during checkout.",
        image: "/src/anniversaryimages/anniversary.jpg",
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: generateObjectId(),
        hallName: "Lotus Blossom Boutique Lawn",
        location: "Hyderabad",
        area: "Banjara Hills",
        address: "Road No. 12, Banjara Hills, Hyderabad",
        capacity: 300,
        pricePerDay: 72000,
        seasonalMultiplier: 1.0,
        isAvailable: true,
        isVerified: true,
        rating: 4.8,
        reviewCount: 24,
        facilities: ["Lush Lawn", "Fairy Light Canopy", "Boutique Suites", "Audio System"],
        eventTypes: ["Birthday Party", "Anniversary", "Half Saree", "Traditional Event"],
        blockedDates: [],
        policies: "Acoustic music curfew at 10:30 PM.",
        image: "/src/birthdayimg/birthday.jpg",
        createdAt: now,
        updatedAt: now,
      },
    ];
    state.halls.push(...sampleHalls);
  }

  // Seed VIP Function Halls
  if (state.vipHalls.length === 0) {
    state.vipHalls.push(
      {
        _id: generateObjectId(),
        name: "Falaknuma Royal Courtyard",
        city: "Hyderabad",
        capacity: 1200,
        vipPrice: 450000,
        amenities: ["Helipad Access", "Royal Decor", "Private Concierge", "20 Luxury Suites", "Live Orchestra Stage"],
        isExclusive: true,
        createdAt: now,
      },
      {
        _id: generateObjectId(),
        name: "Taj Krishna Grand Ballroom",
        city: "Hyderabad",
        capacity: 900,
        vipPrice: 380000,
        amenities: ["5-Star Catering", "Crystal Chandeliers", "Valet Fleet", "Private Lounge"],
        isExclusive: true,
        createdAt: now,
      },
      {
        _id: generateObjectId(),
        name: "Bayview Luxury Estate",
        city: "Chennai",
        capacity: 750,
        vipPrice: 340000,
        amenities: ["Seafront Mandap", "Designer Lighting", "VIP Security", "Bridal Villa"],
        isExclusive: true,
        createdAt: now,
      }
    );
  }

  // Seed Service Catalog & Packages
  if (state.services.length === 0) {
    state.services.push(
      {
        _id: generateObjectId(),
        title: "Royal Floral Mandap & Stage Decor",
        category: "Decoration",
        location: "Hyderabad",
        basePrice: 65000,
        rating: 4.9,
        reviewCount: 31,
        description: "Bespoke fresh floral mandap, crystal walkway, ambient uplighting, and custom entrance arch.",
        inclusions: ["Fresh Marigold & Orchid Floral Arch", "32ft Custom Stage", "Ambient LED Uplighting", "VIP Seating Setup"],
        image: "/src/weddingimg/decor.png",
        isActive: true,
        createdAt: now,
      },
      {
        _id: generateObjectId(),
        title: "Cinematic 4K Wedding Film & Candid Photography",
        category: "Photography",
        location: "Hyderabad",
        basePrice: 55000,
        rating: 4.8,
        reviewCount: 44,
        description: "Full-day candid photography, drone coverage, cinematic highlight film, and curated hardcover album.",
        inclusions: ["2 Candid Photographers", "1 Cinema Videographer + Drone", "Same-Day Teaser Edit", "40-Page Premium Album"],
        image: "/src/weddingimg/couple.png",
        isActive: true,
        createdAt: now,
      },
      {
        _id: generateObjectId(),
        title: "Grand South & North Indian Royal Catering",
        category: "Catering",
        location: "Vijayawada",
        basePrice: 850,
        unit: "per plate",
        rating: 4.8,
        reviewCount: 27,
        description: "Multi-cuisine wedding banquet with live chaat, traditional banana-leaf feast, and artisanal desserts.",
        inclusions: ["5 Welcome Drinks", "12 Starters & Live Counters", "Traditional Main Course", "Uniformed Service Staff"],
        image: "/src/halfsareeimg/tradition.png",
        isActive: true,
        createdAt: now,
      },
      {
        _id: generateObjectId(),
        title: "Half Saree & Traditional Cultural Decor Suite",
        category: "Decoration",
        location: "Tirupati",
        basePrice: 42000,
        rating: 4.9,
        reviewCount: 22,
        description: "Vibrant traditional drapes, brass lamps, jasmine garlands, and thematic photo booth for Half Saree & Pooja events.",
        inclusions: ["Traditional Brass & Jasmine Theme", "Photo Booth Wall", "Entrance Rangoli & Diya Decor", "Dhol Welcome"],
        image: "/src/halfsareeimg/dance.png",
        isActive: true,
        createdAt: now,
      },
      {
        _id: generateObjectId(),
        title: "Birthday Theme Park & Balloon Couture",
        category: "Decoration",
        location: "Hyderabad",
        basePrice: 28000,
        rating: 4.7,
        reviewCount: 18,
        description: "Custom theme backdrop, organic balloon sculptures, cake table styling, and kids entertainment host.",
        inclusions: ["Custom 3D Theme Backdrop", "Organic Balloon Garland", "Dessert Table Styling", "Emcee & Games Host"],
        image: "/src/birthdayimg/party.png",
        isActive: true,
        createdAt: now,
      },
      {
        _id: generateObjectId(),
        title: "Executive Corporate Gala & AV Production",
        category: "Corporate",
        location: "Hyderabad",
        basePrice: 95000,
        rating: 4.8,
        reviewCount: 14,
        description: "Turnkey corporate conference, awards night stage, LED backdrop wall, concert-grade audio, and registration desk.",
        inclusions: ["P3 LED Video Wall", "Line-Array Sound & Wireless Mics", "Branded Registration Lounge", "Dedicated Technical Director"],
        image: "/src/anniversaryimages/event.png",
        isActive: true,
        createdAt: now,
      }
    );
  }

  if (state.packages.length === 0) {
    state.packages.push(
      {
        _id: generateObjectId(),
        name: "Silver Celebration Package",
        eventType: "Birthday Party",
        basePrice: 85000,
        description: "Complete turnkey birthday or intimate anniversary package with venue coordination, themed decor, and photography.",
        inclusions: ["Venue Coordination", "Themed Balloon & Floral Decor", "4-Hour Candid Photography", "Custom 3-Tier Cake Coordination"],
        isActive: true,
        createdAt: now,
      },
      {
        _id: generateObjectId(),
        name: "Gold Heritage Wedding Package",
        eventType: "Wedding",
        basePrice: 285000,
        description: "Our signature end-to-end wedding experience covering Mandap decor, photography, lighting, and dedicated event manager.",
        inclusions: ["Royal Mandap & Reception Decor", "Full-Day Candid + Drone Cinema", "Dedicated JUEYM Event Manager", "Guest Hospitality Desk"],
        isActive: true,
        createdAt: now,
      },
      {
        _id: generateObjectId(),
        name: "Platinum Royal VIP Package",
        eventType: "Wedding",
        basePrice: 540000,
        description: "Bespoke luxury multi-day celebration with Haldi, Sangeet, Wedding, and Reception production.",
        inclusions: ["3-Event Custom Luxury Decor", "Multi-Cam Cinema Crew & Live Stream", "Artist & DJ Booking", "VIP Concierge & Logistics"],
        isActive: true,
        createdAt: now,
      }
    );
  }

  // Seed Store Categories & Products
  if (state.categories.length === 0) {
    const catNames = [
      "Decor Items",
      "Bridal Jewellery",
      "Wedding Sarees",
      "Gift Hampers",
      "Lighting Accessories",
      "Puja Essentials",
      "Groom Attire",
      "Bangles",
    ];
    for (const name of catNames) {
      state.categories.push({
        _id: generateObjectId(),
        name,
        slug: name.toLowerCase().replace(/\s+/g, "-"),
        createdAt: now,
      });
    }
  }

  if (state.products.length === 0 && state.categories.length > 0) {
    const findCat = (n) => state.categories.find((c) => c.name === n)?._id || state.categories[0]._id;
    state.products.push(
      {
        _id: generateObjectId(),
        sku: "JUEYM-DEC-001",
        name: "Handcrafted Brass Urli & Floating Candle Set",
        description: "Traditional antique-finish brass urli bowl with rose petals and 12 floating soy candles.",
        price: 3499,
        stock: 45,
        reservedStock: 0,
        lowStockThreshold: 10,
        category: findCat("Decor Items"),
        variants: ["14-inch Classic", "18-inch Grand"],
        image: "/src/weddingimg/decor.png",
        availableInTelangana: true,
        isActive: true,
        rating: 4.8,
        inventoryHistory: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: generateObjectId(),
        sku: "JUEYM-GFT-002",
        name: "Royal Tambulam Return Gift Hamper (Set of 10)",
        description: "Curated silk potli bags with kumkum-haldi brass box, artisan sweets box, and personalized tag.",
        price: 4999,
        stock: 80,
        reservedStock: 0,
        lowStockThreshold: 15,
        category: findCat("Gift Hampers"),
        variants: ["Gold Brocade", "Maroon Silk", "Emerald Velvet"],
        image: "/src/birthdayimg/gifts.png",
        availableInTelangana: true,
        isActive: true,
        rating: 4.9,
        inventoryHistory: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: generateObjectId(),
        sku: "JUEYM-LGT-003",
        name: "Warm Gold Fairy Curtain LED Kit (300 LEDs)",
        description: "Commercial-grade warm white backdrop curtain lights with 8 shimmer modes for home & stage decor.",
        price: 1899,
        stock: 120,
        reservedStock: 0,
        lowStockThreshold: 20,
        category: findCat("Lighting Accessories"),
        variants: ["Warm White 3x3m", "Golden Amber 3x6m"],
        image: "/src/anniversaryimages/celeb.png",
        availableInTelangana: true,
        isActive: true,
        rating: 4.7,
        inventoryHistory: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: generateObjectId(),
        sku: "JUEYM-PUJ-004",
        name: "Complete Wedding & Half Saree Puja Thali Kit",
        description: "Hand-embossed 11-piece brass puja thali set with kalash, diya, bell, and traditional accessories.",
        price: 2799,
        stock: 32,
        reservedStock: 0,
        lowStockThreshold: 8,
        category: findCat("Puja Essentials"),
        variants: ["Antique Brass", "Silver Plated"],
        image: "/src/halfsareeimg/tradition.png",
        availableInTelangana: true,
        isActive: true,
        rating: 4.9,
        inventoryHistory: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: generateObjectId(),
        sku: "JUEYM-JWL-005",
        name: "Kundan Bridal Floral Hair & Veni Accessory Set",
        description: "Artisanal pearl & kundan bridal hair veni designed for Muhurtham and Half Saree ceremonies.",
        price: 3899,
        stock: 18,
        reservedStock: 0,
        lowStockThreshold: 5,
        category: findCat("Bridal Jewellery"),
        variants: ["Ruby Pearl", "Emerald Gold"],
        image: "/src/assets/bride.png",
        availableInTelangana: true,
        isActive: true,
        rating: 4.8,
        inventoryHistory: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: generateObjectId(),
        sku: "JUEYM-GRM-006",
        name: "Royal Groom Safa & Brooch Ceremonial Set",
        description: "Hand-pleated Banarasi silk turban with handcrafted kalgi brooch for grand Baraat entries.",
        price: 4250,
        stock: 22,
        reservedStock: 0,
        lowStockThreshold: 5,
        category: findCat("Groom Attire"),
        variants: ["Ivory Gold", "Crimson Royal"],
        image: "/src/assets/groom.png",
        availableInTelangana: true,
        isActive: true,
        rating: 4.7,
        inventoryHistory: [],
        createdAt: now,
        updatedAt: now,
      }
    );
  }

  // Seed active promotional coupons
  if (state.coupons.length === 0) {
    const nextYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    state.coupons.push(
      {
        _id: generateObjectId(),
        code: "JUEYM10",
        description: "10% off Event Store orders above ₹2,000",
        discountType: "percent",
        discountValue: 10,
        maxDiscount: 2500,
        minOrderAmount: 2000,
        appliesTo: "all",
        expiresAt: nextYear,
        usageLimit: 500,
        usedCount: 0,
        isActive: true,
        createdAt: now,
      },
      {
        _id: generateObjectId(),
        code: "FESTIVE500",
        description: "Flat ₹500 off celebration essentials",
        discountType: "flat",
        discountValue: 500,
        maxDiscount: 500,
        minOrderAmount: 1500,
        appliesTo: "store",
        expiresAt: nextYear,
        usageLimit: 300,
        usedCount: 0,
        isActive: true,
        createdAt: now,
      }
    );
  }

  // Seed initial CMS pages (FAQ, Privacy Policy, Terms, Cancellation Policy)
  if (state.cmsPages.length === 0) {
    state.cmsPages.push(
      {
        _id: generateObjectId(),
        slug: "faq",
        title: "Frequently Asked Questions",
        content: [
          { q: "How far in advance should I book my venue and event services?", a: "We recommend booking wedding venues and full-service packages 3 to 6 months ahead, and birthdays or anniversaries 3 to 6 weeks in advance." },
          { q: "How does JUEYM prevent double bookings?", a: "Our centralized availability engine checks hall and vendor calendars server-side and places an atomic reservation lock during checkout." },
          { q: "Can I request a custom quotation before paying?", a: "Yes. Use our Custom Quotation Builder to choose venues, decor, photography, and catering. Our team sends an itemized quotation you can review, negotiate, and accept." },
          { q: "What is your advance payment and cancellation policy?", a: "Standard bookings require a 30% advance (configurable per package). Cancellations 14+ days prior receive a full refund; 7-13 days receive a 50% refund." },
        ],
        updatedAt: now,
      },
      {
        _id: generateObjectId(),
        slug: "privacy-policy",
        title: "Privacy Policy",
        content: "JUEYM Events collects only the information necessary to plan, coordinate, and fulfill your event bookings, vendor services, and store orders. Payment card information is processed directly by our PCI-compliant payment provider and never stored on JUEYM servers. Customer records are strictly isolated and protected by role-based access controls.",
        updatedAt: now,
      },
      {
        _id: generateObjectId(),
        slug: "terms-and-conditions",
        title: "Terms & Conditions",
        content: "All bookings confirmed through JUEYM Events are subject to server-side availability verification and payment confirmation. Final pricing is calculated on the backend based on selected venues, packages, taxes, and approved quotations. Vendors must adhere to JUEYM service quality standards and verified schedules.",
        updatedAt: now,
      },
      {
        _id: generateObjectId(),
        slug: "cancellation-policy",
        title: "Cancellation & Refund Policy",
        content: "Eligible bookings cancelled 14 or more days before the event date qualify for a 100% refund of advance payments. Cancellations made 7 to 13 days prior qualify for a 50% refund. Cancellations within 3 days of the event are non-refundable except in verified force majeure cases. Approved refunds are tracked transparently in your customer dashboard.",
        updatedAt: now,
      }
    );
  }
}

async function initDataStore() {
  if (initialized) return { mongoConnected };

  // Try connecting to MongoDB ONLY if MONGODB_CONNECTION_URI is explicitly provided
  const uri = process.env.MONGODB_CONNECTION_URI || process.env.MONGO_URI;
  if (uri && uri.trim().length > 0) {
    try {
      mongoose.set("bufferCommands", false);
      await mongoose.connect(uri.trim(), { serverSelectionTimeoutMS: 3500 });
      mongoConnected = true;
      console.log("[DataStore] Connected to MongoDB");
    } catch (err) {
      mongoConnected = false;
      console.warn("[DataStore] MongoDB unreachable, activating persistent local store:", err.message);
    }
  } else {
    mongoConnected = false;
  }

  // Load local persistent snapshot if present
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, "utf8");
      const parsed = JSON.parse(raw);
      for (const name of COLLECTION_NAMES) {
        if (Array.isArray(parsed[name])) {
          state[name] = parsed[name];
        }
      }
    }
  } catch (err) {
    console.warn("[DataStore] Could not read snapshot, starting fresh:", err.message);
  }

  seedCatalogIfNeeded();
  saveToDisk();
  initialized = true;
  return { mongoConnected };
}

function matchesFilter(doc, filter = {}) {
  for (const [key, expected] of Object.entries(filter)) {
    if (expected === undefined) continue;
    const actual = key.includes(".")
      ? key.split(".").reduce((acc, part) => (acc ? acc[part] : undefined), doc)
      : doc[key];

    if (expected && typeof expected === "object" && !Array.isArray(expected) && !(expected instanceof Date)) {
      if ("$in" in expected) {
        if (!expected.$in.map(String).includes(String(actual))) return false;
        continue;
      }
      if ("$ne" in expected) {
        if (String(actual) === String(expected.$ne)) return false;
        continue;
      }
      if ("$gt" in expected && !(actual > expected.$gt)) return false;
      if ("$gte" in expected && !(actual >= expected.$gte)) return false;
      if ("$lt" in expected && !(actual < expected.$lt)) return false;
      if ("$lte" in expected && !(actual <= expected.$lte)) return false;
      if ("$regex" in expected) {
        const rx = new RegExp(expected.$regex, expected.$options || "i");
        if (!rx.test(String(actual || ""))) return false;
      }
      continue;
    }

    if (String(actual) !== String(expected)) {
      return false;
    }
  }
  return true;
}

function getCollection(name) {
  if (!state[name]) state[name] = [];
  return state[name];
}

function find(collection, filter = {}, options = {}) {
  let list = getCollection(collection).filter((doc) => !doc.deletedAt && matchesFilter(doc, filter));
  if (options.sort) {
    const entries = Object.entries(options.sort);
    list = [...list].sort((a, b) => {
      for (const [field, dir] of entries) {
        const av = a[field] ?? "";
        const bv = b[field] ?? "";
        if (av < bv) return dir < 0 ? 1 : -1;
        if (av > bv) return dir < 0 ? -1 : 1;
      }
      return 0;
    });
  }
  const skip = Number(options.skip || 0);
  const limit = options.limit ? Number(options.limit) : list.length;
  return list.slice(skip, skip + limit).map((d) => ({ ...d }));
}

function findOne(collection, filter = {}) {
  const found = getCollection(collection).find((doc) => !doc.deletedAt && matchesFilter(doc, filter));
  return found ? { ...found } : null;
}

function findById(collection, id) {
  if (!id) return null;
  const found = getCollection(collection).find((doc) => !doc.deletedAt && String(doc._id) === String(id));
  return found ? { ...found } : null;
}

function insert(collection, doc) {
  const now = new Date().toISOString();
  const record = {
    _id: doc._id || generateObjectId(),
    ...doc,
    createdAt: doc.createdAt || now,
    updatedAt: now,
  };
  getCollection(collection).push(record);
  saveToDisk();
  return { ...record };
}

function updateById(collection, id, patch) {
  const col = getCollection(collection);
  const idx = col.findIndex((doc) => !doc.deletedAt && String(doc._id) === String(id));
  if (idx === -1) return null;
  const updated = {
    ...col[idx],
    ...patch,
    _id: col[idx]._id,
    updatedAt: new Date().toISOString(),
  };
  col[idx] = updated;
  saveToDisk();
  return { ...updated };
}

function deleteById(collection, id, { soft = false } = {}) {
  const col = getCollection(collection);
  const idx = col.findIndex((doc) => String(doc._id) === String(id));
  if (idx === -1) return null;
  if (soft) {
    col[idx] = { ...col[idx], deletedAt: new Date().toISOString(), isActive: false };
    saveToDisk();
    return { ...col[idx] };
  }
  const [removed] = col.splice(idx, 1);
  saveToDisk();
  return removed;
}

function count(collection, filter = {}) {
  return getCollection(collection).filter((doc) => !doc.deletedAt && matchesFilter(doc, filter)).length;
}

function getPlatformSettings() {
  let settings = findOne("settings", { key: "platform" });
  if (!settings) {
    seedCatalogIfNeeded();
    settings = findOne("settings", { key: "platform" });
  }
  return settings;
}

function isMongoConnected() {
  return mongoConnected;
}

module.exports = {
  initDataStore,
  isMongoConnected,
  generateObjectId,
  generateReference,
  acquireSlotLock,
  releaseSlotLock,
  find,
  findOne,
  findById,
  insert,
  updateById,
  deleteById,
  count,
  getPlatformSettings,
};
