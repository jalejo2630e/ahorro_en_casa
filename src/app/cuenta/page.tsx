import { connection } from "next/server";
import { Suspense } from "react";
import { logoutAction } from "@/app/auth-actions";
import { ChangePinForm, CreateUserForm, ResetPinForm, SetEmailForm, ToggleActiveForm } from "@/components/auth-forms";
import { ConnectAI } from "@/components/connect-ai";
import { PushSettings } from "@/components/push-settings";
import { requireUser } from "@/lib/auth";
import { vapidPublicKey } from "@/lib/push";
import { listUsers } from "@/lib/users";

export const metadata = { title: "Cuenta · Ahorro en casa" };

const card = "card";

export default function AccountPage() {
  return (
    <Suspense fallback={<p className="text-slate-500">Cargando tu cuenta…</p>}>
      <Account />
    </Suspense>
  );
}

async function Account() {
  await connection();
  const me = await requireUser();
  const people = me.role === "admin" ? listUsers() : [];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Hola, {me.name}</h1>
          <p className="text-sm text-slate-500">
            Usuario <strong>{me.username}</strong> · {me.role === "admin" ? "Administrador" : "Miembro"}
          </p>
        </div>
        <form action={logoutAction}>
          <button
            type="submit"
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            Salir
          </button>
        </form>
      </header>

      <section className={card} aria-label="Avisos de pagos">
        <h2 className="mb-1 text-lg font-extrabold">Avisos de pagos en el celular</h2>
        <p className="mb-3 text-xs text-slate-500">
          Cada día a partir de las 8 a. m. te avisa de los pagos que vencen hoy, mañana o ya vencieron. Funciona con la app cerrada;
          actívalo en cada celular donde lo quieras.
        </p>
        <PushSettings publicKey={vapidPublicKey()} />
      </section>

      <ConnectAI isAdmin={me.role === "admin"} />

      <section className={card} aria-label="Cambiar PIN">
        <h2 className="mb-3 text-lg font-extrabold">Cambiar mi PIN</h2>
        <div className="max-w-sm">
          <ChangePinForm />
        </div>
      </section>

      {me.role === "admin" && (
        <>
          <section className={card} aria-label="Usuarios">
            <h2 className="mb-1 text-lg font-extrabold">Usuarios</h2>
            <p className="mb-2 text-xs text-slate-500">
              Todos comparten las mismas finanzas; cada movimiento queda con el nombre de quien lo registró.
            </p>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {people.map((p) => {
                const locked = p.locked;
                return (
                  <li key={p.id} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-medium">
                          {p.name} <span className="text-xs font-normal text-slate-500">({p.username})</span>
                        </p>
                        <p className="text-xs text-slate-500">
                          {p.role === "admin" ? "Administrador" : "Miembro"}
                          {!p.active && " · desactivado"}
                          {locked && " · bloqueado por intentos fallidos"}
                        </p>
                      </div>
                      {p.id !== me.id && <ToggleActiveForm userId={p.id} name={p.name} active={p.active} />}
                    </div>
                    <SetEmailForm userId={p.id} name={p.name} email={p.email} />
                    <ResetPinForm userId={p.id} name={p.name} />
                  </li>
                );
              })}
            </ul>
          </section>

          <section className={card} aria-label="Copia de seguridad">
            <h2 className="mb-1 text-lg font-extrabold">Copia de seguridad</h2>
            <p className="mb-3 text-xs text-slate-500">
              La app guarda un respaldo diario en el servidor, pero en el mismo disco. Descarga una copia y guárdala en tu Drive o
              en tu PC de vez en cuando (por ejemplo una vez al mes).
            </p>
            <a
              href="/api/backup"
              download
              className="inline-block rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Descargar copia de la base
            </a>
          </section>

          <section className={card} aria-label="Crear usuario">
            <h2 className="mb-3 text-lg font-extrabold">Crear usuario</h2>
            <div className="max-w-md">
              <CreateUserForm />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
