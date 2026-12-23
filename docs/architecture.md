# LearnLens — System Architecture

## 1. Overview
**LearnLens** is a Learning Gap Detection & Targeted Revision web platform built for **CET 322 (Introduction to Cloud Computing — Track B Education)**. Instead of showing only a final numeric quiz grade, LearnLens maps every question to an academic **Topic/Subject**, computes topic-level mastery, classifies performance using configurable thresholds, and surfaces targeted study links for weak topics.

---

## 2. Application Architecture
```
Student / Instructor Browser
           │
           ▼
   [Reverse Proxy / Service]   (Nginx on VM | Docker Port | K8s NodePort Service)
           │
           ▼
  LearnLens Web App & REST API (Node.js 22 + Express 5 on Port 3000)
           │  Connection configured purely via Environment Variables
           ▼
   PostgreSQL 16 Database      (Port 5432, Persistent Storage)
```

### Core Components
1. **Frontend (`app/frontend/`):** Vanilla HTML5, CSS3 (with documented animations), and JavaScript SPA providing:
   - Role-detecting Login & Student Sign-Up (`instructor` vs `student`).
   - Student Workspace: Subjects grid, Quiz cards with live exam countdowns & deadlines, interactive Quiz Runner (MCQ, True/False, Essay, Matching), Learning Gap Map with targeted revision sources, and Instructor Messages Inbox.
   - Instructor Control Panel: Topic-level cross-student analytics, Student Attempts & Grades table, 2-step Quiz Builder with numbered question list & 4 question types, Configurable Grading Thresholds, Targeted Revision Links Manager, and Direct Messaging Modal.
2. **Backend (`app/backend/server.js`):** Node.js + Express REST API using stateless HMAC-SHA256 bearer tokens (`crypto`) so authentication works seamlessly across multiple Kubernetes replicas without shared session memory.
3. **Database (`database/schema.sql` & `seed.sql`):** PostgreSQL 16 storing 10 normalized tables:
   - `users`, `topics`, `grading_settings`, `quizzes`, `questions`, `options`, `attempts`, `responses`, `revision_links`, `messages`.

---

## 3. Topic Performance Formula & Classification
$$\text{Topic Performance (\%)} = \left(\frac{\text{Correct Answers in Topic}}{\text{Total Answered Questions in Topic}}\right) \times 100$$

Default classification (customizable live by the Instructor in `grading_settings`):
- **Below `poor_max` (default `< 50%`):** Poor / Needs Urgent Study → triggers `poor` revision links.
- **`poor_max` to `review_max` (default `50% – 79%`):** Needs Review → triggers `review` revision links.
- **Above `review_max` (default `>= 80%`):** Good / Mastered.

---

## 4. API Endpoints
| Method | Endpoint | Purpose | Auth |
|---|---|---|---|
| `GET` | `/api/health` | Liveness & PostgreSQL connectivity check | Public |
| `POST` | `/api/auth/login` | Email/password login + auto role detection | Public |
| `POST` | `/api/auth/register` | Register new student account | Public |
| `GET` | `/api/auth/me` | Verify token & return current user | Auth |
| `GET` / `POST` | `/api/topics` | List subjects or create new subject | Public / Instructor |
| `GET` / `POST` | `/api/quizzes` | List quizzes (with student's attempt) or publish quiz | Public / Instructor |
| `GET` | `/api/quizzes/:id` | Fetch quiz questions (enforces schedule/deadline/retake) | Optional Auth |
| `POST` | `/api/quizzes/:id/submit` | Submit MCQ/TF/Essay/Matching answers & score attempt | Optional Auth |
| `GET` | `/api/attempts/:id/result` | Full Learning Gap Map, question review & revision links | Optional Auth |
| `PATCH` | `/api/responses/:id/grade` | Manual Instructor override for Essay grading | Instructor |
| `GET` | `/api/analytics/:quizId/topics` | Aggregated topic performance across students | Optional Auth |
| `GET` / `PUT` | `/api/grading-settings` | Read or customize grade thresholds & labels | Public / Instructor |
| `GET` / `POST` / `DELETE` | `/api/revision-links` | Manage topic/level-targeted study resources | Public / Instructor |
| `GET` | `/api/instructor/attempts` | List all student attempts & scores | Instructor |
| `GET` / `POST` / `PATCH` | `/api/messages` | View or send Instructor-to-Student messages | Auth / Instructor |

---

## 5. The Four Deployment Models (Zero App Code Changes)
Because `server.js` reads `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` from Environment Variables, the exact same application runs across all 4 stages:
1. **Stage 1 (VM):** Node.js + PostgreSQL + Nginx directly on Ubuntu (`DB_HOST=localhost`).
2. **Stage 2 (Containers):** `learnlens-app:v1` + `postgres:16` in Docker Compose (`DB_HOST=db`) with Named Volume `learnlens_data`.
3. **Stage 3 (Kubernetes):** 2 App Pods + 1 PostgreSQL Pod + PVC in Minikube (`DB_HOST=postgres-service`).
4. **Stage 4 (Hybrid):** 2 App Pods in Minikube (`learnlens-app:v1`) connecting over the private network (`DB_HOST=<VM_PRIVATE_IP>`) to PostgreSQL running on the Ubuntu VM.
