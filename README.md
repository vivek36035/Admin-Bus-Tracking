# BusTrack Admin Panel (React + Express + Firebase)

Web Admin Panel for **BusTrack** (`school-bus-tracking-f0597`, default `schoolId: school_001`) built with:
- **Client (`client/`):** React 18, TypeScript, Vite, Tailwind CSS, `lucide-react`, React Router, Firebase Web SDK (for direct real-time tracking & Auth)
- **Server (`server/`):** Node.js, Express, TypeScript, Firebase Admin SDK (for privileged actions: account provisioning, role management, audit logs, push notifications)

## Quick Start

### 1. Server Setup
```bash
cd server
cp .env.example .env
# Fill in your Firebase Admin credentials (service account JSON path or env vars)
npm install
npm run dev
```
Server runs on `http://localhost:5000` (health check: `GET /api/health`).

### 2. Client Setup
```bash
cd client
cp .env.example .env
# Fill in your Firebase Web config from Firebase Console
npm install
npm run dev
```
Client runs on `http://localhost:5173`.

## Staff Roles
| Role | Access |
| --- | --- |
| `super_admin` | Full access, staff role management, school settings, audit logs |
| `transport_manager` | Buses, drivers, students, guardians, routes, trips, alerts, reports, announcements, read audit logs |
| `dispatcher` | Live fleet map, monitoring, trip cancellation/replacement, alerts, announcements |
| `driver` / `parent` | **Blocked** from the Admin Panel |

## Roadmap
- **Phase 1 (Complete):** Foundation (`client/` + `server/`), Firebase Auth + RBAC middleware, Design System layout, 2×3 Dashboard KPIs, all 9 module routes.
- **Phase 2:** Live Fleet Map (Leaflet + OpenStreetMap + OSRM + RTDB/Firestore merged location stream + stale detection).
- **Phase 3:** Fleet, Students & Parents (inline parent creation via Express Admin SDK), Routes & Stops builder, Trips Calendar & pickup timings.
- **Phase 4:** 7-Report Center (CSV BOM + Landscape A4 PDF), History & Alerts, Announcements, Settings & School Location Picker, Audit Logs.
