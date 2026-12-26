# KrishiMitra AI - Cloud Deployment Guide

This guide details steps for deploying the KrishiMitra AI platform to cloud hosting providers for production.

---

## 1. Database: MongoDB Atlas (Cloud Cluster)
1. Register a free account at **[MongoDB Atlas](https://www.mongodb.com/cloud/atlas)**.
2. Build a new Shared Database Cluster (e.g. Cluster0 under AWS free tier).
3. Under **Network Access**, add IP whitelist rules: `0.0.0.0/0` (Allows serverless hosting providers like Render/Vercel to connect).
4. Under **Database Access**, create a user account with read/write credentials.
5. Retrieve your connection string URI:
   `mongodb+srv://<username>:<password>@cluster0.xxxx.mongodb.net/krishimitra?retryWrites=true&w=majority`

---

## 2. Backend Hosting: Render (Web Service)
1. Log in to **[Render](https://render.com/)** and link your Git repository.
2. Select **New Web Service** and configure:
   - **Environment**: `Node` (Runtime `>= 20.19.0`, matching `backend/package.json` `engines.node` for Mongoose 9)
   - **Build Command**: `cd backend && npm install && npm run build` (compiles TypeScript & copies static assets into `/dist`)
   - **Start Command**: `cd backend && npm start` (`node dist/server.js`)
3. Under **Advanced / Environment Variables**, add:
   - `PORT`: `5000`
   - `NODE_ENV`: `production`
   - `CLIENT_URL`: `https://the-khedut-jet.vercel.app`
   - `MONGODB_URI`: *Your Atlas Mongo Connection String*
   - `JWT_SECRET`: *A secure random string (>= 32 chars)*
   - `GEMINI_API_KEY`: *Your Google Gemini AI API Client Key*
   - `OPENWEATHER_API_KEY`: *Your Weather API key token*
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`: *Cloudinary credentials*
   - `RESEND_API_KEY` (+ `RESEND_FROM_EMAIL`) **or** `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` (+ optional `SUPPORT_TO_EMAIL`)
   - **Mobile OTP SMS Provider (choose MSG91 or Twilio)**: `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID`, `MSG91_SENDER_ID` (or `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`)
   - Firebase Admin (`GOOGLE_APPLICATION_CREDENTIALS=/etc/secrets/serviceAccountKey.json` Render Secret File, **or** `FIREBASE_PROJECT_ID=the-khedut-809ac` + `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`)
4. Click **Deploy Web Service** and copy your deployment URL (e.g. `https://krishimitra-backend.onrender.com`).

---

## 3. Frontend Hosting: Vercel (Static Web)
1. Log in to **[Vercel](https://vercel.com/)** and import your Git repository.
2. Select the **frontend** subdirectory as the project root.
3. Configure the framework presets:
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
4. Add the environment variable:
   - `VITE_API_URL`: *Your Render backend URL* (e.g. `https://krishimitra-backend.onrender.com/api`)
5. Click **Deploy**. Vercel will compile and output your production website URL.

---

## 🔒 Production Hardening & Optimization
- **CORS Rules**: In `backend/src/app.ts`, change the CORS origin setting from `*` to your specific Vercel frontend URL.
- **helmet headers**: Keep Helmet enabled to write secure HTTP response headers (XSS filters, referrer constraints).
- **Rate Limit**: Keep the express rate limiter set to protect against automated DDoS requests.
- **Build Checks**: Always run `npm run build` locally in both folders to verify all TypeScript compiler statements pass before committing to Git.
