import type { Metadata } from "next";
import "./globals.css";
import { Navbar } from "@/components/Navbar";
import { StarlightBackdrop } from "@/components/StarlightBackdrop";

export const metadata: Metadata = {
  title: "PROOFTRAIL — Claim-to-Evidence Software Verification",
  description:
    "Connect advertised software feature claims with independently executed Playwright tests, immutable step logs, and SHA-256 evidence.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="relative min-h-screen antialiased selection:bg-amber-200/70 selection:text-stone-900">
        <StarlightBackdrop />
        <Navbar />
        <main className="animate-fade-up mx-auto max-w-6xl px-4 py-8 sm:px-6">
          {children}
        </main>
      </body>
    </html>
  );
}
