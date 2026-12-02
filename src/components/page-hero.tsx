const TONES = {
  green: "linear-gradient(135deg, #10b981 0%, #0ea5e9 100%)",
  amber: "linear-gradient(135deg, #f59e0b 0%, #f43f5e 100%)",
  rose: "linear-gradient(135deg, #f43f5e 0%, #fb923c 100%)",
  blue: "linear-gradient(135deg, #0ea5e9 0%, #6366f1 100%)",
  violet: "linear-gradient(135deg, #8b5cf6 0%, #ec4899 100%)",
  teal: "linear-gradient(135deg, #14b8a6 0%, #22c55e 100%)",
  pink: "linear-gradient(135deg, #ec4899 0%, #f97316 100%)",
} as const;

/** Cabecera de color de cada pantalla: título, la cifra principal y una frase corta. */
export function PageHero({ tone, icon, title, big, sub, children }: {
  tone: keyof typeof TONES; icon: string; title: string; big?: string; sub?: React.ReactNode; children?: React.ReactNode;
}) {
  return (
    <header className="hero p-5" style={{ background: TONES[tone] }}>
      <p className="text-sm font-bold opacity-90">{icon} {title}</p>
      {big && <p className="mt-1 text-3xl font-extrabold tabular-nums md:text-4xl">{big}</p>}
      {sub && <p className="mt-1 text-xs font-semibold opacity-90">{sub}</p>}
      {children}
    </header>
  );
}
