# Briefly — Beginner-Friendly Account & Credentials Setup Guide

Welcome! You do **not** need to write any code to finish configuring Briefly. Every external service has a free tier or trial to get started. Follow these steps in order, and **never share your passwords, API keys, or private JSON key files publicly or in chat**.

---

## Step 1: Copy `.env.example` to `.env`

In the project folder (`AI-Meeting-Analyzer`):

1. Copy `backend\.env.example` → rename the copy to `backend\.env`.
2. Copy `frontend\.env.example` → rename the copy to `frontend\.env`.

---

## Step 2: MongoDB Atlas (Database)

1. Open **https://www.mongodb.com/cloud/atlas/register** and create a free account.
2. Create a **Free M0 Cluster** (choose any nearby cloud region).
3. Go to **Database Access** → **Add New Database User**:
   - Choose a username and strong password (save the password!).
   - Role: **Read and write to any database**.
4. Go to **Network Access** → **Add IP Address** → click **Allow Access from Anywhere** (`0.0.0.0/0`) for easy local/cloud testing (you can restrict this later in production).
5. Go to **Database** → click **Connect** → **Drivers** (Node.js).
6. Copy the connection string (`mongodb+srv://...`), replace `<password>` with your database user password, and add `/briefly` before the `?`.
7. Paste it into `backend\.env`:
   ```env
   MONGODB_URI=mongodb+srv://YOUR_USER:YOUR_PASS@your-cluster.mongodb.net/briefly?retryWrites=true&w=majority
   ```

---

## Step 3: Firebase Authentication (Login & Security)

1. Open **https://console.firebase.google.com** and sign in with Google.
2. Click **Create a project** (e.g., `briefly-meeting-app`). Disable Google Analytics if you want a faster setup.
3. In the left menu, click **Build → Authentication** → **Get started**.
4. Under **Sign-in method**, enable **Email/Password** and click **Save**.

### 3A. Frontend Web Config (Public Client Keys)
1. Click the gear icon (**Project Settings**) → **General**.
2. Scroll to **Your apps** → click the **Web icon (`</>`)**.
3. Register the app (e.g., `briefly-web`).
4. Copy the config values into `frontend\.env`:
   ```env
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=...
   VITE_FIREBASE_PROJECT_ID=...
   VITE_FIREBASE_STORAGE_BUCKET=...
   VITE_FIREBASE_MESSAGING_SENDER_ID=...
   VITE_FIREBASE_APP_ID=...
   ```

### 3B. Backend Admin SDK Key (PRIVATE — Backend Only!)
1. Still in **Project Settings**, open the **Service accounts** tab.
2. Click **Generate new private key** → confirm download.
3. Save the downloaded JSON file safely **outside** `frontend/` (for example: `backend\firebase-adminsdk.json` — it is already listed in `.gitignore`).
4. Set in `backend\.env`:
   ```env
   FIREBASE_SERVICE_ACCOUNT_PATH=./firebase-adminsdk.json
   ADMIN_EMAILS=your-email@example.com
   ```
   *(The very first user who signs up — or any email listed in `ADMIN_EMAILS` — automatically becomes **Admin**!)*

---

## Step 4: Cloudinary (Audio & Video Recording Storage)

1. Open **https://cloudinary.com/users/register_free** and create a free account.
2. Log into the **Cloudinary Dashboard** (`https://console.cloudinary.com`).
3. Copy your **Cloud name**, **API Key**, and **API Secret**.
4. Paste them into `backend\.env`:
   ```env
   CLOUDINARY_CLOUD_NAME=your_cloud_name
   CLOUDINARY_API_KEY=your_api_key
   CLOUDINARY_API_SECRET=your_api_secret
   ```

---

## Step 5: Google Gemini API (AI Summaries, Decisions, Sentiment & Chat)

1. Open **https://aistudio.google.com/apikey** and sign in with Google.
2. Click **Create API key**.
3. Copy the key and paste it into `backend\.env`:
   ```env
   GEMINI_API_KEY=your_gemini_api_key
   GEMINI_MODEL=gemini-2.5-flash
   ```
   *(Never put `GEMINI_API_KEY` in `frontend\.env`!)*

---

## Step 6: Google Cloud Speech-to-Text (Transcription & Speaker Diarization)

1. Open **https://console.cloud.google.com** and select your Firebase/GCP project (or create a new one).
2. Enable billing (Google provides free monthly minutes for Speech-to-Text, and billing is required to activate the API).
3. Go to **APIs & Services → Library**, search for **Cloud Speech-to-Text API**, and click **Enable**.
4. Go to **IAM & Admin → Service Accounts** → **Create Service Account**:
   - Name: `briefly-speech`
   - Role: **Cloud Speech Client** (and **Storage Object Admin** only if you also enable a GCS bucket for very long recordings)
5. Open the created service account → **Keys** → **Add Key → Create new key → JSON**.
6. Save it as `backend\google-credentials.json`.
7. Set in `backend\.env`:
   ```env
   GOOGLE_APPLICATION_CREDENTIALS=./google-credentials.json
   SPEECH_LANGUAGE_CODE=en-US
   ```
   *Optional:* For meetings longer than 1 hour, create a Cloud Storage bucket and add `GCS_BUCKET_NAME=your-bucket-name`. Without a bucket, Briefly automatically uses FFmpeg to split audio into `<55s` chunks!

---

## Step 7: Nodemailer Email Delivery (Optional but Recommended)

For Gmail SMTP:
1. Enable **2-Step Verification** on your Google account.
2. Open **https://myaccount.google.com/apppasswords**.
3. Create an App Password named `Briefly App` and copy the 16-character code.
4. Add to `backend\.env`:
   ```env
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_SECURE=false
   SMTP_USER=your-gmail@gmail.com
   SMTP_PASS=your-16-char-app-password
   SMTP_FROM_NAME=Briefly Meeting Intelligence
   SMTP_FROM_EMAIL=your-gmail@gmail.com
   ```

---

## Step 8: Run Briefly Locally

Open **two** PowerShell terminals inside `AI-Meeting-Analyzer`:

**Terminal 1 (Backend API):**
```powershell
cd backend
npm run dev
```

**Terminal 2 (Frontend App):**
```powershell
cd frontend
npm run dev
```

Open **http://localhost:5173** in your browser!
You will see a helpful yellow banner inside the app if any service still needs credentials, and the backend terminal will print `[OK]` or `[SETUP NEEDED]` for every service.

---

## Step 9: Deployment Overview

- **Frontend:** Deploy `frontend/` to **Vercel** (Build command: `npm run build`, Output directory: `dist`, add all `VITE_*` variables in Vercel Project Settings).
- **Backend:** Deploy `backend/` to **Render** or Railway (Build: `npm install`, Start: `npm start`, add all `backend/.env` variables; use `FIREBASE_SERVICE_ACCOUNT_JSON` inline JSON). Note that FFmpeg is bundled via `ffmpeg-static`, so video extraction works automatically without manual server installs!
- **CORS:** Update `FRONTEND_URL` in Render to match your live Vercel domain (e.g. `https://your-app.vercel.app`).
- **Firebase Authorized Domains:** In Firebase Console → Authentication → Settings → Authorized domains, add your Vercel URL.
