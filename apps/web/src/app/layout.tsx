import type { Metadata } from "next";
import "./globals.css";
import { CosmicSplash } from "@/components/CosmicSplash";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { PageTransition } from "@/components/PageTransition";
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
      <body className="relative flex min-h-screen flex-col antialiased selection:bg-amber-200/70 selection:text-stone-900">
        <CosmicSplash />
        <StarlightBackdrop />
        <Navbar />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
          <PageTransition>{children}</PageTransition>
        </main>
        <Footer />
      </body>
    </html>
  );
}
