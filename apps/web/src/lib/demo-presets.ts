import type { ClaimPriority, TestStep } from "@prooftrail/shared";

export interface DemoPresetClaim {
  code: string;
  title: string;
  description: string;
  expectedBehaviour: string;
  priority: ClaimPriority;
  linkedTest?: {
    name: string;
    description: string;
    steps: TestStep[];
  };
}

export const DEMO_EVENTHUB_PRESET: DemoPresetClaim[] = [
  {
    code: "C1",
    title: "Users can register an account",
    description: "New participants can sign up via the registration page.",
    expectedBehaviour: "Submitting valid email, password, and role shows account creation confirmation.",
    priority: "critical",
    linkedTest: {
      name: "Account registration flow",
      description: "Verifies user signup on /register",
      steps: [
        { action: "navigate", url: "/register" },
        { action: "fill", target: { label: "Email" }, value: "ananya@jiit.ac.in" },
        { action: "fill", target: { label: "Password" }, value: "StrongPass123!" },
        { action: "select", target: { label: "Account Role" }, value: "student" },
        { action: "click", target: { role: "button", name: "Create Account" } },
        { action: "assertText", target: { role: "status" }, value: "Account created for ananya@jiit.ac.in" },
        { action: "screenshot", label: "c1-account-created" },
      ],
    },
  },
  {
    code: "C2",
    title: "Users can log in",
    description: "Registered organizers and students can sign in with credentials.",
    expectedBehaviour: "Valid credentials render the welcome banner.",
    priority: "critical",
    linkedTest: {
      name: "Organizer login flow",
      description: "Verifies seeded organizer account login on /login",
      steps: [
        { action: "navigate", url: "/login" },
        { action: "fill", target: { label: "Email" }, value: "organizer@jiit.ac.in" },
        { action: "fill", target: { label: "Password" }, value: "DemoPass123!" },
        { action: "click", target: { role: "button", name: "Sign In" } },
        { action: "assertText", target: { role: "status" }, value: "Welcome back, organizer@jiit.ac.in" },
        { action: "screenshot", label: "c2-login-verified" },
      ],
    },
  },
  {
    code: "C3",
    title: "Organizers can create events",
    description: "Event organizers can publish a new campus event.",
    expectedBehaviour: "Submitting event title, venue, and date publishes the event.",
    priority: "high",
    linkedTest: {
      name: "Publish new campus event",
      description: "Creates a new event via /events/new",
      steps: [
        { action: "navigate", url: "/events/new" },
        { action: "fill", target: { label: "Event Title" }, value: "AI Reliability Track" },
        { action: "fill", target: { label: "Venue" }, value: "JIIT Auditorium" },
        { action: "fill", target: { label: "Date" }, value: "2027-01-12" },
        { action: "click", target: { role: "button", name: "Publish Event" } },
        { action: "assertText", target: { role: "status" }, value: "Event published: AI Reliability Track" },
        { action: "screenshot", label: "c3-event-published" },
      ],
    },
  },
  {
    code: "C4",
    title: "Students can register for events & appear in participant list",
    description: "Students register on /events and immediately show up on /events/participants.",
    expectedBehaviour: "Registration succeeds and participant email appears in the listing table.",
    priority: "critical",
    linkedTest: {
      name: "Student event registration & participant list",
      description: "Registers a student and verifies listing on /events/participants",
      steps: [
        { action: "navigate", url: "/events" },
        { action: "click", target: { role: "button", name: "Register for Event" } },
        { action: "fill", target: { label: "Email" }, value: "rohan@jiit.ac.in" },
        { action: "click", target: { role: "button", name: "Submit Registration" } },
        { action: "assertText", target: { role: "status" }, value: "Registration successful for rohan@jiit.ac.in" },
        { action: "navigate", url: "/events/participants" },
        { action: "assertText", value: "rohan@jiit.ac.in" },
        { action: "screenshot", label: "c4-participant-listed" },
      ],
    },
  },
  {
    code: "C5",
    title: "Organizers can export participants as CSV",
    description: "Clicking Export Participants CSV generates a downloadable CSV export.",
    expectedBehaviour: "Export status confirms participants.csv is ready (currently broken: HTTP 500).",
    priority: "high",
    linkedTest: {
      name: "Export participants CSV",
      description: "Expected to fail while /api/export returns HTTP 500",
      steps: [
        { action: "navigate", url: "/events/participants" },
        { action: "click", target: { role: "button", name: "Export Participants CSV" } },
        { action: "assertText", value: "Export ready: participants.csv" },
      ],
    },
  },
  {
    code: "C6",
    title: "Organizers receive email summary digest",
    description: "Daily digest notifications are sent automatically to event leads.",
    expectedBehaviour: "Unverified claim kept intentionally without tests to prove Untested state.",
    priority: "low",
  },
];
