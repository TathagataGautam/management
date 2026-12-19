# Tathagata PSC Academy — eSkooly-Inspired Redesign & Vite Migration

A ground-up visual, mobile UX, and performance overhaul of the Tathagata PSC Academy Management system—moving from the basic single-file interface to a fast, modular, Vite-built Progressive Web App inspired by eSkooly, styled in deep navy with subtle gold accents, professional English defaults with an instant Hindi toggle, crisp vector icons, and seamless GitHub Pages deployment.

## User Review & Critical Decisions

> [!IMPORTANT]
> **Confirmed Direction from Clarification**
> - **Visual Identity**: Deep navy institutional chrome with subtle muted gold accents on a bright, airy workspace canvas (inspired by eSkooly).
> - **Language & Tone**: Professional, polished English by default across every label, form, notification, and report—with a persistent one-tap Hindi (`हिंदी`) toggle.
> - **Build & Hosting Target**: Modern **Vite** build configured with relative asset paths so the compiled static output deploys directly to **GitHub Pages** on your new repository and subdomain (same hosting workflow as before).
> - **Top Priorities**: Replace emojis with crisp vector icons, dramatically improve startup speed via code splitting and smart caching, deliver an app-like mobile experience with smooth drawers and bottom sheets, and upgrade the dashboard, KPIs, and data tables to eSkooly standards.

> [!NOTE]
> **Recommended Defaults & Decisions to Confirm Before Build**
> - **Database & Backup Compatibility**: The redesigned app stays 100% compatible with your existing Supabase schema (all 49 tables and 6 RPC functions) so your backup/restore workflow and current records carry over cleanly with zero schema migrations. Auth email/password-reset redirects will dynamically use the active browser origin (`window.location.origin`) so the new subdomain works immediately without hardcoded domain links.
> - **Preserving Full Operational Scope**: Every existing capability—Students, Attendance, Fees (including Installments, Family, Online Confirmations, Receipts & Defaulters), Library, Academics & Exams, Staff & Payroll, Accounts (Hisab), Admissions/Operations, Parent/Employee Portals, User Rights/MFA, CSV Backups, and Undo/Redo—will be preserved inside the new eSkooly navigation hierarchy, organized into lazy-loaded modules so initial load remains ultra-fast.
> - **PWA & Offline Behavior**: Installable Web App Manifest (with proper 192px/512px/maskable PNG icons and iOS touch icon), in-app install button inside the sidebar/settings menu, offline status notice, and smart caching for shell assets and read-heavy reference data (never caching sensitive auth mutations).
> - **Light/Dark Theme**: Daylight crisp white/cool-slate workspace paired with the deep navy sidebar as default for maximum outdoor/office readability, plus an optional dark mode toggle using paired semantic surface tokens so contrast never breaks.

---

## 1. Overview & Core Concept

- **What It Does**: A unified coaching academy & library management platform covering daily operations—admissions, student directory, batch attendance, fee collection & receipts, library seating & book circulation, exams/marks/merit lists/certificates, teaching & non-teaching payroll, income/expense ledgers, notices, SMS queues, and self-service parent/employee portals.
- **Target Audience & Context**: Academy owner/Admin, Principal, Teachers, and Non-Teaching Staff working across desktop office monitors and mid-range Android smartphones on variable mobile networks, plus Parents/Students accessing lightweight portal links.
- **Key Value**: Transforms a slow, dense, emoji-heavy single-page utility into a crisp, executive-grade SaaS workspace that feels instant on mobile, reads professionally in both English and Hindi, and runs seamlessly on static GitHub Pages hosting.

---

## 2. User Experience & Visual Design

### Key User Flows
1. **Sign-In & Onboarding**: Clean split-panel institutional login screen (deep navy brand panel with academy crest + crisp white form panel) supporting Email/Password login, Teacher/Staff self-signup, Forgot Password, Resend Verification, and MFA verification—with dynamic redirect URLs for the new subdomain.
2. **Executive Dashboard (First Load)**: Loads immediately with cached shell and parallel KPI fetches—showing a compact 4-card KPI strip (Active Students, Today's Attendance, Monthly Fee Collection & Pending Dues, Active Staff), 6-month Fee Collection & 7-day Attendance charts, Batch-wise Collection progress, Action Queue (pending enquiries, overdue books, absent streaks, birthdays, online fee requests), and quick-action shortcuts.
3. **Daily Attendance Flow**: Filter by batch or date using a clean horizontal date selector on mobile; students default to Present so staff tap only exceptions (Absent/Leave) with large 44px+ buttons, live counts, and a single Save bar anchored to the thumb zone.
4. **Fees & Receipts Flow**: Instant type-ahead student search (by name, admission no., or phone), automatic batch fee pre-fill, previous balance & late fee calculation, fee heads, installments, advance/discount handling, and family multi-sibling payments—generating printable/shareable receipts, ID cards, admit cards, certificates, and WhatsApp/SMS links.
5. **Library & Academics Flow**: Visual seat map with clear available/occupied indicators, member & book circulation with overdue tracking, fine ledger, test/exam sheet entry, merit lists, report cards, and batch timetable views.
6. **Accounts, Payroll & Settings Flow**: Role-gated (Admin/Principal) income, expense, recurring expense, and session management; Admin-only staff salary/advance ledger with attendance-based suggestions and printable salary slips; user rights matrix, logo upload, CSV export/import backup helper, audit history, and Undo/Redo toast bar.
7. **Mobile-First Navigation & Drawers**: On phones (375px–430px), a compact sticky top bar (under 56px) pairs with a clean fixed 5-slot bottom navigation bar (Dashboard, Attendance, Fees, Students, Menu). Combined fixed chrome stays strictly within 15% of viewport height. Tapping **Menu** opens a smooth slide-over navigation drawer containing all grouped modules; add/edit forms and filters open as smooth rounded bottom sheets with grab handles and pinned footer buttons.

### Visual Identity & Theme
- **Aesthetic Direction**: Structured institutional SaaS inspired by eSkooly—authoritative, calm, airy, and uncluttered. High legibility in daylight office and outdoor mobile lighting.
- **Color Palette (60-30-10 Discipline)**:
  - **60% Dominant Canvas**: Crisp cool off-white workspace (`#F4F6FA`) and clean white elevated surfaces (`#FFFFFF`). In optional dark mode: deep slate canvas (`#0B1220`) and elevated card surface (`#111C2F`).
  - **30% Structural Chrome & Neutrals**: Deep navy navigation sidebar and auth brand panel (`#0B1F3A`, hover `#132E52`, active tint `#1B3B66`), hairline borders (`#E2E8F0` light / `#22324A` dark), high-contrast slate ink (`#0F172A` / `#F1F5F9`), muted secondary text (`#475569` / `#94A3B8`).
  - **10% Accent & Brand Signature**: Subtle warm gold (`#C59B27` / `#D4AF37`, soft gold wash `#FBF6E6`) concentrated strictly on active sidebar indicator accents, brand emblem framing, and primary highlight moments—paired with primary navy action buttons (`#0F2C59`) for crisp WCAG AA contrast.
  - **Semantic Data State Colors (Always Paired with Text Labels)**: Emerald (`#15803D`) for Paid / Present / Active, Amber (`#B45309`) for Partial / Leave / Pending, Crimson (`#B91C1C`) for Overdue / Absent / Inactive.
- **Typography & Hierarchy**:
  - **Display & Headings**: `Plus Jakarta Sans` (600–700 weight, balanced wrapping, crisp institutional geometry).
  - **Body & Controls**: `DM Sans` (400–600 weight, 14px–15px base, comfortable 1.5–1.6 line height) paired with `Noto Sans Devanagari` fallback exclusively when Hindi is active.
  - **Metrics, Fees, Dates & Codes**: `JetBrains Mono` / tabular numerals (`font-variant-numeric: tabular-nums`) across all KPI tiles, ledgers, attendance ratios, receipt numbers, and table numeric columns so values align vertically without jitter.
- **Component Styling & Anti-Clutter Discipline**:
  - **Zero Emoji UI**: Replace every UI emoji in navigation, buttons, KPIs, alerts, and empty states with consistent 1.75px-stroke **Lucide** vector icons reserved strictly for meaningful affordances.
  - **Zero-Pill Metadata**: Dates, batches, roll numbers, categories, and counts appear as clean unboxed text separated by middots (`·`) or slashes (`/`), never cluttered rounded pill sandwiches. Interactive filter chips and segmented tabs remain proper accessible `<button>` controls.
  - **Single-Elevation Flat Surfaces**: Clean 1px hairline borders instead of nested cards-within-cards or heavy drop shadows; remove thick left colored accent bars on headings and callouts.
  - **High-Density Desktop Tables → Mobile Card Lists**: Desktop renders compact 40px table rows (left-aligned text, right-aligned tabular numbers, subtle hover tint, live search and segmented filters). On mobile, each row automatically adapts into a crisp tappable list row/card with zero horizontal overflow.

### Interactive Feedback & Motion
- **Fast Compositor Transitions**: Drawers, bottom sheets, accordions, tab switches, and modals animate smoothly in 150–200ms using `transform` and `opacity` only (respecting `prefers-reduced-motion`).
- **Complete State Coverage**: Every data screen includes geometry-matched shimmer skeleton loaders, helpful empty states with a clear primary action button (e.g., *Add First Student*), resilient inline error states with Retry, and non-blocking action toasts with Undo support.
- **Touch Ergonomics**: Every interactive button, row, icon trigger, and tab maintains at least a 44×44px tap target on mobile; single-line control labels with ellipsis truncation where needed.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Modern Vite Build Exported for GitHub Pages**
  - *Chosen Approach*: Configure Vite with relative base paths (`./`), automated chunk splitting, and clean static output (`dist/`) ready for direct GitHub Pages publishing on your new repo/subdomain. Also keep the lightweight local Express wrapper for serving the built preview cleanly here.
  - *Why*: Unlocks tree-shaking, minified hashed bundles, CSS purging, lazy-loaded route modules, and automated Workbox service worker precaching—making cold starts dramatically faster than a 1 MB inline HTML file while keeping static hosting identical.
  - *Alternatives Considered*: Keeping a single inline HTML file was rejected because it prevents lazy loading and makes maintainability and speed optimization brittle.

- **Decision 2: Incremental Clean Architecture with Full Supabase Compatibility**
  - *Chosen Approach*: Build a cohesive React + TypeScript + Tailwind CSS v4 frontend wired directly to the existing Supabase JS client, keeping all 49 table names, 6 RPC signatures, auth flows, role permissions (Admin, Principal, Teacher, Staff), and client-side CSV backup/export/import formats 100% compatible.
  - *Why*: Guarantees zero downtime, lets you export a backup from the old live site and verify/upload data on the new subdomain seamlessly, and removes brittle inline DOM manipulation.
  - *Alternatives Considered*: Changing database schema or migrating off Supabase would break backup compatibility with your existing site.

- **Decision 3: English-First Bilingual System (with Instant Hindi Toggle)**
  - *Chosen Approach*: Centralize all UI strings in a structured dictionary defaulting to crisp professional English, with instant client-side switching to polished Hindi (persisted in local storage) without reloading the page.
  - *Why*: Eliminates awkward mixed Hinglish/basic wording while keeping daily workflows effortless for Hindi-preferring staff.

- **Decision 4: Speed & Smart Caching Strategy**
  - *Chosen Approach*: Lazy-load every feature module on demand (Dashboard renders immediately on first paint), batch Supabase queries in parallel with narrow column projections, cache read-heavy reference datasets (batches, settings, fee heads, teachers) in memory + `localStorage` with background stale-while-revalidate refresh, and precache the app shell & hashed assets via `vite-plugin-pwa`.
  - *Why*: Delivers near-instant repeat loads on mobile data and graceful read feedback even on spotty connections while always keeping financial/attendance writes live and fresh.

- **Decision 5: Subdomain-Safe Auth & PWA Configuration**
  - *Chosen Approach*: Replace hardcoded `manage.tathagatapsc.in` redirect URLs in password reset, signup confirmation, and share links with dynamic `window.location.origin` resolution, and configure configurable Supabase environment variables (defaulting cleanly to your existing project settings) plus separate `any` and `maskable` PWA icons and `apple-touch-icon`.
  - *Why*: Ensures the exact same build works on your preview URL, the new subdomain, and future domains without manual edits.

---

## 4. Technical Architecture & Data Strategy

### System & Navigation Architecture
```
┌──────────────────────────────────────────────────────────────────────┐
│                   GitHub Pages Static Host (dist/)                   │
│       Vite Code-Split Bundles · PWA Service Worker · Manifest        │
└─────────────────────────────────┬────────────────────────────────────┘
                                  │
┌─────────────────────────────────▼────────────────────────────────────┐
│                       Application Shell                              │
│  ┌─────────────────────┐  ┌───────────────────────────────────────┐  │
│  │  Auth & Portal Gate │  │  Workspace Chrome (Role-Aware)        │  │
│  │  · Login / Signup   │  │  · Deep Navy Collapsible Sidebar      │  │
│  │  · Reset / MFA      │  │  · Compact Top Header (Breadcrumb,    │  │
│  │  · Parent Portal    │  │    Search, Session, Lang, Profile)    │  │
│  │  · Employee Portal  │  │  · Mobile Bottom Bar + Slide Drawer   │  │
│  └─────────────────────┘  └───────────────────────────────────────┘  │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │               Lazy-Loaded Feature Modules                      │  │
│  │  · Dashboard        · Students & Docs    · Attendance          │  │
│  │  · Fees & Receipts  · Library            · Academics & Exams   │  │
│  │  · Staff & Payroll  · Accounts (Hisab)   · Operations & Comms  │  │
│  │  · Rights, Backup & Settings                                   │  │
│  └──────────────────────────────┬─────────────────────────────────┘  │
│                                 │                                    │
│  ┌──────────────────────────────▼─────────────────────────────────┐  │
│  │   Shared Core Services                                         │  │
│  │   · Bilingual i18n Store (EN default / HI toggle)              │  │
│  │   · Theme Store (Light default / Dark paired tokens)           │  │
│  │   · Smart Query Cache (SWR + invalidation on mutation)         │  │
│  │   · Undo / Activity Logger · Toast & Bottom Sheet Manager      │  │
│  │   · Print / Share / QR / CSV Import-Export Engine              │  │
│  └──────────────────────────────┬─────────────────────────────────┘  │
└─────────────────────────────────┼────────────────────────────────────┘
                                  │ HTTPS (RLS-Protected)
┌─────────────────────────────────▼────────────────────────────────────┐
│         Existing Supabase Backend (Unchanged Schema)                 │
│   49 Existing Tables · 6 Existing RPCs · Auth · Private Storage      │
└──────────────────────────────────────────────────────────────────────┘
```

### Data Model & Compatibility
All existing Supabase entities remain untouched so current data and CSV backups work identically:
- **Core Academy**: `profiles`, `profile_batches`, `profile_rights`, `batches`, `batch_teachers`, `students`, `student_gaps`, `student_batch_changes`, `student_behaviour_notes`, `families`, `teachers`, `teacher_private`.
- **Attendance & Academics**: `attendance`, `teacher_attendance`, `staff_attendance`, `timetable`, `tests`, `test_marks`, `exam_sheets`.
- **Fees & Finance**: `fees_payments`, `fee_heads`, `fee_installments`, `online_payment_requests`, `sessions`, `income_entries`, `expenses`, `recurring_expenses`.
- **Library**: `library_settings`, `library_members`, `library_payments`, `library_attendance`, `books`, `book_issues`.
- **Staff, Operations & Comms**: `staff`, `staff_private`, `staff_payments`, `employee_advances`, `enquiries`, `notices`, `inventory_items`, `inventory_moves`, `documents`, `academy_documents`, `photos`, `sms_queue`, `parent_links`, `activity_log`, `login_history`, `app_settings`.
- **RPC Functions**: `claim_signup`, `confirm_online_payment`, `create_parent_link`, `create_salary_link`, `employee_view`, `parent_view`.

### Interactive Component & State Mapping
- **Navigation Shell**: Tracks active module/sub-view, sidebar collapsed state (desktop), mobile drawer open state, and role-filtered menu visibility. URL hash routing preserves back/forward navigation cleanly on GitHub Pages without 404 refresh issues.
- **Global Quick Search (`Ctrl+K` / Header Trigger)**: Searches cached Students, Teachers, Staff, and Library Members immediately with keyboard navigation and opens their detail drawer or quick action.
- **Data Cache & Mutation Sync**: Read calls serve fresh cached data immediately and revalidate in the background; any create/update/delete action optimistically updates feedback, writes directly to Supabase, logs to `activity_log` with Undo support, and invalidates only affected module cache keys (no full-app reload).
- **Backup Export & Upload Tool (Settings)**: Dedicated CSV/JSON backup export and safe guided import tool (with preview & duplicate-safe matching) so migrating data from your previous live site to the new subdomain is smooth and transparent.
- **Forms, Filters & Modals**: Every add/edit form validates inline before submission, disables double-submit, adapts into a smooth bottom sheet on mobile and centered drawer/modal on desktop, and displays clear bilingual error recovery notices on network or RLS failures.
- **Print, Documents & Media**: Generates clean printable/shareable Fee Receipts, Salary Slips, ID Cards, Admission Letters, Joining Letters, Admit Cards, Certificates, Merit Lists, and QR codes, while compressing uploaded photos and logos client-side to keep storage lightweight.

### Performance & Packaging Strategy
- **Initial Bundle**: Keep the initial entry chunk lean (shell + auth + icons + Dashboard) and dynamically import secondary feature modules only when opened.
- **Smart Caching**: Cache font assets long-term, precache app shell and hashed JS/CSS chunks via Workbox, and never cache mutable Supabase API responses in the service worker.
- **GitHub Pages Readiness**: Include `CNAME`-ready static configuration, relative asset base (`./`), hash-based routing for zero-404 deep links, and clear one-step build output (`dist/`) compatible with the existing Android WebView wrapper as well.
