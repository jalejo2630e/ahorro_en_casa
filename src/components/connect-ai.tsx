import { headers } from "next/headers";

const code = "block overflow-x-auto whitespace-pre-wrap break-all rounded-xl bg-slate-100 px-3 py-2 font-mono text-[12px] dark:bg-slate-800";
const step = "list-decimal space-y-1.5 pl-5 text-sm";

/** Dirección pública de la app: APP_URL si está, o la dirección con la que se abrió esta página. */
async function baseUrl(): Promise<string> {
  const env = process.env.APP_URL?.trim().replace(/\/$/, "");
  if (env) return env;
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  return `${host.startsWith("localhost") ? "http" : "https"}://${host}`;
}

/**
 * Guía para conectar la IA del celular (Claude, Gemini, Siri) y las notificaciones del banco.
 * Las claves solo se muestran al administrador.
 */
export async function ConnectAI({ isAdmin }: { isAdmin: boolean }) {
  const url = await baseUrl();
  const mcpToken = isAdmin ? process.env.MCP_REMOTE_TOKEN : undefined;
  const inboxToken = isAdmin ? process.env.INBOX_TOKEN : undefined;
  const mcpUrl = `${url}/api/mcp/${mcpToken ?? "<TU_CLAVE_MCP>"}`;
  const inbox = `${url}/api/inbox`;

  return (
    <section className="card space-y-3" aria-label="Conectar tu IA">
      <div>
        <h2 className="text-lg font-extrabold">🤖 Conectar tu IA y las notificaciones</h2>
        <p className="text-sm text-slate-500">
          Dile a tu IA «gasté 45.000 en el mercado» o manda el SMS del banco, y se anota en la app. Lo que llega de
          notificaciones queda en <strong>Por confirmar</strong> hasta que lo apruebes.
        </p>
      </div>

      {isAdmin ? (
        <div className="space-y-2 rounded-2xl bg-amber-50 p-3 text-xs dark:bg-amber-950/40">
          <p className="font-bold text-amber-800 dark:text-amber-200">🔑 Tus claves (no las compartas: dan acceso a tus finanzas)</p>
          <label className="block font-bold">
            Dirección del MCP para Claude
            <input readOnly value={mcpToken ? mcpUrl : "No configurada (falta MCP_REMOTE_TOKEN en el servidor)"} className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900" />
          </label>
          <label className="block font-bold">
            Clave del buzón (INBOX_TOKEN)
            <input readOnly value={inboxToken ?? "No configurada (falta INBOX_TOKEN en el servidor)"} className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900" />
          </label>
        </div>
      ) : (
        <p className="rounded-2xl bg-slate-100 p-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">Las claves las ve solo el administrador.</p>
      )}

      <details className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/50">
        <summary className="cursor-pointer text-sm">🟠 Claude (celular o computador)</summary>
        <ol className={`${step} mt-2`}>
          <li>Abre Claude → <strong>Configuración → Conectores</strong> (o “Connectors”).</li>
          <li>Toca <strong>Agregar conector personalizado</strong> (“Add custom connector”).</li>
          <li>Nombre: <code>Ahorro en casa</code>. En la dirección pega la <strong>Dirección del MCP</strong> de arriba. Déjalo sin clave extra: la clave ya va dentro de la dirección.</li>
          <li>Guarda y activa el conector en la conversación. Prueba: «Gasté 45.000 en el mercado» o «¿cuánto me queda libre?».</li>
        </ol>
        <p className="mt-2 text-xs text-slate-500">
          «Registrar gasto» anota directo; «proponer movimiento» lo deja en Por confirmar. Si tu plan de Claude no permite
          conectores personalizados, usa la caja de pegar mensajes en Por confirmar.
        </p>
      </details>

      <details className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/50">
        <summary className="cursor-pointer text-sm">🔵 Gemini (Android)</summary>
        <div className="mt-2 space-y-2 text-sm">
          <p>Gemini <strong>no puede conectarse a servidores propios</strong> (no acepta MCP), así que no se conecta directo. Opciones:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Copia el SMS del banco y pégalo en <strong>Más → Por confirmar → “Pegar mensaje del banco”</strong>.</li>
            <li>O usa una app de automatización (MacroDroid o HTTP Shortcuts, ver abajo) para mandarlo solo.</li>
          </ul>
        </div>
      </details>

      <details className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/50">
        <summary className="cursor-pointer text-sm">⚪ Siri / Atajos de iPhone</summary>
        <ol className={`${step} mt-2`}>
          <li>En <strong>Atajos</strong> crea uno nuevo y agrega «Solicitar entrada» (texto, «¿Qué gastaste?»).</li>
          <li>Agrega «Obtener contenido de URL»: método <strong>POST</strong>, URL <code>{inbox}</code>.</li>
          <li>Encabezado <code>Authorization</code> = <code>Bearer &lt;clave del buzón&gt;</code>. Cuerpo: JSON con <code>text</code> = la entrada.</li>
          <li>Ponle de nombre «Gasto» y di: «Oye Siri, Gasto». Llega a Por confirmar.</li>
        </ol>
      </details>

      <details className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/50">
        <summary className="cursor-pointer text-sm">⚙️ Notificaciones del banco solas (MacroDroid / HTTP Shortcuts)</summary>
        <div className="mt-2 space-y-2 text-sm">
          <p>Crea una macro: <strong>cuando llegue una notificación del banco → enviar una petición HTTP</strong>:</p>
          <code className={code}>POST {inbox}</code>
          <code className={code}>Authorization: Bearer {inboxToken ?? "<clave del buzón>"}</code>
          <code className={code}>{`{"text": "<texto de la notificación>"}`}</code>
          <p className="text-xs text-slate-500">
            La app saca el monto, si fue gasto o ingreso y el comercio. Te llega un aviso y lo apruebas en Por confirmar.
            Mismo aviso repetido no se duplica.
          </p>
        </div>
      </details>
    </section>
  );
}
