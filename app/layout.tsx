import type { Metadata } from "next";
import Link from "next/link";
import { Anton, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import { QueueTick } from "@/components/QueueTick";
import "./globals.css";

const anton = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-anton",
  display: "swap",
});

const plex = IBM_Plex_Sans({
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  variable: "--font-plex",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  weight: ["400", "500"],
  subsets: ["latin"],
  variable: "--font-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "CARAÍ — laudo de custo-benefício",
  description:
    "Análise de carros com FIPE, busca online e ranking de custo-benefício por critério.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="pt-BR"
      className={`${anton.variable} ${plex.variable} ${plexMono.variable}`}
    >
      <body className="min-h-dvh flex flex-col">
        <QueueTick />
        <header className="border-b border-rule">
          <div className="mx-auto flex w-full max-w-6xl items-baseline justify-between gap-6 px-5 py-4">
            <Link href="/" className="group flex items-baseline gap-2">
              <span className="font-display text-3xl leading-none tracking-tight">
                CAR<span className="text-accent">AÍ</span>
              </span>
              <span className="hidden font-mono text-[9px] uppercase tracking-[0.2em] text-ink-2 sm:inline">
                laudo veicular
              </span>
            </Link>
            <nav className="flex items-baseline gap-5 font-mono text-[10px] uppercase tracking-[0.18em]">
              <Link href="/" className="hover:text-accent">
                fichas
              </Link>
              <Link href="/ranking" className="hover:text-accent">
                ranking
              </Link>
              <Link href="/comparativo" className="hover:text-accent">
                comparar
              </Link>
              <Link href="/acompanhamento" className="hover:text-accent">
                execução
              </Link>
            </nav>
          </div>
        </header>

        <main className="flex-1">{children}</main>

        <footer className="border-t border-rule">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-4 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2">
            <span>FIPE · Tavily · Gemini · Groq</span>
            <span>preços com data de captura · oferta sem URL não pontua</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
