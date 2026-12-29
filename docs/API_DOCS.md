# Briefly REST API Documentation

Base URL: `http://localhost:5000/api`
All endpoints except `/health` and `/system/status` require a valid Firebase ID token:
```
Authorization: Bearer <FIREBASE_ID_TOKEN>
```

## System
| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| GET | `/health` | Public | Server liveness check |
| GET | `/system/status` | Public | Non-sensitive configuration status flags |

## Auth & Profile
| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| POST | `/auth/sync` | Authenticated | Sync Firebase user with MongoDB |
| GET | `/auth/me` | Authenticated | Current user profile + activity counts |
| PUT | `/auth/me` | Authenticated | Update name, job title, department, bio, email prefs |
| GET | `/auth/members` | Authenticated | Workspace member directory |

## Meetings & Pipeline
| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| GET | `/meetings` | Authenticated | Paginated list with search, status, participant, date filters |
| POST | `/meetings` | Admin / Organizer | Create meeting |
| GET | `/meetings/:id` | Participant / Organizer / Admin | Full meeting details, recording, summary, transcript, tasks |
| PUT | `/meetings/:id` | Organizer / Admin | Update meeting |
| DELETE | `/meetings/:id` | Organizer / Admin | Delete meeting + Cloudinary asset + related docs |
| POST | `/meetings/:id/recording` | Organizer / Admin | Multipart upload (`recording`) to Cloudinary (`autoProcess=true` optional) |
| POST | `/meetings/:id/process` | Organizer / Admin | Enqueue FFmpeg → Speech-to-Text → Gemini pipeline |
| GET | `/meetings/:id/status` | Authorized | Poll processing stage, progress, and error |
| POST | `/meetings/:id/send-summary-email` | Authorized | Send summary email via Nodemailer |

## Transcript, Summary & AI Chat
| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| GET | `/meetings/:id/transcript` | Authorized | Transcript with optional `search` and `speaker` filters |
| PUT | `/meetings/:id/transcript` | Organizer / Admin | Edit transcript segments/speaker labels (saves version snapshot) |
| POST | `/meetings/:id/transcript/restore/:version` | Organizer / Admin | Restore a previous transcript version |
| POST | `/meetings/:id/analyze` | Organizer / Admin | Re-run Gemini analysis on current transcript |
| GET | `/meetings/:id/summary` | Authorized | Fetch AI summary |
| GET | `/meetings/:id/chat` | Authorized | Load user's AI meeting chat history |
| POST | `/meetings/:id/chat` | Authorized | Ask grounded question (`{ question }`) |
| DELETE | `/meetings/:id/chat` | Authorized | Clear user's chat history for this meeting |

## Tasks / Action Items
| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| GET | `/tasks` | Authenticated | List tasks with meeting/status/priority/assignee/search filters + stats |
| POST | `/tasks` | Authenticated | Create task (members may assign only to self) |
| PUT | `/tasks/:id` | Authorized | Update status, priority, assignee, due date, title |
| DELETE | `/tasks/:id` | Creator / Organizer / Admin | Delete task |
| POST | `/tasks/:id/remind` | Authenticated | Send deadline reminder email |

## Comments
| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| GET | `/meetings/:id/comments` | Authorized | List meeting comments & threaded replies |
| POST | `/meetings/:id/comments` | Authorized | Post comment or reply (`parentCommentId`) |
| PUT | `/comments/:commentId` | Author / Admin | Edit own comment |
| DELETE | `/comments/:commentId` | Author / Organizer / Admin | Soft-delete comment |

## Notifications, Reports, Analytics & Admin
| Method | Endpoint | Access | Description |
|--------|----------|--------|-------------|
| GET | `/notifications` | Authenticated | Paginated notifications + `unreadCount` |
| PATCH | `/notifications/:id/read` | Authenticated | Mark notification as read |
| PATCH | `/notifications/read-all` | Authenticated | Mark all as read |
| DELETE | `/notifications/:id` | Authenticated | Delete notification |
| GET | `/reports/:meetingId/pdf?includeTranscript=true` | Authorized | Download PDF report |
| GET | `/reports/:meetingId/docx?includeTranscript=true` | Authorized | Download DOCX report |
| GET | `/analytics/overview` | Authenticated | Meeting frequency, duration, tasks, sentiment, keywords |
| GET | `/admin/overview` | Admin | Workspace stats, storage, services health, activity |
| GET | `/admin/users` | Admin | Searchable paginated user list |
| PATCH | `/admin/users/:id/role` | Admin | Update user role (`admin`/`organizer`/`member`) |
| PATCH | `/admin/users/:id/status` | Admin | Activate / deactivate user |
| GET | `/admin/activity` | Admin | Paginated system activity logs |
