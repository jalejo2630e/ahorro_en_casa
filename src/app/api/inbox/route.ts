import { z } from "zod";
import { addPending, pendingNotice } from "@/lib/inbox";
import { sendToAll } from "@/lib/push";
import { authorizeInbox } from "@/mcp/auth";

// Acepta "45000", "$45.000" o 45000
const money = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === "number" ? Math.round(v) : Number(v.replace(/[^\d]/g, ""))))
  .pipe(z.number().int().positive());

const body = z.object({
  text: z.string().max(500).optional(), // el texto del SMS o de la notificación
  amount: money.optional(),
  kind: z.enum(["gasto", "ingreso", "pago"]).optional(),
  concept: z.string().max(120).optional(),
  category: z.string().max(60).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/**
 * Buzón para el celular: una automatización (Tasker, MacroDroid, Atajos de iOS…) o una IA manda aquí lo que leyó
 * (un SMS del banco, una notificación). Queda POR CONFIRMAR y se avisa al celular; no se aplica nada solo.
 * Uso: POST con `Authorization: Bearer <INBOX_TOKEN>` y JSON {"text": "Compra por $45.000 en Exito"}.
 */
export async function POST(req: Request): Promise<Response> {
  const denied = authorizeInbox(req);
  if (denied) return denied;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "JSON inválido" }, { status: 400 });
  try {
    const r = addPending({ ...parsed.data, source: "webhook" });
    if (!r.duplicate) await sendToAll(pendingNotice(r.item)).catch(() => undefined);
    return Response.json({ ok: true, id: r.item.id, duplicate: r.duplicate, kind: r.item.kind, amount: r.item.amount, concept: r.item.concept });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "No se pudo guardar" }, { status: 422 });
  }
}
