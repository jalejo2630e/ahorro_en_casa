import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { dbPath } from "@/lib/db-path";

/** Descarga una copia consistente de la base (archivo .db). Solo el administrador, para guardarla fuera del servidor. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Inicia sesión" }, { status: 401 });
  if (me.role !== "admin") return NextResponse.json({ error: "Solo el administrador" }, { status: 403 });

  const tmp = path.join(os.tmpdir(), `ahorro-descarga-${Date.now()}.db`);
  const conn = new Database(dbPath(), { readonly: true });
  try {
    await conn.backup(tmp);
  } finally {
    conn.close();
  }
  try {
    const bytes = fs.readFileSync(tmp);
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(bytes, {
      headers: {
        "content-type": "application/octet-stream",
        "content-disposition": `attachment; filename="ahorro-en-casa-${stamp}.db"`,
        "cache-control": "no-store",
      },
    });
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
