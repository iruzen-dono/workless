import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "sonner";
import { Providers } from "./providers";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const DESCRIPTION =
  "Moteur de workflows auto-hébergé : chaque exécution laisse une trace, l'étape échouée se reprend sans rejouer le reste, l'audit s'exporte. 22 types d'étapes, MIT.";

// L'URL publique de l'instance : les meta og:image/og:url doivent être absolues.
// Sans metadataBase, Next prend le port du serveur de build (3100 dans l'e2e).
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Workless — chaque exécution laisse une trace",
  description: DESCRIPTION,
  openGraph: {
    title: "Workless — chaque exécution laisse une trace",
    description: DESCRIPTION,
    type: "website",
    locale: "fr_FR",
    siteName: "Workless",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr" className={`dark ${geistSans.variable} ${geistMono.variable}`}>
      <body className="antialiased">
        <Providers>
          {children}
          <Toaster position="bottom-right" theme="dark" />
        </Providers>
      </body>
    </html>
  );
}
