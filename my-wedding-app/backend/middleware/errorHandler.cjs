const { sanitizeInput } = require("../config/security.cjs");

function sanitizeRequestMiddleware(req, res, next) {
  if (req.body && typeof req.body === "object") {
    req.body = sanitizeInput(req.body);
  }
  if (req.query && typeof req.query === "object") {
    for (const key of Object.keys(req.query)) {
      if (key.startsWith("$") || key === "__proto__") {
        delete req.query[key];
      }
    }
  }
  next();
}

function validateBody(zodSchema) {
  return (req, res, next) => {
    const result = zodSchema.safeParse(req.body);
    if (!result.success) {
      const details = result.error.issues.map((i) => `${i.path.join(".") || "field"}: ${i.message}`);
      return res.status(400).json({
        success: false,
        message: "Validation failed.",
        errors: details,
      });
    }
    req.validatedBody = result.data;
    next();
  };
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  const statusCode = err.statusCode || (err.name === "ValidationError" ? 400 : 500);
  const isProd = process.env.NODE_ENV === "production";

  if (statusCode >= 500) {
    console.error(`[Server Error] ${req.method} ${req.originalUrl}:`, err.message);
  }

  return res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 && isProd ? "Internal server error" : err.message || "Request failed",
  });
}

module.exports = {
  sanitizeRequestMiddleware,
  validateBody,
  errorHandler,
};
