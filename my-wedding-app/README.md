# JUEYM Events — Enterprise Event Management, Booking & Marketplace Platform

**Motto:** *Join us and enjoy your moments.*

## Overview

JUEYM Events is an integrated full-stack event management, venue reservation, custom quotation, vendor onboarding, event operations, marketplace, CRM, and business analytics platform built with **React 19 + Vite + Express 5 + Socket.IO + MongoDB/Mongoose**.

## Quick Start

1. Configure environment variables (copy `/.env.example` to `.env` — never commit real secrets).
2. Install dependencies from the workspace root:
   ```bash
   npm install
   ```
3. Start the unified development server on port `3000` (Express API + Authenticated Socket.IO + Vite Middleware):
   ```bash
   npm run dev
   ```
4. Run the automated end-to-end test suite:
   ```bash
   npm test
   ```
5. Build & run for production:
   ```bash
   npm run build
   npm start
   ```
6. Run idempotent MongoDB index migrations (when `MONGODB_CONNECTION_URI` is configured):
   ```bash
   npm run migrate --workspace=my-wedding-app
   ```

## First-Run Super Administrator Setup

- On first launch (when `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSCODE` are not set in `.env`), visit `/login` and click **Claim Super Admin Account** to securely initialize the Super Administrator with your chosen password.
- Once claimed (or once environment variables are set), the bootstrap route locks automatically.
- Super Administrators can provision **Administrator**, **Event Manager**, and **Customer Support** staff accounts from the Admin Control Center (`/admin` → *Users & Staff RBAC*).

## API Surface (`/api/*` & `/api/v1/*`)

| Domain | Endpoints |
|---|---|
| **Health** | `GET /api/v1/health` |
| **Auth & RBAC** | `GET /auth/bootstrap-status`, `POST /auth/claim-super-admin`, `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `PUT /auth/profile`, `POST /auth/wishlist`, `POST /auth/forgot-password`, `POST /auth/reset-password/:token` |
| **Discovery & Bookings** | `GET /booking/locations`, `GET /booking/halls`, `GET /booking/services`, `GET /booking/availability/:hallId/:date`, `POST /booking/create`, `GET /booking/my-bookings`, `GET /booking/all`, `PUT /booking/confirm/:bookingId`, `PUT /booking/:id/status`, `POST /booking/:id/cancel`, `POST /booking/:id/reschedule` |
| **Quotations** | `POST /quotations/request`, `GET /quotations`, `PUT /quotations/:id/prepare`, `POST /quotations/:id/respond` |
| **Payments & Invoices** | `GET /payments/config`, `POST /payments/create-payment-intent`, `POST /payments/verify-and-settle`, `POST /payments/webhook`, `GET /payments/my-history`, `GET /payments/invoice/:id`, `GET /payments/all`, `PUT /payments/refunds/:id/process` |
| **Vendor & Hall Portal** | `POST /owner/signup`, `POST /owner/login`, `GET /owner/dashboard`, `GET /owner/hall/:ownerId`, `PUT /owner/hall/:hallId`, `POST /owner/hall/:hallId/block-date`, `GET /owner/bookings/:hallId` |
| **Event Operations** | `GET /operations/workspaces`, `PUT /operations/workspaces/:id`, `POST /operations/workspaces/:id/tasks`, `PUT /operations/tasks/:taskId`, `POST /operations/workspaces/:id/expenses` |
| **Marketplace & Orders** | `GET /store/products`, `POST /store/products`, `PUT /store/products/:id`, `DELETE /store/products/:id`, `GET /store/categories`, `POST /store/categories`, `GET /store/coupons/validate`, `POST /orders/create`, `GET /orders/my-orders`, `GET /orders/all`, `PUT /orders/:id/status`, `POST /orders/:id/return` |
| **CRM, Support & Alerts** | `GET/POST /crm/leads`, `PUT /crm/leads/:id`, `GET/POST /crm/tickets`, `POST /crm/tickets/:id/reply`, `GET /crm/notifications`, `PUT /crm/notifications/:id/read`, `PUT /crm/notifications/read-all` |
| **Enterprise Admin & CMS** | `GET /admin/overview`, `GET /admin/users`, `POST /admin/staff`, `PUT /admin/users/:id/status`, `GET /admin/vendors`, `PUT /admin/vendors/:id/verify`, `GET/POST /admin/coupons`, `GET/PUT /admin/settings`, `GET /admin/audit-logs`, `GET /admin/export/bookings.csv`, `GET /admin/cms/:slug` |
| **Preserved Legacy Modules** | `/vip/*`, `/vip/management/*`, `/contact/*`, `/decoration/*`, `/exclusive/*`, `/photography/*`, `/reviews/*`, `/messages/*`, `/queries/*` |

## Security Highlights

- Removed hardcoded Stripe secret key from `backend/routes/paymentRoutes.cjs` (all payment secrets read strictly from `process.env.STRIPE_SECRET_KEY` and `process.env.STRIPE_WEBHOOK_SECRET`).
- Replaced plaintext hall owner passwords and `'owner_jwt_placeholder'` with `bcryptjs` hashing (cost 12) and signed JWTs.
- Remediated `localStorage` JWT storage; frontend keeps Access JWT strictly in memory with HttpOnly `SameSite=None; Secure; Partitioned` refresh token rotation and CSRF header checks.
- Removed unhashed password-reset token disclosure from `/forgot-password`.
- Enforced server-side pricing validation, atomic double-booking locks, resource ownership isolation, Helmet security headers, rate limiting, and NoSQL operator sanitization.
