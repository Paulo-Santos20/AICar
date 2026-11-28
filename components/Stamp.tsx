const TONES = {
  verify: "text-verify",
  warn: "text-warn",
  accent: "text-accent",
  ink: "text-ink",
  paper: "text-paper-night",
} as const;

export function Stamp({
  children,
  tone = "ink",
  small = false,
}: {
  children: React.ReactNode;
  tone?: keyof typeof TONES;
  small?: boolean;
}) {
  return (
    <span className={`stamp ${small ? "stamp-sm" : ""} ${TONES[tone]}`}>{children}</span>
  );
}

export function statusTone(status: string): keyof typeof TONES {
  if (status === "complete") return "verify";
  if (status === "partial") return "warn";
  if (status === "failed") return "accent";
  if (status === "running") return "ink";
  return "ink";
}

export function statusLabel(status: string) {
  return (
    {
      complete: "completo",
      partial: "parcial",
      failed: "falhou",
      running: "rodando",
      stale: "travado",
    }[status] ?? status
  );
}

export function scoreTone(score: number): keyof typeof TONES {
  if (score >= 7) return "verify";
  if (score >= 5) return "ink";
  return "accent";
}
