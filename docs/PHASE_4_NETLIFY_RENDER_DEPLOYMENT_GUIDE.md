# EMS Phase 4 — Netlify + Render + MongoDB Atlas Production Domain & Rollback Guide

> **Status:** Repository code implemented and ready for staged external provider configuration.
> Do **not** activate `EDGE_PROXY_STRICT=true` until staging smoke tests on both Netlify sites succeed.

---

## 1. Architecture Overview (No Cloudflare)

- **Site A — Netlify Platform & Free Wildcard Subdomain Site**
  - Deploys `frontend/` from `main`.
  - Serves `www.<PLATFORM_BASE_DOMAIN>`, `admin.<PLATFORM_BASE_DOMAIN>`, and wildcard free institute subdomains (`*.<PLATFORM_BASE_DOMAIN>`).
  - Requires **Netlify DNS** delegation (from GoDaddy/registrar) + **Netlify Support wildcard domain enablement** on an eligible paid Netlify team.
  - Note Netlify rule: a wildcard-enabled site **cannot** also hold normal `domain_aliases`. Never add custom domains to Site A (`NETLIFY_WILDCARD_SITE_ID`).

- **Site B — Netlify Purchased Custom-Domain Site Pool**
  - Deploys the **exact same** `frontend/` codebase from `main`.
  - Holds institute custom domains in `domain_aliases` via the Render backend's Netlify API integration (`NETLIFY_CUSTOM_DOMAIN_SITE_IDS`).
  - Default capacity planning threshold: **50 aliases per site** (`NETLIFY_CUSTOM_DOMAIN_ALIAS_CAPACITY=50`). Add more Site B IDs (comma-separated in `NETLIFY_CUSTOM_DOMAIN_SITE_IDS`) as custom-domain count grows.
  - Uses Netlify-managed Let's Encrypt SNI certificates across attached aliases.

- **Same-Origin Netlify Edge API Proxy** (`frontend/netlify/edge-functions/ems-api-proxy.js`)
  - Deployed automatically with **both** Site A and Site B (`frontend/netlify.toml`).
  - Intercepts `/api/*` and `/uploads/*`, strips any incoming client `x-ems-edge-*` and `x-forwarded-host` headers, normalizes hostname, attaches `x-ems-edge-host`, `x-ems-edge-ts` (ms), and `x-ems-edge-sig` (`HMAC-SHA256(${timestamp}.${normalizedHostname})`), and streams the request body directly to `RENDER_ORIGIN_URL`.
  - Reads trusted client IP from Netlify Edge Runtime `context.ip` and sends `x-ems-edge-client-ip` + `x-ems-edge-ip-sig` (`HMAC-SHA256(${timestamp}.${normalizedHostname}.${clientIp})`).
  - **Upload size note:** `ems-api-proxy.js` passes `request.body` as a stream without buffering. However, Netlify CDN enforces platform request-body ceilings (~8 MB). Standard uploads (logos 2 MB, courses/student docs/receipts 5 MB) fit comfortably; Study Notes (`notesUpload.middleware.js`, 20 MB backend limit) exceeding Netlify's CDN limit should later adopt signed direct-to-object-storage uploads rather than bypassing tenant host verification.

- **Shared Render Backend & MongoDB Atlas**
  - One Node.js + Express backend on Render (`verifyEdgeProxyHeaders`, `resolveInstitute`, dynamic CORS, and `netlifyDomain.service.js`).
  - One shared MongoDB Atlas database scoped strictly by trusted `req.institute.instituteId`.

---

## 2. External Provider Setup Checklist (Manual Actions)

### A. GoDaddy / Platform Domain Registrar
1. Keep domain registration at GoDaddy (do **not** transfer ownership).
2. Export/record **all** existing DNS records before changing nameservers — especially:
   - `MX` email records
   - `TXT` SPF/DKIM/DMARC/verification records
   - Any external service `CNAME`/`A` records
3. In Netlify Team -> **Domains** -> add `<PLATFORM_BASE_DOMAIN>` to **Netlify DNS**.
4. Recreate all preserved `MX` and `TXT` records inside Netlify DNS before switching nameservers.
5. Copy Netlify's four assigned nameservers (`dns1.p0x.nsone.net` ... `dns4.p0x.nsone.net`) into GoDaddy custom nameservers.
6. Confirm in Netlify DNS that records resolve cleanly for:
   - `admin.<PLATFORM_BASE_DOMAIN>` -> Site A
   - `www.<PLATFORM_BASE_DOMAIN>` / `<PLATFORM_BASE_DOMAIN>` -> Site A
   - `*.<PLATFORM_BASE_DOMAIN>` -> Site A (created by Netlify once wildcard is enabled)

### B. Netlify Site A (Wildcard Site)
1. Confirm your Netlify team meets Netlify's paid plan requirement for wildcard subdomains and request **Wildcard Subdomains** enablement via Netlify Support for Site A.
2. Confirm Netlify base directory (`frontend`) and build settings (`npm run build`, publish `dist`).
3. Add Site A ID to Render env `NETLIFY_WILDCARD_SITE_ID`.
4. Configure Site A Netlify environment variables (scoped to Functions/Edge and Builds as applicable):
   - Runtime Edge/Functions:
     - `RENDER_ORIGIN_URL=https://education-management-backend-79g1.onrender.com`
     - `EDGE_PROXY_SIGNING_SECRET=<shared-secret-matching-render>`
   - Vite Build variables (public, NO secrets):
     - `VITE_PLATFORM_BASE_DOMAIN=<yourplatform.com>`
     - `VITE_PLATFORM_ADMIN_HOST=admin.<yourplatform.com>`
     - `VITE_LEGACY_SHARED_HOSTS=education-management-frontend.netlify.app`
     - `VITE_ALLOW_LEGACY_PLATFORM_ROUTES=true` (set `"false"` only after cutover)
     - Omit `VITE_API_URL` so production builds use same-origin `/api`.

### C. Netlify Site B (Custom-Domain Site)
1. Create Site B pointing to the exact same GitHub repo, `main` branch, `frontend` base directory, build command `npm run build`, publish `dist`.
2. Add **the same** runtime Edge/Functions and Vite Build environment variables as Site A (`RENDER_ORIGIN_URL`, `EDGE_PROXY_SIGNING_SECRET`, `VITE_PLATFORM_BASE_DOMAIN`, etc.).
3. Do **not** enable wildcard subdomains on Site B.
4. Copy Site B's Site ID (and any extra Site B2/B3 pool site IDs) into Render env `NETLIFY_CUSTOM_DOMAIN_SITE_IDS`.
5. Note Site B's default subdomain (`<site-b-name>.netlify.app`) for `DOMAIN_ROUTING_EXPECTED_CNAME`.

### D. Render Backend Environment Variables
Configure in Render dashboard (**never** commit secrets to Git):
- `PLATFORM_BASE_DOMAIN=<yourplatform.com>`
- `PLATFORM_RESERVED_HOSTS=admin,www,api,platform,app,auth,mail,cdn,static,assets,support,status,root,localhost`
- `FRONTEND_PUBLIC_URL=https://www.<yourplatform.com>`
- `PLATFORM_ADMIN_URL=https://admin.<yourplatform.com>`
- `EDGE_PROXY_SIGNING_SECRET=<exact-same-secret-as-netlify-edge>`
- `EDGE_PROXY_STRICT=false` *(keep `false` until Step 3 staging validation completes)*
- `EDGE_PROXY_REPLAY_WINDOW_SECONDS=60`
- `LEGACY_SHARED_HOST_ENABLED=true`
- `NETLIFY_API_TOKEN=<netlify-personal-access-token>`
- `NETLIFY_ACCOUNT_SLUG=<netlify-team-slug>`
- `NETLIFY_WILDCARD_SITE_ID=<site-a-id>`
- `NETLIFY_CUSTOM_DOMAIN_SITE_IDS=<site-b-id-csv>`
- `NETLIFY_CUSTOM_DOMAIN_ALIAS_CAPACITY=50`
- `DOMAIN_ROUTING_EXPECTED_CNAME=<site-b-default>.netlify.app`
- `DOMAIN_ROUTING_EXPECTED_IPS=75.2.60.5`

### E. Institute Custom-Domain DNS Instructions (GoDaddy / Namecheap / Hostinger)
Institutes keep their domain at their registrar and publish two records shown in EMS Super Admin Domain Management:
1. **Ownership TXT verification:**
   - Type: `TXT`
   - Host/Name: `_ems-verification.<custom-domain>` (note provider auto-suffix rules)
   - Value: `ems-domain-verification=<generated-token>`
2. **Routing record (after TXT verification + Attach hostname to Netlify):**
   - For subdomains like `www.abcschool.in`: `CNAME` `www` -> assigned Site B target (`<site-b>.netlify.app`).
   - For apex/root domains like `abcschool.in`: `ALIAS`/`ANAME` if registrar supports it (e.g. `apex-loadbalancer.netlify.com`), otherwise `A` `@` -> `75.2.60.5`.

---

## 3. Staged Migration & Production Smoke Test Sequence

1. Deploy repository updates to **Render**, **Site A**, and **Site B** with `EDGE_PROXY_STRICT=false` and `LEGACY_SHARED_HOST_ENABLED=true`.
2. Verify legacy `education-management-frontend.netlify.app` still logs in existing institutes cleanly.
3. Verify `https://admin.<yourplatform.com>/platform/login` opens Super Admin login and blocks `/login` / `/admin/*`.
4. Verify a test institute free subdomain `https://test-school.<yourplatform.com>/login` loads dynamic branding (`instituteName` + `logoUrl`) and blocks `/platform/login`.
5. Register a real staging custom domain in Super Admin Domain Management:
   - Generate & verify TXT ownership -> Attach to Site B -> Configure registrar CNAME/`A` -> Check DNS routing -> Provision & Sync SSL until active (`domainOperational: true`).
6. Confirm authenticated cookies (`ems_refresh_token`, `ems_institute_domain`), PDF certificates/documents, and multipart uploads succeed through Site A and Site B Edge Function proxies.
7. Only after Steps 1–6 pass: flip `EDGE_PROXY_STRICT=true` on Render.
8. Once all institutes migrate off `education-management-frontend.netlify.app`, optionally set `LEGACY_SHARED_HOST_ENABLED=false` and `VITE_ALLOW_LEGACY_PLATFORM_ROUTES=false`.

---

## 4. Rollback Procedure

If Netlify Edge Function proxying or custom-domain edge resolution misbehaves:
1. **Instant Backend Rollback (< 1 minute):** Set `EDGE_PROXY_STRICT=false` and `LEGACY_SHARED_HOST_ENABLED=true` on Render. All existing `education-management-frontend.netlify.app` sessions resume immediately.
2. **Instant Edge Proxy Rollback (< 1 minute):** Delete `RENDER_ORIGIN_URL` from the affected Netlify site's Edge/Functions environment variables (and redeploy or trigger clear cache). Because `ems-api-proxy.js` calls `context.next()` when `RENDER_ORIGIN_URL` is unset and `EDGE_PROXY_FAIL_CLOSED` is not `"true"`, Netlify immediately falls back to the preserved `[[redirects]]` rules in `frontend/netlify.toml`.
3. **Institute Custom Domain Fallback:** Even if a custom domain experiences DNS/SSL issues at the institute registrar, its free platform subdomain (`<slug>.<PLATFORM_BASE_DOMAIN>`) remains active and unaffected. Removing the custom domain detaches only that hostname from Site B while preserving all institute accounts and data.
