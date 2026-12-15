import { leerProductos } from "@/lib/bd";
import { leerFotoProductos } from "@/lib/leer-foto-productos";
import { logError } from "@/lib/log";

// Lee una foto con el modelo y devuelve los productos que ve. No guarda nada: la clienta los revisa y los guarda.
// Va como {"dataUrl": "data:image/jpeg;base64,…"} (la foto ya reducida en el móvil).

export const dynamic = "force-dynamic";
const LIMITE_BYTES = 4_000_000;

const fallo = (status: number, error: string) => Response.json({ ok: false, error }, { status });

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > LIMITE_BYTES) return fallo(413, "La foto es demasiado grande");
  const cuerpo = (await request.json().catch(() => null)) as { dataUrl?: unknown } | null;
  if (typeof cuerpo?.dataUrl !== "string" || cuerpo.dataUrl.length > LIMITE_BYTES) return fallo(400, "No se ha recibido la foto");
  try {
    const leidos = await leerFotoProductos(cuerpo.dataUrl, { senal: request.signal });
    const actuales = await leerProductos();
    // Si ya existe un producto con ese nombre, se propone actualizarlo en vez de duplicarlo.
    const porNombre = new Map(actuales.map((p) => [p.nombre.toLowerCase(), p]));
    const productos = leidos.map((l) => {
      const existente = porNombre.get(l.nombre.toLowerCase());
      return { ...l, id: existente?.id ?? null, precioAnterior: existente?.precio ?? null };
    });
    return Response.json({ ok: true, productos });
  } catch (e) {
    const status = (e as { status?: unknown }).status;
    if (status === 400 && e instanceof Error) return fallo(400, e.message);
    logError("al leer la foto de productos", e);
    return fallo(500, "No he podido leer la foto. Prueba con otra, con más luz y más cerca.");
  }
}
