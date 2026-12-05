# Secure Connect & Communication Platform

A full-stack, zero-boilerplate security and real-time collaboration platform built with **Node.js**, **Express.js**, **JWT (`jsonwebtoken`)**, **bcrypt**, **dotenv**, **Socket.IO**, **Node.js `EventEmitter`**, and **MongoDB (`mongoose`)** with automatic persistent local JSON fallback.

## Features

- **Custom Authentication & Security**:
  - User registration (`POST /api/auth/signup`) and login (`POST /api/auth/login`) with `bcrypt` salted password hashing.
  - Stateless **JWT** sessions delivered via both HTTP-only cookies (`token=...`) and JSON response for `Authorization: Bearer <token>`.
  - Protected endpoints returning `403 {"message":"No token provided"}` when unauthenticated.
- **Role-Based Access Control (RBAC)**:
  - Roles: `user`, `moderator`, `admin`.
  - Middleware `authorizeRoles(...)` guarding admin/moderator endpoints (`/api/admin/stats`, `/api/admin/users`, `/api/admin/notes`, `/api/admin/users/:id/role`).
- **Secure Notes Vault API (CRUD)**:
  - `POST /api/notes`, `GET /api/notes`, `GET /api/notes/:id`, `PUT/PATCH /api/notes/:id`, `DELETE /api/notes/:id` with strict owner/admin authorization.
- **Real-Time Communication (Socket.IO)**:
  - JWT-authenticated WebSocket handshake.
  - Multi-room channels (`#general`, `#engineering`, `#security-ops`, `#random`, plus custom rooms), live peer presence, typing indicators, and persisted chat history.
- **Event-Driven Architecture (`EventEmitter`)**:
  - Central `AppEventEmitter` emitting `user:registered`, `user:loggedIn`, `auth:unauthorized`, `auth:rbac_denied`, `note:created`, `note:updated`, `note:deleted`, `chat:roomJoined`, and `chat:messageSent` — logged to console, persisted to audit history, and streamed live to the dashboard.

## Project Structure

```
secure-connect-platform/
├── server.js                  # Entry point (HTTP + Express + Socket.IO)
├── app.js                     # Express & Socket.IO wiring
├── config/db.js               # MongoDB connection with local JSON fallback
├── models/                    # Mongoose + LocalCollection unified models
├── middleware/                # JWT auth, RBAC role guard, error handlers
├── controllers/               # Auth, Notes, Chat, and Admin controllers
├── routes/                    # Express route definitions
├── events/                    # Node EventEmitter & audit log listeners
├── sockets/                   # Socket.IO JWT auth, rooms & presence
├── utils/                     # Local atomic store & demo seeder
├── public/                    # Glassmorphic SPA frontend (HTML/CSS/JS)
└── tests/                     # Automated Node.js test suite
```

## Getting Started

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment**
   Copy `.env.example` to `.env` (already pre-configured for local development):
   ```env
   PORT=5000
   JWT_SECRET=your_secret_key
   JWT_EXPIRES_IN=24h
   BCRYPT_SALT_ROUNDS=10
   MONGO_URI=
   ```
   > Leave `MONGO_URI` empty to run immediately using the built-in persistent `./data` JSON store, or supply a MongoDB URI to use MongoDB via Mongoose.

3. **Start the server**
   ```bash
   node server.js
   ```
   Visit `http://localhost:5000`.

4. **Run automated tests**
   ```bash
   npm test
   ```

## Demo RBAC Accounts

| Role | Email | Password |
| :--- | :--- | :--- |
| Admin | `admin@secureconnect.dev` | `Admin@123` |
| Moderator | `mod@secureconnect.dev` | `Mod@123` |
| Standard User | Sign up any new account (e.g. `victor@example.com`) | `123456` |
