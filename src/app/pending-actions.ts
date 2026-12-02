"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { addPending, confirmPending, dismissPending } from "@/lib/inbox";

const idSchema = z.object({ id: z.coerce.number().int().positive() });

/** Confirma un movimiento por confirmar (con lo que hayas corregido) y lo aplica a la app. */
export async function confirmPendingAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const raw = Object.fromEntries(formData);
  const parsed = idSchema
    .extend({
      kind: z.enum(["gasto", "ingreso", "pago"]).optional(),
      amount: z.string().optional().transform((s) => (s && s.trim() !== "" ? Number(s.replace(/\D/g, "")) : undefined)),
      concept: z.string().max(120).optional(),
      category: z.string().max(60).optional(),
    })
    .safeParse(raw);
  if (!parsed.success) redirect("/pendientes?error=" + encodeURIComponent("Revisa los datos (el monto debe ser un número)."));
  let message: string;
  try {
    message = confirmPending(
      parsed.data.id,
      { kind: parsed.data.kind, amount: parsed.data.amount, concept: parsed.data.concept, category: parsed.data.category || null },
      user.id,
    ).message;
  } catch (e) {
    redirect("/pendientes?error=" + encodeURIComponent(e instanceof Error ? e.message : "No se pudo confirmar"));
  }
  revalidatePath("/", "layout");
  redirect("/pendientes?ok=" + encodeURIComponent(message));
}

/** Descarta un movimiento por confirmar: no se aplica nada. */
export async function dismissPendingAction(formData: FormData): Promise<void> {
  await requireUser();
  const parsed = idSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new Error("Datos inválidos");
  dismissPending(parsed.data.id);
  revalidatePath("/", "layout");
  redirect("/pendientes?ok=" + encodeURIComponent("Descartado: no se anotó nada."));
}

/** Pega el texto de un SMS o notificación del banco: la app saca monto y tipo y lo deja por confirmar. */
export async function pasteMessageAction(formData: FormData): Promise<void> {
  await requireUser();
  const parsed = z.object({ text: z.string().trim().min(3).max(500) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect("/pendientes?error=" + encodeURIComponent("Pega el texto del mensaje."));
  try {
    addPending({ text: parsed.data.text, source: "pegado" });
  } catch (e) {
    redirect("/pendientes?error=" + encodeURIComponent(e instanceof Error ? e.message : "No se pudo leer el mensaje"));
  }
  revalidatePath("/", "layout");
  redirect("/pendientes?ok=" + encodeURIComponent("Listo: revísalo abajo y confírmalo."));
}
