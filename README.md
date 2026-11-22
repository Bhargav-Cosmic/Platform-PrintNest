# Platform-PrintNest

**PrintNest** is a high-concurrency cloud printing & Xerox SaaS platform connecting walk-in print shops to their Windows-connected printers and multi-function photocopiers.

---

## Architecture Overview

1. **Cloud SaaS Engine (`server/`)**:
   - Node.js & Express REST API with real-time Socket.IO WebSockets.
   - Dual-tier role management: Customers, Shop Admins, and Super Admins.
   - Secure time-bound file access grants with SHA-256 validation.
   - In-memory & JSON file persistent datastore.
   - Automated file cleanup & malware scanning gates.

2. **Customer Storefront & Merchant Dashboard (`client/`)**:
   - Modern React + Vite frontend with Tailwind CSS.
   - Mobile-first QR code upload desk (`/shop/:slug`).
   - 4-step Printer & Agent Setup wizard with live hardware detection.
   - Settings & Driver Matrix viewer for all 11 customer print options.

3. **Universal Windows Print Agent (`agent/`)**:
   - High-reliability Windows background desktop service.
   - Native integration with Windows Print Spooler (`Win32_Printer`) and .NET `System.Printing`.
   - Real-time printer sensor alerts (Paper Jam, Paper Empty, Door Open, Offline).
   - Automated driver capability mapping (Simplex/Duplex, Trays 1-4 & Bypass, Paper Sizes, Color/Mono).
   - Standalone Windows installer generated with Inno Setup (`PrintNestAgent-Setup.exe`).

---

## Quick Start (Development)

### Prerequisites
- Node.js 18+ (Node 20+ recommended)
- Windows 10/11 (for the native Print Agent)

### 1. Install Dependencies
```bash
# Install server dependencies
cd server && npm install

# Install client dependencies
cd ../client && npm install

# Install agent dependencies
cd ../agent && npm install
```

### 2. Configure Environment
Copy `.env.example` to `.env` in the root or server directory:
```bash
cp .env.example .env
```

### 3. Run Locally
```bash
# Run server (port 5000)
npm run server

# Run client dev server (port 5173)
npm run client

# Run installed Windows agent (port 4820)
npm run agent
```

---

## Production Build & Deployment

### Build Frontend
```bash
npm --prefix client run build
```
The compiled assets will be placed in `client/dist`. The Express backend is pre-configured to statically serve `client/dist` on the primary port.

### Start Production Server
```bash
NODE_ENV=production node server/server.js
```

---

## License
Proprietary - All rights reserved.
