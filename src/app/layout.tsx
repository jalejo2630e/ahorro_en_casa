import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import { connection } from "next/server";
import { Suspense } from "react";
import { Nav } from "@/components/nav";
import { getCurrentUser } from "@/lib/auth";
import { listCategories } from "@/lib/finance";
import { iconFor } from "@/lib/format";
import { countPending } from "@/lib/inbox";
import "./globals.css";

const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Ahorro en casa",
  description: "Finanzas personales y familiares: pagos, ahorro y metas.",
  icons: { icon: "/icons/192", apple: "/icons/180" },
  appleWebApp: { capable: true, title: "Ahorro", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#059669",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // usa toda la pantalla; el menú respeta la barra inferior del teléfono
};

/** Menú con las categorías para la hoja de "agregar gasto". Sin sesión no se cargan. */
async function NavWithData() {
  await connection();
  const user = await getCurrentUser();
  const categories = user
    ? listCategories()
        .sort((a, b) => a.name.localeCompare(b.name, "es"))
        .map((c) => ({ name: c.name, color: c.color, icon: iconFor(c.name, c.icon) }))
    : [];
  return <Nav categories={categories} pending={user ? countPending() : 0} />;
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${nunito.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col overflow-x-clip md:flex-row">
        <Suspense fallback={<Nav />}>
          <NavWithData />
        </Suspense>
        <main className="mx-auto w-full min-w-0 max-w-4xl flex-1 px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-6 md:px-8 md:pb-10">
          {children}
        </main>
      </body>
    </html>
  );
}
