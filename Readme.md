# DharVani (ధ్‌వాణి / धरवाणी)
### *AI-Powered, Voice-First Smart Agriculture Platform & Incident Response Network*

[![FastAPI](https://img.shields.io/badge/FastAPI-0.110+-009688.svg?style=flat&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![React](https://img.shields.io/badge/React-19+-61DAFB.svg?style=flat&logo=react&logoColor=black)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-8+-646CFF.svg?style=flat&logo=vite&logoColor=white)](https://vitejs.dev)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL%20%2B%20PostGIS-3ECF8E.svg?style=flat&logo=supabase&logoColor=white)](https://supabase.com)
[![Fireworks AI](https://img.shields.io/badge/Fireworks%20AI-GLM--5.3--Flash-FF6B6B.svg?style=flat)](https://fireworks.ai)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

---

## Table of Contents
1. [Executive Summary & Vision](#executive-summary--vision)
2. [Core Features](#core-features)
   - [Plan My Crop 2.0 (Dynamic Land Allocation)](#1-plan-my-crop-20--dynamic-land-allocation)
   - [My Farm & 24-Hour Locked Daily Plans](#2-my-farm--24-hour-locked-daily-plans)
   - [Mandi Intelligence & Advisor](#3-mandi-intelligence--advisor)
   - [Nearby Farmer Community (5 km Radius)](#4-nearby-farmer-community-5-km-radius)
   - [Raise an Issue (Voice, Photo & Offline Support)](#5-raise-an-issue-voice-photo--offline-support)
   - [AEO Officer Portal & Simplified Case File](#6-aeo-officer-portal--simplified-case-file)
3. [AI, Vision & Speech Stack](#ai-vision--speech-stack)
4. [Frontend UX & Production Polish](#frontend-ux--production-polish)
5. [Technology Stack](#technology-stack)
6. [Project Structure](#project-structure)
7. [Database Schema & Migrations](#database-schema--migrations)
8. [Getting Started](#getting-started)
9. [Key API Endpoints](#key-api-endpoints)
10. [Testing](#testing)

---

## Executive Summary & Vision

**DharVani** is an end-to-end digital agriculture platform built for Indian smallholder farmers and Agricultural Extension Officers (AEOs).

By combining **multi-crop portfolio planning**, **24-hour locked daily crop & enterprise schedules**, **real-time government mandi prices**, **multimodal AI pest/disease inspection**, **offline-capable complaint reporting**, **hyperlocal 5 km community discussions**, and **fast streaming multilingual audio**, DharVani helps farmers move seamlessly from crop planning to daily cultivation and rapid issue resolution.

Supported languages: **English (`en`)**, **Telugu (`te`)**, **Hindi (`hi`)**, **Tamil (`ta`)**, **Kannada (`kn`)**, and **Marathi (`mr`)**.

---

## Core Features

### 1. Plan My Crop 2.0 — Dynamic Land Allocation
- **Recommendation-First Workflow:** Analyses the farm's location, acres, soil type, water availability, season, and preferences to return suitable crop candidates (no forced crop-count question).
- **Dynamic Decimal Acreage Allocation:** Farmers select any suitable crops and allocate exact decimal acreage (e.g., `0.5`, `1.25` ac) with a live visual progress bar, integer-hundredths precision, and a **hard cap** that prevents over-allocation.
- **Server-Side Authoritative Validation:** Recomputes and validates allocations using `Decimal` arithmetic (`ROUND_HALF_UP`), plot ownership, and intercropping groups on the backend.
- **Optional Additional Income Enterprises:** Recommends suitable side enterprises (beekeeping, poultry, mushroom cultivation, dairy/livestock, and aquaculture — with aquaculture strictly gated on a declared suitable pond).
- **Detailed Localized Crop Breakdown:** Expandable 5-section view per recommendation covering *Why recommended*, *Growing requirements*, *Financial estimates (investment & net return)*, *Dynamic weather/soil risks*, and *Confidence & missing factors*.
- **Explicit Approval Lifecycle:** Only farmer-approved selections persist as active crop cycles and enterprises in *My Farm*.

### 2. My Farm & 24-Hour Locked Daily Plans
- **Clean Active-Plan Dashboard:** Shows only the farmer's latest approved active crop cycles and enterprises (with stale-while-revalidate caching scoped per phone number).
- **24-Hour Locked Daily Plans:** Generates weather-, season-, and crop-age-aware daily tasks **once every 24 hours** for both **crop cycles** and **farming enterprises** (including aquaculture, beekeeping, poultry, and dairy), localized in Telugu, Hindi, and English.

### 3. Mandi Intelligence & Advisor
- **Live Government Prices:** Real daily prices fetched from `data.gov.in` (**AGMARKNET**) — never fabricates prices and gracefully reports unavailability when the feed is down.
- **Price History & Trend Charts:** 7d / 30d / 90d / 1y modal, min, and max price history charts computed strictly from reported data.
- **Multi-Mandi Comparison:** Side-by-side comparison of 2–4 mandi markets with deltas and reporting dates.
- **Transport-Aware Mandi Advisor:** Compares nearby mandis after configurable transport cost per km per quintal, with a mandatory disclaimer that historical trends are not future predictions.

### 4. Nearby Farmer Community (5 km Radius)
- **Geographic Discovery:** Uses Haversine distance computed from existing farm/incident coordinates (no extra location table required) with strict `<= 5.0 km` filtering for the *Nearby* feed and a separate *All Community* toggle.
- **Privacy-Safe:** Displays approximate distance only (never exposes exact farm coordinates or phone numbers).
- **Persistent Discussions:** Create posts with images, like/unlike with duplicate protection, comment and delete own comments with backend ownership validation.

### 5. Raise an Issue (Voice, Photo & Offline Support)
- **Multimodal Reporting:** Voice-first complaint filing in native Indian languages combined with multi-photo crop evidence capture.
- **Dual-Layer AI Inspection:** Runs **YOLO11** object detection alongside **GLM-5.3-Flash** vision reasoning to cross-check uploaded photos against the farmer's voice report.
- **Offline-First Submission:** If the device loses internet (or encounters an uncertain network failure), complaints are saved safely in **IndexedDB** with idempotent `client_submission_id` keys and automatically synced FIFO when connectivity returns. Online submissions go straight to the AEO portal without false offline messages.

### 6. AEO Officer Portal & Simplified Case File
- **Unified Priority Scoring:** Deterministic priority score and reasons are computed identically for both farmers and AEOs.
- **Readable Case File UI:** Simplified header (`Priority`, `Reason`, `AI Evidence Summary`), collapsible **YOLO11** and **GLM-5.3-Flash** findings dropdowns, and scannable bulleted etiology and voice-visual synthesis cards.
- **Complete Treatment Solutions:** For the most probable match across 14 crop disease profiles (Tomato, Chilli, Paddy, Cotton, Maize), displays three clearly separated action cards:
  - **Chemical / Spray Treatment** (ICAR / Dept of Agriculture standard)
  - **Organic & Bio-Control Methods** (*Trichoderma*, *Pseudomonas*, Neem oil / NSKE 5%, *Bt*, etc.)
  - **Fertilizer, Nutrition & Cultural Care**
- **Cluster Map & Field Actions:** Leaflet GIS cluster radar, officer verification workflow, farmer messaging, similar-cases lookup, and follow-up tracking.

---

## AI, Vision & Speech Stack

- **Reasoning & Advisory LLM:** Fireworks AI (`accounts/fireworks/models/glm-5p3-flash`) for intent extraction, agricultural relevance gating, and multimodal explanations.
- **Computer Vision:** Local **YOLO11** detector + **GLM-5.3-Flash** spatial lesion mapping.
- **Speech-to-Text (STT):** AI4Bharat IndicConformer with Google STT fallback.
- **Streaming Text-to-Speech (TTS):**
  - Primary provider: **`edge-tts`** neural Indian voices (`te-IN-ShrutiNeural`, `hi-IN-SwaraNeural`, `ta-IN-PallaviNeural`, `kn-IN-SapnaNeural`, `mr-IN-AarohiNeural`, `en-IN-NeerjaNeural`).
  - **Raw MP3 Streaming** (`GET /api/v1/ai/tts/stream`) so playback begins on the first audio chunk without base64 JSON overhead.
  - **Shared In-Memory LRU Cache** (128 entries) + frontend greeting prefetch for near-instant repeat playback.
  - Non-blocking fallback to **`gTTS`** via `asyncio.to_thread()` if `edge-tts` is unavailable.

---

## Frontend UX & Production Polish

- **Custom Brand Wordmark:** `DharVani` wordmark with twin symmetrical emerald leaves sprouting from the dot of `i` in both farmer and officer navbars.
- **Global Motion System (`MotionLayer.jsx` & `motion.css`):**
  - Animated route progress bar and scroll reading line.
  - Smooth page transitions and staggered scroll-reveal animations (with viewport-safe guards so tall containers and headings never stay hidden).
  - Navbar scroll elevation, button shimmer/press feedback, card hover lifts, focus rings, and floating Back-to-Top button.
  - Full `prefers-reduced-motion` accessibility support.
- **Custom Loaders & Boot Splash:** Reusable **Colliding White Bobs Loader** (`CollidingBobLoader.jsx`) across Mandi, My Issues, and Complaint Journey loading states, plus an instant inline boot splash in `index.html`.
- **Clean SVG Iconography (`DharVaniIcons.jsx`):** Zero-dependency inline emerald line icons replacing legacy empty icon placeholders across all pages.
- **Per-Tab Account Isolation (`tabSessionShim.js`):** Allows signing into two different accounts simultaneously in two browser tabs for demos and testing.
- **Fully Localized Top Navbar:** All navigation links dynamically switch across English, Telugu, Hindi, Tamil, Kannada, and Marathi.

---

## Technology Stack

- **Frontend:** React 19, Vite 8, React Router v7, Vanilla CSS design system, Leaflet
- **Backend:** FastAPI (Python 3.11+), Uvicorn, Pydantic v2, `edge-tts`, `gTTS`, `httpx`
- **Database & Storage:** Supabase PostgreSQL + PostGIS, Supabase Storage (audio & crop evidence photos)
- **External APIs:** Open-Meteo (weather), Fireworks AI (LLM/Vision), `data.gov.in` / AGMARKNET (mandi prices)

---

## Project Structure

```text
DHARVANI/
├── backend/
│   ├── app/
│   │   ├── api/v1/
│   │   │   ├── farm_platform.py        # Farm context, voice Q&A, TTS streaming, alerts, yield
│   │   │   ├── portfolios.py           # Plan My Crop 2.0 & 24h daily plan endpoints
│   │   │   ├── incidents.py            # Incident submission (idempotent) & map clusters
│   │   │   ├── mandi.py                # AGMARKNET prices, history, compare & advisor
│   │   │   └── aeo_workflow.py         # AEO triage, advisories & broadcasts
│   │   ├── services/
│   │   │   ├── portfolio_recommendation_service.py
│   │   │   ├── portfolio_service.py
│   │   │   ├── daily_plan_service.py   # 24h locked daily plans (crops + enterprises)
│   │   │   ├── community_service.py    # 5 km Haversine nearby feed & unified priority
│   │   │   ├── tts_service.py          # edge-tts streaming + LRU cache + async gTTS
│   │   │   ├── weather_service.py      # Open-Meteo integration
│   │   │   └── ...
│   │   └── main.py
│   ├── tests/
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── MotionLayer.jsx         # Global route progress, scroll-reveal & back-to-top
│   │   │   ├── CollidingBobLoader.jsx  # Signature colliding white bobs loader
│   │   │   ├── DharVaniIcons.jsx       # Lightweight inline SVG icon library
│   │   │   ├── FarmerAiAssistant.jsx   # Voice-first complaint filing & offline queue
│   │   │   ├── EvidenceComparisonCard.jsx # AEO etiology + Chemical/Organic/Cultural advice
│   │   │   ├── AnnotatedImageViewer.jsx   # Dual-layer YOLO11/GLM viewer w/ dropdowns
│   │   │   ├── MandiIntelligencePanel.jsx # Live prices, filters & comparison
│   │   │   └── ...
│   │   ├── context/LanguageContext.jsx # 6-language i18n context (en, te, hi, ta, kn, mr)
│   │   ├── pages/
│   │   │   ├── LandingPage.jsx
│   │   │   ├── FarmerPillarHome.jsx    # /farm
│   │   │   ├── PlanMyCropPage.jsx      # /plan-my-crop
│   │   │   ├── MyIssuesPage.jsx        # /my-issues
│   │   │   ├── ComplaintJourneyPage.jsx
│   │   │   ├── CommunityPage.jsx       # /community
│   │   │   ├── FarmerPage.jsx          # /report (Raise an Issue)
│   │   │   └── AeoDashboard.jsx        # /aeo
│   │   ├── styles/motion.css           # Motion system, loader & brand leaf styles
│   │   ├── utils/
│   │   │   ├── agronomicIntelligence.js # 14 disease profiles (chemical, organic, cultural)
│   │   │   └── tabSessionShim.js       # Per-tab account isolation
│   │   └── services/
│   │       ├── api.js
│   │       ├── offlineComplaintStore.js
│   │       └── offlineSyncManager.js
│   ├── index.html                      # Includes inline boot splash
│   └── package.json
├── database/
│   ├── schema.sql
│   ├── seed.sql
│   ├── ALL_IN_ONE_MIGRATION.sql
│   ├── migration_plan_my_crop_v2.sql
│   ├── migration_incident_idempotency.sql
│   ├── migration_mandi_intelligence.sql
│   └── migration_mandi_geo_cache.sql
└── Readme.md
```

---

## Database Schema & Migrations

Apply migrations to your Supabase PostgreSQL instance (with PostGIS enabled) in order, or inspect `database/ALL_IN_ONE_MIGRATION.sql`:

- Core tables: `farmers`, `farms`, `fields`, `crop_cycles`, `farming_enterprises`, `farm_portfolios`, `land_allocations`, `incidents`, `incident_photos`, `community_posts`, `community_comments`, `aeo_advisories`, `farm_activities`.
- Incremental migrations:
  - `migration_plan_my_crop_v2.sql` — multi-plot portfolios, crop cycles, enterprises & land allocations.
  - `migration_incident_idempotency.sql` — `client_submission_id` for duplicate-free offline sync.
  - `migration_mandi_intelligence.sql` & `migration_mandi_geo_cache.sql` — mandi price & geo caches.

---

## Getting Started

### Prerequisites
- **Node.js** 18+
- **Python** 3.11+
- **Supabase** project (PostgreSQL + PostGIS + Storage)

### 1. Backend Setup

```bash
cd backend
python -m venv venv
# Windows: .\venv\Scripts\activate  |  macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
pip install edge-tts
cp .env.example .env
```

Configure `backend/.env`:
```env
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_KEY=your-supabase-key
FIREWORKS_API_KEY=your-fireworks-api-key
GOOGLE_API_KEY=your-google-api-key
DATA_GOV_API_KEY=your-data-gov-in-api-key
DATAGOV_RESOURCE_ID=9ef84268-d588-465a-a308-a864a43d0070
MANDI_TRANSPORT_RATE_PER_KM_PER_QUINTAL=1.5
MANDI_CACHE_TTL_HOURS=12
```

Start the FastAPI server:
```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```
Interactive API docs: [http://localhost:8000/docs](http://localhost:8000/docs)

### 2. Frontend Setup

```bash
cd frontend
npm install
npm run dev
```
App URL: [http://localhost:5173](http://localhost:5173)

---

## Key API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/v1/portfolios/recommend` | Generates suitable crop & enterprise candidates for the farm/plots. |
| `POST` | `/api/v1/portfolios/approve-unified` | Validates allocations (`Decimal`) and activates approved crop cycles & enterprises. |
| `GET` | `/api/v1/portfolios/crop-cycles/{id}/daily-plan` | 24-hour locked daily plan for an active crop cycle. |
| `GET` | `/api/v1/portfolios/enterprises/{id}/daily-plan` | 24-hour locked daily plan for an active farming enterprise. |
| `GET` | `/api/v1/farmer/context` | Unified farm context (active crops, weather, stage, alerts). |
| `GET` | `/api/v1/ai/tts/stream` | Streams raw MP3 audio via `edge-tts` with in-memory LRU caching. |
| `POST` | `/api/v1/ai/tts` | Backward-compatible JSON/base64 TTS synthesis endpoint. |
| `POST` | `/api/v1/incidents/submit` | Voice + photo complaint submission with idempotent `client_submission_id`. |
| `GET` | `/api/v1/community/posts` | Nearby (5 km Haversine) or All Community posts. |
| `DELETE` | `/api/v1/community/comments/{comment_id}` | Deletes a comment with backend ownership verification. |
| `GET` | `/api/v1/mandi/prices` | Live AGMARKNET daily mandi prices (`data.gov.in`). |
| `GET` | `/api/v1/mandi/history` | Historical mandi prices & trend (7d / 30d / 90d / 1y). |
| `GET` | `/api/v1/mandi/compare` | Side-by-side multi-mandi price comparison. |
| `POST` | `/api/v1/mandi/advisor` | Transport-aware mandi advisor with mandatory disclaimer. |

---

## Testing & Production Build

```bash
# Frontend tests & production build
cd frontend
npm test
npm run build

# Backend tests
cd backend
python -m unittest discover -s tests
```

---

## License
Open-source under the [MIT License](LICENSE).
