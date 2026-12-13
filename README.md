# SkillHood Mobile

Cross-platform Expo / React Native mobile app with an Express + MongoDB + Firebase backend for peer-to-peer skill and service exchanges.

## Prerequisites

- **Node.js (LTS)** and `npm`
- **Git**
- *(Optional)* **Docker Desktop** — if not installed, the startup script automatically runs a persistent local MongoDB Replica Set.
- *(Optional)* **Expo Go** on a physical phone.

## Setup

1. Install dependencies in both folders:

```bash
npm install
cd server && npm install && cd ..
```

2. Configure your local environment files from the templates (never commit them):
   - Copy `.env.example` → `.env`
   - Copy `server/.env.example` → `server/.env`
   - Place your Firebase Admin service account JSON file in the project root and reference it in `server/.env`.

## Run With One Command

Starts MongoDB Replica Set, seeds initial categories if empty, starts the backend API, and launches Expo. Press `Ctrl+C` to stop everything cleanly.

```bash
# Web
npm run dev:all

# Phone (Expo Go) / Emulator
npm run dev:phone
```

### Testing on a Physical Phone (LAN)

1. Connect your computer and phone to the same Wi-Fi network.
2. In `.env`, set `EXPO_PUBLIC_API_URL` to your computer's local Wi-Fi IP (`http://<YOUR_LAN_IP>:4000/api`).
3. Run `npm run dev:phone` and scan the QR code in Expo Go.

## Tests & Lint

```bash
# Backend tests & typecheck
cd server && npm test && npm run typecheck

# Frontend typecheck & lint
npx tsc --noEmit
npx expo lint
```
