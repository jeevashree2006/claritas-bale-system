# Claritas – Bale-Based Payment Automation

Vendors are paid **only for material that has actually been baled**, oldest bill first (FIFO per warehouse + grade).
This repository is the **foundation**: login, role-based access, the responsive module-wise layout and every screen
as a placeholder. Each module is then developed separately.

| Layer    | Tech |
|----------|------|
| Frontend | React 19 + Vite, React Router, Axios, lucide-react icons, plain CSS with theme variables |
| Backend  | Node.js (ESM) + Express, JWT auth, role middleware |
| Database | MySQL 8 (one shared database for both developers) |

---

## 1. Project structure

```
claritas-bale-system/
├── package.json              # root scripts: npm run dev starts API + web together
├── server/                   # Express API  (http://localhost:5000/api)
│   ├── .env.example          # copy to .env – DB + JWT settings
│   ├── database/
│   │   ├── schema.sql        # all tables (CREATE TABLE IF NOT EXISTS)
│   │   ├── migrate.js        # creates DB + applies schema + migrations/
│   │   ├── seed.js           # roles, Admin + MD users, warehouses, grades, rules, agents
│   │   ├── create-db-user.sql# one-time: shared MySQL user for both developers
│   │   └── migrations/       # 001_xxx.sql … for later schema changes
│   └── src/
│       ├── config/           # env, db pool, roles
│       ├── middleware/       # authenticate (JWT), authorize(...roles), error handler
│       ├── utils/            # response envelope, list-route helper
│       ├── routes/index.js   # mounts every module – mirrors the sidebar
│       └── modules/          # one folder per module (auth, home, purchases, inventory,
│                             #   bale-payments, documents, settings, system, audit)
└── client/                   # React app  (http://localhost:5173)
    └── src/
        ├── styles/theme.css  # ★ ALL colours, fonts, spacing – change the brand here
        ├── styles/global.css # reset + layout helpers
        ├── ui-kit/           # ★ reusable components (Button, Card, Table, Modal …)
        ├── config/modules.js # ★ sidebar + routes + role access (single source of truth)
        ├── config/roles.js
        ├── context/AuthContext.jsx
        ├── services/api.js   # axios instance (adds token, handles 401)
        ├── hooks/            # useApi, useMediaQuery
        ├── routes/           # ProtectedRoute, RoleRoute
        ├── layouts/          # AppLayout, Sidebar, Topbar, AuthLayout
        ├── components/       # app-level composites (ModuleScreen scaffold)
        ├── pages/            # Login, Unauthorized, NotFound
        └── modules/          # one folder per module – screens live here
```

## 2. First-time setup

Requirements: **Node 18+**, **MySQL 8**, Git.

```bash
git clone https://github.com/jeevashree2006/claritas-bale-system.git
cd claritas-bale-system
npm run install:all                 # root + server + client dependencies
cp server/.env.example server/.env  # then fill in DB_* and JWT_SECRET (see section 3)
npm run db:setup                    # create tables + seed data (only needed once per database)
npm run dev                         # API on :5000 and web on :5173
```

Open http://localhost:5173 and sign in with the seeded accounts from `server/.env`
(`SEED_ADMIN_EMAIL` / `SEED_MD_EMAIL`). Check the API with http://localhost:5000/api/health –
`database: "up"` means the shared DB is connected.

## 3. Shared database for both developers

Both developers must point at **the same MySQL database** so tables and data stay identical.

1. **One machine hosts MySQL** (a team laptop/server on the LAN, or a cloud MySQL instance).
2. On that host, run once as root (change the password inside the file first):
   ```bash
   mysql -u root -p < server/database/create-db-user.sql
   ```
   For LAN access also set `bind-address = 0.0.0.0` in `my.ini`/`my.cnf` and allow port 3306 in the firewall.
3. Both developers put the **same values** in `server/.env`:
   ```env
   DB_HOST=<host machine IP or cloud hostname>
   DB_PORT=3306
   DB_USER=claritas_app
   DB_PASSWORD=<shared password – share privately, never commit>
   DB_NAME=claritas_bale
   JWT_SECRET=<same long random string on both machines>
   ```
4. Only **one** developer runs `npm run db:setup` the first time.

**Schema changes:** never edit a pushed table by hand. Add `server/database/migrations/00N_description.sql`,
commit it, and run `npm --prefix server run db:migrate`. The other developer pulls and runs the same command
(already-applied files are skipped).

## 4. Roles & access

Only two roles. Access is enforced **twice**: the UI hides/blocks screens (`config/modules.js`) and the API rejects
the request (`authorize(...)` on each route). Keep both in sync.

| Module        | Screen            | Admin | MD (review only) |
|---------------|-------------------|:-----:|:----------------:|
| Home          | Dashboard         | ✅ full | ✅ agent-review view |
| Purchases     | Vendors, Purchase Bills | ✅ | – |
| Inventory     | Assemblies, Warehouses, Machine Downtime | ✅ | – |
| Bale Payments | FIFO Allocation, Approvals, Payment List | ✅ | – |
| Documents     | Uploaded Reports  | ✅ | – |
| Settings      | Users, Business Rules | ✅ | – |
| System        | Agent Monitoring, Audit Logs | ✅ | ✅ read-only |

The MD never sees create/edit/approve buttons (`readOnly` from `useAuth()`).

## 5. Splitting the work (2 developers)

Each module is self-contained on both sides, so you can work in parallel without conflicts:

| Developer A | Developer B |
|-------------|-------------|
| Purchases (vendors, bills) | Bale Payments (FIFO, approvals, payment list) |
| Inventory (assemblies, warehouses, downtime) | System (agents, audit) |
| Documents (report upload + validation) | Settings (users, business rules) |

Home/Dashboard is filled in last, once the modules expose their numbers.

**To build a module:**
1. Server: replace the stub in `server/src/modules/<module>/*.routes.js` with real routes → controller → service.
2. Client: replace the `ModuleScreen` placeholder in `client/src/modules/<module>/<Page>.jsx` with real data
   (`useApi('/vendors')`, forms in `Modal`, etc.).
3. New screen? Add the page file, then **one entry** in `client/src/config/modules.js` – sidebar, route,
   dashboard tile and role guard are generated from it.

## 6. Branching

```
main        ← stable, demo-ready. Only merged via pull request.
develop     ← integration branch. Feature branches merge here first.
feature/<module>-<short-desc>   e.g. feature/purchases-vendor-crud, feature/bale-payments-fifo-engine
fix/<short-desc>
```

- Pull `develop` before starting; open a PR into `develop`; the other developer reviews.
- Commit messages: `feat(purchases): vendor list API`, `fix(auth): ...`, `chore: ...`.
- **Never commit `.env`.** Only `.env.example` is tracked.

## 7. Theme & UI kit

**Colours** live only in `client/src/styles/theme.css`:

```css
--color-primary:   #1E40AF;  /* deep navy – buttons, links, active menu */
--color-secondary: #0D9488;  /* teal – accents, secondary actions */
```

Change those (and the `-50/-100/-700` shades) to rebrand the whole app. Never hard-code a hex colour in a component.

**Components** – always import from the UI kit instead of writing new buttons/tables:

```jsx
import { Button, Card, Table, Badge, Modal, Input } from '../../ui-kit';

<Button icon={Plus}>New vendor</Button>
<Button variant="outline">Cancel</Button>          // primary | secondary | outline | ghost | danger
<Badge tone="success">Paid</Badge>                  // neutral | primary | secondary | success | warning | danger | info
<Table columns={[{ key: 'name', label: 'Name' }]} rows={vendors} loading={loading} />
```

Available: `Button, IconButton, Input, Select, SearchBar, Card, Badge, Modal, Table, PageHeader, KpiCard,
EmptyState, Spinner, PageLoader, Tabs, Avatar, Alert`. If you need something used in more than one place,
add it to `ui-kit/` with its own CSS file and export it from `ui-kit/index.js`.

**Responsive:** desktop ≥1024px fixed sidebar (collapsible), tablet 768–1023px icon rail, mobile <768px drawer.
Tables scroll horizontally on small screens.

## 8. API conventions

- Base URL `/api`; every response is `{ success, data, message }`.
- Auth: `POST /api/auth/login` → `{ token, user }`; send `Authorization: Bearer <token>`.
- Errors: 400 validation, 401 not signed in, 403 wrong role, 404, 503 database unreachable.
- Every state change writes to `audit_logs` via `writeAudit()`.
- Full endpoint list for Material In: [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md); tables, ownership and status values: [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md).

## 9. Material In module (Shipani)

Screens: Settings › Users and Business Rules, Purchases › Vendors and Bills, Inventory › Assemblies, Warehouses (machines and stock) and Machine Downtime, Documents › Uploaded Reports.

```bash
npm --prefix server run db:setup          # migrations (database/migrations/*.sql) + base seed
npm --prefix server run db:seed:sample    # optional demo vendors V-001…V-004 (not for production)
npm --prefix server test                  # validation unit tests (no database needed)
```

- **Business rules have no assumed values.** Every rule starts empty and `PENDING_CONFIRMATION`; an Admin enters the client-approved value and confirms it. Only confirmed rules are used.
- **Locking:** a bill with FIFO allocations or payments can no longer be edited, and neither can a conversion that is verified or allocated. Corrections go through Bale Payments.
- **CSV upload flow:** upload → automatic validation → review the row errors → import the valid rows in one transaction. The identical file cannot be uploaded twice. Sample files are in `docs/samples/` and match the demo data.
- Uploaded files are stored in `server/uploads/` (gitignored).
