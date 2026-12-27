import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

interface DemoEvent {
  id: string;
  title: string;
  venue: string;
  date: string;
}

interface DemoParticipant {
  eventTitle: string;
  email: string;
  role: string;
  registeredAt: string;
}

interface DemoUser {
  email: string;
  passwordHash: string;
  role: "student" | "organizer";
}

interface DemoState {
  currentUser: { email: string; role: string } | null;
  users: DemoUser[];
  events: DemoEvent[];
  participants: DemoParticipant[];
}

const DEFAULT_SECRET =
  process.env.DEMO_SESSION_SECRET ?? "prooftrail-demo-target-dev-secret-change-in-prod";

function hashPassword(pw: string): string {
  return crypto.createHash("sha256").update(pw).digest("hex");
}

function defaultState(): DemoState {
  return {
    currentUser: null,
    users: [
      {
        email: "student@jiit.ac.in",
        passwordHash: hashPassword("DemoPass123!"),
        role: "student",
      },
      {
        email: "organizer@jiit.ac.in",
        passwordHash: hashPassword("DemoPass123!"),
        role: "organizer",
      },
    ],
    events: [
      {
        id: "evt-1",
        title: "Inner Circle Hack '26",
        venue: "JIIT Campus Auditorium",
        date: "2026-12-28",
      },
      {
        id: "evt-2",
        title: "Systems Verification Workshop",
        venue: "Seminar Hall B2",
        date: "2026-12-30",
      },
    ],
    participants: [
      {
        eventTitle: "Inner Circle Hack '26",
        email: "aarav.sharma@jiit.ac.in",
        role: "student",
        registeredAt: "2026-12-27T10:00:00Z",
      },
      {
        eventTitle: "Inner Circle Hack '26",
        email: "meera.iyer@jiit.ac.in",
        role: "mentor",
        registeredAt: "2026-12-27T11:30:00Z",
      },
    ],
  };
}

function signState(state: DemoState): string {
  const payload = Buffer.from(JSON.stringify(state), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", DEFAULT_SECRET)
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function readState(req: IncomingMessage): DemoState {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies["pt_demo_state"];
  if (!token) return defaultState();
  const dot = token.indexOf(".");
  if (dot <= 0) return defaultState();

  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expectedSig = crypto
    .createHmac("sha256", DEFAULT_SECRET)
    .update(payload)
    .digest("base64url");

  if (
    sig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))
  ) {
    return defaultState();
  }

  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as DemoState;
  } catch {
    return defaultState();
  }
}

function setStateCookie(res: ServerResponse, state: DemoState): void {
  const encoded = encodeURIComponent(signState(state));
  res.setHeader(
    "Set-Cookie",
    `pt_demo_state=${encoded}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`,
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function layout(title: string, state: DemoState, bodyHtml: string): string {
  const authBadge = state.currentUser
    ? `<span class="pill">Signed in: ${escapeHtml(state.currentUser.email)} (${escapeHtml(state.currentUser.role)})</span>`
    : `<span class="pill muted">Guest session</span>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — JIIT EventHub (PROOFTRAIL Demo Target)</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; background: #f8fafc; color: #0f172a; }
    header { background: #0f172a; color: #f8fafc; padding: 14px 24px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    nav { display: flex; flex-wrap: wrap; gap: 14px; align-items: center; }
    nav a { color: #cbd5e1; text-decoration: none; font-weight: 600; font-size: 14px; }
    nav a:hover { color: #fff; text-decoration: underline; }
    main { max-width: 880px; margin: 28px auto; padding: 0 16px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 20px; margin-bottom: 16px; box-shadow: 0 1px 2px rgba(15,23,42,0.04); }
    .pill { background: #1e293b; color: #38bdf8; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; }
    .pill.muted { color: #94a3b8; }
    label { display: block; font-weight: 600; font-size: 14px; margin-top: 12px; }
    input, select { width: 100%; max-width: 380px; padding: 9px 11px; margin-top: 5px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 14px; }
    button, .btn { display: inline-block; margin-top: 14px; padding: 9px 16px; border-radius: 6px; border: 1px solid #2563eb; background: #2563eb; color: #fff; font-weight: 600; font-size: 14px; cursor: pointer; text-decoration: none; }
    button.secondary { background: #fff; color: #0f172a; border-color: #94a3b8; margin-left: 8px; }
    button.danger { background: #dc2626; border-color: #dc2626; }
    .banner { margin-top: 14px; padding: 12px 14px; border-radius: 8px; font-weight: 600; }
    .banner.success { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
    .banner.error { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
    .hidden { display: none; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
    th { font-size: 12px; text-transform: uppercase; color: #475569; }
    .notice { font-size: 12px; color: #475569; margin-top: 8px; }
  </style>
</head>
<body>
  <header>
    <div>
      <strong>JIIT EventHub</strong> <span style="color:#94a3b8;font-size:12px;">(PROOFTRAIL Controlled Target App)</span>
    </div>
    <nav aria-label="Primary navigation">
      <a href="/events">Events</a>
      <a href="/events/new">Create Event</a>
      <a href="/events/participants">Participants</a>
      <a href="/register">Register</a>
      <a href="/login">Log in</a>
      ${authBadge}
    </nav>
  </header>
  <main>
    ${bodyHtml}
  </main>
</body>
</html>`;
}

async function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 64 * 1024) reject(new Error("Body too large"));
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

async function parseJsonBody<T>(req: IncomingMessage, res: ServerResponse): Promise<T | null> {
  try {
    const raw = await readBody(req);
    return JSON.parse(raw) as T;
  } catch {
    sendJson(res, 400, { error: "Malformed JSON request body." });
    return null;
  }
}

function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

export async function handleDemoRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const urlObj = new URL(req.url ?? "/", "http://localhost");
  const pathname = urlObj.pathname;
  const method = req.method ?? "GET";

  if (method === "GET" && pathname === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (method === "GET" && pathname === "/health") {
    sendJson(res, 200, { ok: true, service: "prooftrail-demo-target" });
    return;
  }

  const state = readState(req);

  // Page: Events listing + event registration + deliberately broken export trigger
  if (method === "GET" && (pathname === "/" || pathname === "/events")) {
    const eventRows = state.events
      .map(
        (ev) => `
      <div class="card">
        <h3>${escapeHtml(ev.title)}</h3>
        <p>Date: ${escapeHtml(ev.date)} &middot; Venue: ${escapeHtml(ev.venue)}</p>
      </div>`,
      )
      .join("");

    const eventOptions = state.events
      .map((ev) => `<option value="${escapeHtml(ev.title)}">${escapeHtml(ev.title)}</option>`)
      .join("");

    const html = layout(
      "Events",
      state,
      `
      <h1>Upcoming Campus Events</h1>
      ${eventRows}
      <div class="card">
        <h2>Student Event Registration</h2>
        <button id="open-reg-btn" type="button">Register for Event</button>
        <button id="export-btn" type="button" class="secondary">Export CSV</button>

        <form id="event-reg-form" class="hidden" aria-label="Student Event Registration">
          <label for="reg-event">Event</label>
          <select id="reg-event" name="eventTitle">${eventOptions}</select>

          <label for="reg-email">Email</label>
          <input id="reg-email" name="email" type="email" placeholder="student@jiit.ac.in" required />

          <label for="reg-role">Participant Role</label>
          <select id="reg-role" name="role">
            <option value="student">student</option>
            <option value="mentor">mentor</option>
          </select>

          <button type="submit">Submit Registration</button>
        </form>

        <div id="status-box" role="status" class="banner success hidden"></div>
        <div id="error-box" role="alert" class="banner error hidden"></div>
      </div>

      <script>
        const openBtn = document.getElementById("open-reg-btn");
        const regForm = document.getElementById("event-reg-form");
        const exportBtn = document.getElementById("export-btn");
        const statusBox = document.getElementById("status-box");
        const errorBox = document.getElementById("error-box");

        openBtn.addEventListener("click", () => {
          regForm.classList.remove("hidden");
          errorBox.classList.add("hidden");
        });

        regForm.addEventListener("submit", async (e) => {
          e.preventDefault();
          const eventTitle = document.getElementById("reg-event").value;
          const email = document.getElementById("reg-email").value;
          const role = document.getElementById("reg-role").value;
          const r = await fetch("/api/events/register", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ eventTitle, email, role })
          });
          const data = await r.json();
          if (r.ok) {
            errorBox.classList.add("hidden");
            statusBox.textContent = "Registration successful for " + data.email + " (" + data.eventTitle + ")";
            statusBox.classList.remove("hidden");
          } else {
            statusBox.classList.add("hidden");
            errorBox.textContent = data.error || "Registration failed";
            errorBox.classList.remove("hidden");
          }
        });

        exportBtn.addEventListener("click", async () => {
          statusBox.classList.add("hidden");
          const r = await fetch("/api/export");
          if (!r.ok) {
            console.error("Participant CSV export endpoint returned HTTP " + r.status);
            errorBox.textContent = "Export service error: HTTP " + r.status + " (broken endpoint)";
            errorBox.classList.remove("hidden");
          } else {
            statusBox.textContent = "Export ready: participants.csv";
            statusBox.classList.remove("hidden");
          }
        });
      </script>
      `,
    );
    sendHtml(res, 200, html);
    return;
  }

  // Page: Account Registration (Claim C1)
  if (method === "GET" && pathname === "/register") {
    const html = layout(
      "Register Account",
      state,
      `
      <div class="card">
        <h1>Create Account</h1>
        <form id="signup-form">
          <label for="signup-email">Email</label>
          <input id="signup-email" type="email" placeholder="alex@jiit.ac.in" required />

          <label for="signup-password">Password</label>
          <input id="signup-password" type="password" placeholder="Minimum 6 characters" required />

          <label for="signup-role">Account Role</label>
          <select id="signup-role">
            <option value="student">student</option>
            <option value="organizer">organizer</option>
          </select>

          <button type="submit">Create Account</button>
        </form>
        <div id="signup-status" role="status" class="banner success hidden"></div>
        <div id="signup-error" role="alert" class="banner error hidden"></div>
      </div>
      <script>
        document.getElementById("signup-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const email = document.getElementById("signup-email").value;
          const password = document.getElementById("signup-password").value;
          const role = document.getElementById("signup-role").value;
          const r = await fetch("/api/auth/register", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email, password, role })
          });
          const data = await r.json();
          const okBox = document.getElementById("signup-status");
          const errBox = document.getElementById("signup-error");
          if (r.ok) {
            errBox.classList.add("hidden");
            okBox.textContent = "Account created for " + data.email;
            okBox.classList.remove("hidden");
          } else {
            okBox.classList.add("hidden");
            errBox.textContent = data.error || "Signup failed";
            errBox.classList.remove("hidden");
          }
        });
      </script>
      `,
    );
    sendHtml(res, 200, html);
    return;
  }

  // Page: Login (Claim C2)
  if (method === "GET" && pathname === "/login") {
    const html = layout(
      "Log in",
      state,
      `
      <div class="card">
        <h1>Log In</h1>
        <p class="notice">Seeded demo accounts: <code>student@jiit.ac.in</code> or <code>organizer@jiit.ac.in</code> (password: <code>DemoPass123!</code>)</p>
        <form id="login-form">
          <label for="login-email">Email</label>
          <input id="login-email" type="email" placeholder="organizer@jiit.ac.in" required />

          <label for="login-password">Password</label>
          <input id="login-password" type="password" required />

          <button type="submit">Sign In</button>
        </form>
        <div id="login-status" role="status" class="banner success hidden"></div>
        <div id="login-error" role="alert" class="banner error hidden"></div>
      </div>
      <script>
        document.getElementById("login-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const email = document.getElementById("login-email").value;
          const password = document.getElementById("login-password").value;
          const r = await fetch("/api/auth/login", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ email, password })
          });
          const data = await r.json();
          const okBox = document.getElementById("login-status");
          const errBox = document.getElementById("login-error");
          if (r.ok) {
            errBox.classList.add("hidden");
            okBox.textContent = "Welcome back, " + data.email;
            okBox.classList.remove("hidden");
          } else {
            okBox.classList.add("hidden");
            errBox.textContent = data.error || "Invalid credentials";
            errBox.classList.remove("hidden");
          }
        });
      </script>
      `,
    );
    sendHtml(res, 200, html);
    return;
  }

  // Page: Create Event (Claim C3)
  if (method === "GET" && pathname === "/events/new") {
    const html = layout(
      "Create Event",
      state,
      `
      <div class="card">
        <h1>Create New Event</h1>
        <form id="create-event-form">
          <label for="event-title">Event Title</label>
          <input id="event-title" type="text" placeholder="Cloud Security Summit" required />

          <label for="event-venue">Venue</label>
          <input id="event-venue" type="text" placeholder="Main Auditorium" required />

          <label for="event-date">Date</label>
          <input id="event-date" type="text" placeholder="2027-01-15" required />

          <button type="submit">Publish Event</button>
        </form>
        <div id="event-status" role="status" class="banner success hidden"></div>
        <div id="event-error" role="alert" class="banner error hidden"></div>
      </div>
      <script>
        document.getElementById("create-event-form").addEventListener("submit", async (e) => {
          e.preventDefault();
          const title = document.getElementById("event-title").value;
          const venue = document.getElementById("event-venue").value;
          const date = document.getElementById("event-date").value;
          const r = await fetch("/api/events", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ title, venue, date })
          });
          const data = await r.json();
          const okBox = document.getElementById("event-status");
          const errBox = document.getElementById("event-error");
          if (r.ok) {
            errBox.classList.add("hidden");
            okBox.textContent = "Event published: " + data.title;
            okBox.classList.remove("hidden");
          } else {
            okBox.classList.add("hidden");
            errBox.textContent = data.error || "Failed to publish event";
            errBox.classList.remove("hidden");
          }
        });
      </script>
      `,
    );
    sendHtml(res, 200, html);
    return;
  }

  // Page: Participant Listing (Working) + Export CSV (Deliberately Broken Claim C5)
  if (method === "GET" && pathname === "/events/participants") {
    const rows = state.participants
      .map(
        (p) => `
      <tr>
        <td>${escapeHtml(p.eventTitle)}</td>
        <td>${escapeHtml(p.email)}</td>
        <td>${escapeHtml(p.role)}</td>
      </tr>`,
      )
      .join("");

    const html = layout(
      "Participants",
      state,
      `
      <div class="card">
        <h1>Registered Participants</h1>
        <button id="export-participants-btn" type="button">Export Participants CSV</button>
        <div id="export-ok" role="status" class="banner success hidden"></div>
        <div id="export-err" role="alert" class="banner error hidden"></div>
        <table>
          <thead>
            <tr><th>Event</th><th>Email</th><th>Role</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <script>
        document.getElementById("export-participants-btn").addEventListener("click", async () => {
          const r = await fetch("/api/export");
          const okBox = document.getElementById("export-ok");
          const errBox = document.getElementById("export-err");
          if (!r.ok) {
            console.error("CSV export service crashed with HTTP " + r.status);
            okBox.classList.add("hidden");
            errBox.textContent = "Export service error: HTTP " + r.status + " (broken endpoint)";
            errBox.classList.remove("hidden");
          } else {
            errBox.classList.add("hidden");
            okBox.textContent = "Export ready: participants.csv";
            okBox.classList.remove("hidden");
          }
        });
      </script>
      `,
    );
    sendHtml(res, 200, html);
    return;
  }

  // API: Auth Register
  if (method === "POST" && pathname === "/api/auth/register") {
    const body = await parseJsonBody<{
      email?: string;
      password?: string;
      role?: "student" | "organizer";
    }>(req, res);
    if (!body) return;
    if (!body.email || !body.email.includes("@") || !body.password || body.password.length < 6) {
      sendJson(res, 400, { error: "Valid email and password (>= 6 chars) required." });
      return;
    }
    const role = body.role === "organizer" ? "organizer" : "student";
    const exists = state.users.some((u) => u.email.toLowerCase() === body.email!.toLowerCase());
    if (!exists) {
      state.users.push({
        email: body.email,
        passwordHash: hashPassword(body.password),
        role,
      });
    }
    state.currentUser = { email: body.email, role };
    setStateCookie(res, state);
    sendJson(res, 201, { ok: true, email: body.email, role });
    return;
  }

  // API: Auth Login
  if (method === "POST" && pathname === "/api/auth/login") {
    const body = await parseJsonBody<{ email?: string; password?: string }>(req, res);
    if (!body) return;
    const matched = state.users.find(
      (u) =>
        u.email.toLowerCase() === (body.email ?? "").toLowerCase() &&
        u.passwordHash === hashPassword(body.password ?? ""),
    );
    if (!matched) {
      sendJson(res, 401, { error: "Invalid email or password." });
      return;
    }
    state.currentUser = { email: matched.email, role: matched.role };
    setStateCookie(res, state);
    sendJson(res, 200, { ok: true, email: matched.email, role: matched.role });
    return;
  }

  // API: Create Event
  if (method === "POST" && pathname === "/api/events") {
    const body = await parseJsonBody<{
      title?: string;
      venue?: string;
      date?: string;
    }>(req, res);
    if (!body) return;
    if (!body.title || !body.venue || !body.date) {
      sendJson(res, 400, { error: "Event title, venue, and date are required." });
      return;
    }
    const created: DemoEvent = {
      id: `evt-${Date.now()}`,
      title: body.title.trim(),
      venue: body.venue.trim(),
      date: body.date.trim(),
    };
    state.events.push(created);
    setStateCookie(res, state);
    sendJson(res, 201, created);
    return;
  }

  // API: Student Event Registration
  if (method === "POST" && pathname === "/api/events/register") {
    const body = await parseJsonBody<{
      eventTitle?: string;
      email?: string;
      role?: string;
    }>(req, res);
    if (!body) return;
    if (!body.email || !body.email.includes("@")) {
      sendJson(res, 400, { error: "Please enter a valid email address." });
      return;
    }
    const eventTitle = body.eventTitle || state.events[0]?.title || "Inner Circle Hack '26";
    const role = body.role === "mentor" ? "mentor" : "student";
    state.participants.push({
      eventTitle,
      email: body.email.trim(),
      role,
      registeredAt: new Date().toISOString(),
    });
    setStateCookie(res, state);
    sendJson(res, 201, { ok: true, eventTitle, email: body.email.trim(), role });
    return;
  }

  // API: Deliberately Broken Export Endpoint (Claim C5)
  if (method === "GET" && pathname === "/api/export") {
    sendJson(res, 500, {
      error: "Export generator failed: CSV serializer missing",
      code: "EXPORT_STREAM_ERROR",
    });
    return;
  }

  sendHtml(
    res,
    404,
    layout("Not Found", state, `<div class="card"><h1>404 — Page Not Found</h1></div>`),
  );
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  await handleDemoRequest(req, res);
}
