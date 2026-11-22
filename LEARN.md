# 🎓 PrintNest — SaaS Architecture & Developer Learning Guide

Welcome to the **PrintNest** learning guide! The platform uses the existing PrintOnlineQR shop flow as its product reference and expands it for multi-tenant shop operations.

---

## 📑 Table of Contents
1. [Platform Overview & SaaS Philosophy](#1-platform-overview--saas-philosophy)
2. [Multi-Tenant Architecture](#2-multi-tenant-architecture)
3. [The Pure White & Royal Blue Design System](#3-the-pure-white--royal-blue-design-system)
4. [Customer Portal & Features](#4-customer-portal--features)
5. [Merchant (Shop Owner) Experience & 3-Day Trial](#5-merchant-shop-owner-experience--3-day-trial)
6. [SuperAdmin Master Console](#6-superadmin-master-console)
7. [Desktop Print Agent & Spooler Integration](#7-desktop-print-agent--spooler-integration)
8. [Folder & File Anatomy](#8-folder--file-anatomy)
9. [Complete API Endpoints Reference](#9-complete-api-endpoints-reference)
10. [Step-by-Step Data Flow & Life of an Order](#10-step-by-step-data-flow--life-of-an-order)
11. [How to Run and Test Everything](#11-how-to-run-and-test-everything)

---

## 1. Platform Overview & SaaS Philosophy

**PrintNest** helps independent print shops manage customer print jobs and local shop operations:
- **For Customers:** Scan a shop QR code, upload a PDF, choose print preferences, review a server-calculated quote, select the available pay-at-counter option, and track the order.
- **For Merchants (Shop Owners):** Register a shop, manage settings and print pricing, pair the Windows print agent, monitor connected printers, and manage shop orders and supplies.
- **For the Platform Owner (Super Admin):** Review registered shops, inspect shop order and paid-revenue summaries, extend trials, assign plans, and suspend shops. Plan assignments are local metadata; recurring subscription billing is not integrated.

---

## 2. Multi-Tenant Architecture

```
                                ┌───────────────────────────────────────────┐
                                │          SuperAdmin Master Console        │
                                │              (/super-admin)               │
                                └─────────────────────┬─────────────────────┘
                                                      │
                       ┌──────────────────────────────┴──────────────────────────────┐
                       │                                                             │
        ┌──────────────▼─────────────┐                                ┌──────────────▼─────────────┐
        │  Merchant Shop 1 (Admin)   │                                │  Merchant Shop 2 (Admin)   │
        │   Smart Printing & Xerox   │                                │    Apex Digital Prints     │
        │          (/admin)          │                                │          (/admin)          │
        └──────────────┬─────────────┘                                └──────────────┬─────────────┘
                       │                                                             │
        ┌──────────────┴─────────────┐                                ┌──────────────┴─────────────┐
        │   Dedicated Customer QR    │                                │   Dedicated Customer QR    │
        │    /shop/smart-printing    │                                │   /shop/apex-digital-print │
        └──────────────┬─────────────┘                                └──────────────┬─────────────┘
                       │                                                             │
        ┌──────────────▼─────────────┐                                ┌──────────────▼─────────────┐
        │ Desktop Agent 1 (Shop PC)  │                                │ Desktop Agent 2 (Shop PC)  │
        │  WebSocket + Win Spooler   │                                │  WebSocket + Win Spooler   │
        └──────────────┬─────────────┘                                └──────────────┬─────────────┘
                       ▼                                                             ▼
             [Hardware Printers]                                           [Hardware Printers]
```

### Key Multi-Tenant Separation Rules:
1. **Dynamic Routing:** Every shop gets its own unique customer URL slug (`/shop/:slug`), counter QR poster, and isolated order queue.
2. **Shop Scoping:** Orders, stationery inventory, pricing slabs, working hours, and printer pairings are strictly scoped to the shop's unique `shop_id`.
3. **Session Verification:** Merchant admin endpoints require a valid bearer session token belonging to an account with an active membership in that shop.

---

## 3. The Pure White & Royal Blue Design System

Using the PrintOnlineQR customer flow as a reference, the PrintNest customer-facing UI uses a clean, minimal, mobile-responsive **White & Royal Blue** palette:

| Element | Color Code | Tailwind Class | Purpose |
|---|---|---|---|
| Background Canvas | `#f5f7fb` | `bg-[#f5f7fb]` / `bg-slate-50` | Soft, clean card contrast |
| Surface Cards | `#ffffff` | `bg-white` | Elevated white panels |
| Primary Accent | `#1d4ed8` / `#2563eb` | `bg-blue-600` / `text-blue-600` | CTAs, active pills, logo |
| Secondary Accent | `#eff5ff` | `bg-blue-50` | Active nav items, badges |
| Card Borders | `#e2e8f0` | `border-slate-200` | Subtle hairline dividers |
| Typography | `#0f172a` / `#475569` | `text-slate-900` / `text-slate-600` | High-contrast readable text |

---

## 4. Customer Portal & Features

### A. Persistent Navigation Bar (`CustomerNavbar.jsx`)
Appears across all customer pages for the shop:
- **Brand Logo:** Links to `/shop/:slug`.
- **Upload & Print:** Quick link to upload documents.
- **My Orders:** Live order history with real-time status badges.
- **Reports & Receipts:** Spending analytics, total pages printed, and printable digital receipts.
- **Stationery Items:** Physical counter items catalog (Phase 9A).
- **Customer Auth Profile:** Displays logged-in customer name and logout button, or a "Customer Login / Register" trigger.

### B. Customer Authentication Modal (`CustomerAuthModal.jsx`)
- Supports **Customer Registration** (Name, Phone/Email, Password).
- Supports **Customer Login** with instant token persistence in `localStorage.getItem('printonlineqr_customer')`.

### C. Live Document Pricing Engine (`CustomerShop.jsx` & `pricing.js`)
- Dynamically parses uploaded file page count (PDF via `pdf-parse` or page estimation).
- Live recalculates cost when the customer toggles:
  - Color mode: **Black & White** vs **Color**.
  - Sides: **Single-Sided** vs **Double-Sided (Duplex)**.
  - Paper Size: **A4**, **A3**, **Legal**, **Letter**.
  - Finishing: **Spiral Binding**, **Corner Stapling**, **Plastic Lamination**.
- Provides transparent subtotal, binding fee, platform convenience fee, and final payable amount.

### D. Order Tracker (`OrderTracker.jsx`)
- Real-time step progress tracker: `Received` $\rightarrow$ `Queued` $\rightarrow$ `Printing` $\rightarrow$ `Ready for Pickup` $\rightarrow$ `Completed`.
- Confetti celebration when print is completed.
- Direct link to download invoice receipt.

---

## 5. Merchant Experience & 3-Day Trial

### A. Automatic 3-Day Free Trial
- When a new shop registers via `/register`, the system automatically provisions:
  - `trial_days_left: 3`
  - `subscription_status: 'trial'`
  - Full access to dashboard, orders, printer configuration, and Desktop Agent.
- If the trial expires (`trial_days_left <= 0`), order creation on that shop is automatically blocked with `403 Forbidden`, and the merchant is prompted to pick a subscription plan.

### B. Subscription Plans:
1. **Starter (₹99/month):** 1 printer, 300 orders/month.
2. **Growth (₹249/month - Most Popular):** 2 printers, 1,500 orders/month.
3. **Professional (₹499/month):** 5 printers, 5,000 orders/month.
4. **Business (₹999/month):** Unlimited printers, unlimited orders.

### C. Merchant Admin Tabs (`AdminDashboard.jsx`)
- **Dashboard:** Live hardware agent status card (Connected/Disconnected, Ink OK, Paper OK), daily revenue, active queue counter, recent orders list.
- **Orders & Queue:** Real-time list of all incoming orders with status change buttons (`Mark Printing`, `Mark Ready`, `Complete`).
- **Pricing & Slabs:** Configure per-page rates for B&W single/double, Color single/double, and binding options.
- **Shop Settings:** Shop name, phone, address, working hours, and UPI Payment Gateway setup.
- **Stationery Supplies (Phase 9A):** Manage physical inventory (notebooks, pens, paper reams) with stock counts and add/delete capabilities.
- **Shop QR Code Poster:** Ready-to-print counter poster featuring the shop's customer URL and QR code.
- **Desktop Agent Setup:** Step-by-step agent pairing key, agent download, and setup instructions.

---

## 6. SuperAdmin Master Console

Located at `/super-admin` with secure authentication at `/super-admin/login`:
- **Credentials:** Configure a long random `SUPER_ADMIN_TOKEN` in `server/.env`. Enter that token as the password and use `SUPER_ADMIN_EMAIL` as the login identifier (defaults to `admin`). No default platform-admin password is shipped.
- **Capabilities:**
  - View global platform metrics (Total Shops, Active Shops, Lifetime Revenue, Total Orders).
  - List all shops with status, plan, trial days remaining, and registered owner.
  - **Extend Free Trial:** Add or set trial days for any merchant in 1 click.
  - **Status Control:** Instantly toggle any shop between `active` and `suspended`.
  - **Plan Override:** Upgrade or downgrade any merchant to any subscription plan.
  - **Delete Shop:** Permanently delete a merchant shop.
  - **Provision Shop:** Create a new shop directly from the SuperAdmin dashboard.
  - **Inspect Shop:** Live modal inspecting any shop's internal dashboard and orders.

---

## 7. Desktop Print Agent & Spooler Integration

Located in `d:\Platform\agent`:
- **File:** [`agent.js`](file:///d:/Platform/agent/agent.js)
- **1-Click Batch Launcher:** [`run-agent.bat`](file:///d:/Platform/agent/run-agent.bat)

### How It Connects:
1. Connects to the backend via WebSocket: `ws://localhost:5000/agent?token=AGENT_TOKEN`.
2. Automatically enumerates all Windows printers via native PowerShell:
   ```powershell
   Get-Printer | Select-Object Name, PrinterStatus, Default
   ```
3. Reports discovered hardware printers and paper/ink status to the cloud dashboard.
4. Listens for `PRINT_JOB` dispatch events.
5. Downloads the uploaded document securely, dispatches it to the Windows print spooler silently (using SumatraPDF / command-line spooler), and instantly shreds/deletes the local file for customer privacy.

---

## 8. Folder & File Anatomy

```
d:\Platform
├── agent/                         # Windows Desktop Print Agent
│   ├── agent.js                   # Node.js WebSocket client + printer detection
│   ├── package.json               # Agent dependencies (ws, axios)
│   └── run-agent.bat              # 1-Click launcher for shop owner PC
│
├── client/                        # React Frontend (Vite + Tailwind CSS)
│   ├── src/
│   │   ├── components/
│   │   │   ├── CustomerNavbar.jsx     # White & Blue persistent customer header
│   │   │   └── CustomerAuthModal.jsx  # Customer register / login modal
│   │   ├── pages/
│   │   │   ├── admin/
│   │   │   │   └── AdminDashboard.jsx # Merchant admin cockpit & tabs
│   │   │   ├── customer/
│   │   │   │   ├── CustomerShop.jsx           # Upload, quote calculator, payment
│   │   │   │   ├── CustomerOrdersPage.jsx     # Customer order history
│   │   │   │   ├── CustomerReportsPage.jsx    # Customer spending & receipts
│   │   │   │   ├── CustomerStationeryPage.jsx # Physical stationery store
│   │   │   │   └── OrderTracker.jsx           # Live progress timeline
│   │   │   ├── super/
│   │   │   │   ├── SuperAdminLogin.jsx        # SuperAdmin sign in
│   │   │   │   └── SuperAdmin.jsx             # SuperAdmin master console
│   │   │   ├── AuthPage.jsx           # Merchant login & 3-day trial register
│   │   │   └── LandingPage.jsx        # SaaS marketing home page
│   │   ├── App.jsx                    # Central React Router configuration
│   │   ├── index.css                  # Tailwind styles & PrintOnlineQR tokens
│   │   └── main.jsx                   # React root entrypoint
│   └── package.json
│
├── server/                        # Node.js Express Backend
│   ├── data/
│   │   ├── accounts.json          # Merchant accounts & hashed passwords
│   │   ├── customers.json         # Customer accounts (Phase 4 customer auth)
│   │   ├── products.json          # Stationery products catalog (Phase 9A)
│   │   ├── shops.json             # Multi-tenant shops configuration
│   │   ├── orders.json            # Print & stationery orders
│   │   └── store.js               # In-memory + disk persistence store
│   ├── middleware/
│   │   ├── platformAdmin.js       # SuperAdmin session authorization
│   │   └── rateLimit.js           # API request rate limiter
│   ├── routes/
│   │   ├── admin.js               # Merchant admin API (overview, pricing, settings)
│   │   ├── auth.js                # Merchant & customer auth (register, login)
│   │   ├── customer.js            # Customer orders, reports & receipts API
│   │   ├── orders.js              # Order upload, pricing calculation, trial check
│   │   ├── products.js            # Phase 9A physical stationery API
│   │   ├── shops.js               # Public shop profile for customers
│   │   └── superAdmin.js          # Platform SuperAdmin management API
│   ├── services/
│   │   ├── agentPairing.js        # Pairing token generation
│   │   ├── auditLog.js            # Admin audit event logger
│   │   ├── fileAccess.js          # Multer upload & file handling
│   │   └── printOptions.js        # Pricing rules & slabs validation
│   ├── uploads/                   # Uploaded customer print documents
│   ├── server.js                  # Express setup + HTTP server + WebSockets
│   └── package.json
│
└── LEARN.md                       # This architecture & learning document
```

---

## 9. Complete API Endpoints Reference

### Customer Authentication & Experience
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/auth/customer/register` | Register customer account with name, phone/email, password |
| `POST` | `/api/auth/customer/login` | Login customer with phone/email and password |
| `GET` | `/api/customer/orders?phone=...` | List past orders for customer |
| `GET` | `/api/customer/reports?phone=...` | Total spent, total pages printed, monthly chart |
| `GET` | `/api/customer/orders/:id/receipt`| Download printable digital receipt |
| `GET` | `/api/shops/:slug` | Public shop details, pricing slabs, working hours |
| `POST` | `/api/orders/quote` | Calculate real-time price quote |
| `POST` | `/api/orders/create` | Upload files and submit print order (enforces trial) |
| `GET` | `/api/orders/public/:id` | Live status of an order for tracking page |

### Phase 9A Stationery Supplies
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/products/shop/:slug` | View stationery items catalog for a shop |
| `POST` | `/api/products/shop/:slug/order` | Place counter pickup stationery order |
| `GET` | `/api/products/admin?shop_id=...`| Merchant view all stationery items |
| `POST` | `/api/products/admin?shop_id=...`| Add new stationery product |
| `DELETE`| `/api/products/admin/:id` | Delete stationery product |

### Merchant Admin API
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/auth/register` | Register new shop with 3-day free trial |
| `POST` | `/api/auth/login` | Merchant login |
| `GET` | `/api/admin/overview` | Hardware agent status, metrics, recent orders |
| `GET` | `/api/admin/pricing` | Current pricing slabs |
| `POST` | `/api/admin/pricing` | Save updated pricing slabs |
| `PATCH`| `/api/admin/orders/:id/status`| Update order status (`printing`, `ready`, `completed`)|
| `POST` | `/api/admin/subscription/activate`| Activate subscription plan (Starter, Growth, etc.) |
| `GET` | `/api/admin/settings` | Agent pairing token, shop details, UPI gateway |

### SuperAdmin Master API
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/super-admin/login` | Platform login using `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_TOKEN` |
| `POST` | `/api/super-admin/logout` | Revoke the current platform session |
| `GET` | `/api/super-admin/overview` | List shops, paid order revenue, counter amounts due, subscription state, and agent health |
| `PATCH`| `/api/super-admin/shops/:id/status` | Set shop status (`active` or `suspended`) |
| `PATCH`| `/api/super-admin/shops/:id/trial` | Extend free trial days |
| `PATCH`| `/api/super-admin/shops/:id/plan` | Change shop subscription plan |
| `DELETE`| `/api/super-admin/shops/:id` | Permanently remove shop |
| `POST` | `/api/super-admin/shops` | Provision brand new merchant shop |

---

## 10. Step-by-Step Data Flow & Life of an Order

```mermaid
sequenceDiagram
    autonumber
    actor Customer as 📱 Customer
    participant Web as 🌐 React Client (/shop/:slug)
    participant API as ⚡ Node.js Express Server
    participant DB as 💾 Data Store
    participant Agent as 🖨️ Windows Desktop Agent
    participant Spooler as 📄 Windows Print Spooler

    Customer->>Web: Scans counter QR & opens /shop/:slug
    Web->>API: GET /api/shops/:slug
    API-->>Web: Returns shop pricing slabs & status
    Customer->>Web: Uploads PDF, selects Color & Duplex
    Web->>API: POST /api/orders/quote
    API-->>Web: Returns exact breakdown (₹45.00)
    Customer->>Web: Clicks "Submit Order" (Cash or UPI)
    Web->>API: POST /api/orders/create (Multipart Form)
    API->>DB: Check shop trial status (trial_days_left > 0)
    API->>DB: Save new order as "queued"
    API->>Web: Returns orderId (navigates to /shop/:slug/track/:orderId)
    API-)Agent: WebSocket broadcast: "PRINT_JOB"
    Agent->>API: Downloads document payload
    Agent->>Spooler: Silent dispatch to target printer
    Agent->>API: PATCH /api/orders/:id/status ("printing")
    API-)Web: WebSocket: Status updated to "Printing"
    Spooler-->>Agent: Spool finished
    Agent->>API: PATCH /api/orders/:id/status ("ready")
    API-)Web: WebSocket: Status updated to "Ready for Pickup!"
    Web-->>Customer: Shows celebration animation & receipt
```

---

## 11. How to Run and Test Everything

### 1. Start the Backend Server:
```powershell
cd d:\Platform\server
node server.js
```
Runs on `http://localhost:5000`.

### 2. Start the React Frontend:
```powershell
cd d:\Platform\client
npm run dev
```
Runs on `http://localhost:5173`.

### 3. Start the Desktop Print Agent:
```powershell
cd d:\Platform\agent
.\run-agent.bat
# or: node agent.js
```
Automatically connects to WebSocket, detects local Windows printers, and listens for jobs.

### 4. Direct URLs to Visit in Your Browser:
- **Platform Landing Page:** `http://localhost:5173/`
- **Merchant Register (3-Day Free Trial):** `http://localhost:5173/register`
- **Merchant Login:** `http://localhost:5173/login`
- **Merchant Admin Dashboard:** `http://localhost:5173/admin`
- **Customer Shop (Smart Printing):** `http://localhost:5173/shop/smart-printing`
- **Customer Orders:** `http://localhost:5173/shop/smart-printing/orders`
- **Customer Reports & Receipts:** `http://localhost:5173/shop/smart-printing/reports`
- **Customer Stationery Catalog:** `http://localhost:5173/shop/smart-printing/products`
- **SuperAdmin Master Login:** `http://localhost:5173/super-admin/login`
- **SuperAdmin Master Console:** `http://localhost:5173/super-admin`
