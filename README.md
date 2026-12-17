# BBCC SKILL HUB — Coaching Management System

Installable web app (PWA) for a coaching institute. Works in the browser and, once installed, feels like a native Android app.

## Roles
| Role | Can do |
|------|--------|
| **Student** | Self-register, see own profile, read the library, add to the library |
| **Teacher** | See all students (read-only), read and add to the library |
| **Developer** | See all students (read-only), read and add to the library |
| **Admin** | Everything: view, add, edit, delete students; create/disable teachers and developers; manage the whole library |

Library: everyone can add notes (link or file up to 7 MB); each person can delete their own, Admin can delete any.

## Deploy on Render
- Build command: `npm install` — Start command: `npm start`
- Environment variables:
  - `MONGO_URI` — MongoDB Atlas connection string (**required for permanent data**)
  - `JWT_SECRET` — any long random text (keeps people logged in)
  - `GOOGLE_CLIENT_ID` — optional, turns on Google One Tap login on the home page
  - `ADMIN_USERNAME` + `ADMIN_PASSWORD` — optional, creates the first admin automatically

If no admin exists, the home page shows **"पहला Admin बनाएं"** so you can create one once.

Without `MONGO_URI` data is saved in `data/db.json`, which Render wipes on every deploy.

## Run locally
```bash
npm install
npm start     # http://localhost:5000
```
