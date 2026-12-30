# Briefly — AI-Powered Meeting Analyzer & Summarizer (MERN Stack)

Briefly is a full-stack meeting intelligence platform built with React, Vite, Bootstrap 5, Node.js, Express, MongoDB Atlas, Firebase Authentication, Cloudinary, FFmpeg, Google Cloud Speech-to-Text (with speaker diarization), Google Gemini API (`@google/genai`), Nodemailer, PDFKit, DOCX, and Recharts.

## Project Structure

```text
AI-Meeting-Analyzer/
├── frontend/               # React + Vite + Bootstrap 5 SaaS UI (Briefly theme)
│   ├── src/
│   │   ├── components/     # Shared UI & meeting tab components (Overview, Transcript, Ask AI, Comments)
│   │   ├── context/        # AuthContext (Firebase) & ToastContext
│   │   ├── firebase/       # Firebase Web SDK setup
│   │   ├── layouts/        # Split AuthLayout & responsive AppLayout sidebar
│   │   ├── pages/          # Landing, Auth, Dashboard, Meetings, New Meeting, Details, Tasks, History, Analytics, Reports, Notifications, Settings, Admin
│   │   ├── services/       # Axios API client with Firebase token injection
│   │   ├── styles/         # Briefly design system CSS
│   │   └── utils/          # Formatters & Firebase error messages
│   └── .env.example
├── backend/                # Node.js + Express + Mongoose REST API
│   ├── config/             # Environment, MongoDB, Firebase Admin, Cloudinary
│   ├── controllers/        # Auth, Meeting, AI, Task, Comment, Notification, Report, Analytics, Admin
│   ├── middleware/         # Firebase Auth, RBAC, Multer validation, Error handler
│   ├── models/             # 10 Mongoose models with indexes & validation
│   ├── routes/             # REST API routes
│   ├── services/           # Cloudinary, FFmpeg, Speech-to-Text, Gemini, Queue (BullMQ/in-process), Pipeline, Email, PDF/DOCX reports
│   ├── tests/              # Jest + Supertest unit & API test suites
│   └── .env.example
├── docs/
│   ├── SETUP_GUIDE.md      # Beginner step-by-step account & .env setup guide
│   ├── API_DOCS.md         # REST endpoint reference
│   └── PROJECT_PROGRESS.md # Complete feature & verification checklist
└── package.json
```

## Quick Start

1. Follow **[docs/SETUP_GUIDE.md](docs/SETUP_GUIDE.md)** to configure `backend/.env` and `frontend/.env`.
2. Run backend: `cd backend && npm run dev`
3. Run frontend: `cd frontend && npm run dev`
4. Open `http://localhost:5173`

## Automated Tests & Build

```powershell
# Backend tests (mocked external services — safe to run without credentials)
npm run test:backend

# Frontend production build
npm run build:frontend
```
