import { borrarProducto, cambiarDisponibilidad, guardarProductos, leerProductos } from "@/lib/bd";
import { logError } from "@/lib/log";
import { LIMITES_PRODUCTOS, normalizarProducto } from "@/lib/productos";

// La lista de productos y precios de la tienda. GET la lee; PUT guarda (crea o actualiza) los que le lleguen;
// DELETE ?id= borra uno. Al enviar, el precio va en euros («2,50» o 2.5); se guarda y se devuelve en céntimos.

export const dynamic = "force-dynamic";

const fallo = (status: number, error: string) => Response.json({ ok: false, error }, { status });

export async function GET() {
  try {
    return Response.json({ ok: true, productos: await leerProductos() });
  } catch (e) {
    logError("al leer los productos", e);
    return fallo(500, "Algo ha fallado. Vuelve a intentarlo en un momento.");
  }
}

export async function PUT(request: Request) {
  const cuerpo = (await request.json().catch(() => null)) as { productos?: unknown } | null;
  if (!Array.isArray(cuerpo?.productos) || cuerpo.productos.length === 0 || cuerpo.productos.length > 100) {
    return fallo(400, "No se ha entendido la lista de productos");
  }
  // Solo {id, disponible}: cambia «hay / no hay» sin tocar nombre ni precio (no pisa lo que otro haya cambiado).
  const soloDisponible = cuerpo.productos.length === 1 ? (cuerpo.productos[0] as { id?: unknown; disponible?: unknown; nombre?: unknown; precio?: unknown }) : null;
  if (soloDisponible && typeof soloDisponible.id === "string" && typeof soloDisponible.disponible === "boolean" && soloDisponible.nombre === undefined && soloDisponible.precio === undefined) {
    try {
      if (!(await cambiarDisponibilidad(soloDisponible.id, soloDisponible.disponible))) return fallo(404, "Ese producto ya no existe");
      return Response.json({ ok: true, productos: await leerProductos() });
    } catch (e) {
      logError("al cambiar la disponibilidad", e);
      return fallo(500, "Algo ha fallado. Vuelve a intentarlo en un momento.");
    }
  }
  const productos = cuerpo.productos.map((p) => normalizarProducto(p));
  if (productos.some((p) => p === null)) return fallo(400, "Cada producto necesita un nombre y un precio válido");
  try {
    const actuales = await leerProductos();
    // Un producto sin id que se llama como otro ya guardado lo actualiza, en vez de duplicarlo.
    const porNombre = new Map(actuales.map((p) => [p.nombre.toLowerCase(), p.id]));
    const validos = (productos as NonNullable<(typeof productos)[number]>[]).map((p, i) => {
      const id = (cuerpo.productos as { id?: unknown }[])[i]?.id;
      return typeof id === "string" ? p : { ...p, id: porNombre.get(p.nombre.toLowerCase()) ?? p.id };
    });
    const ids = new Set(actuales.map((p) => p.id));
    const nuevos = validos.filter((p) => !ids.has(p.id)).length;
    if (actuales.length + nuevos > LIMITES_PRODUCTOS.maximo) return fallo(400, `No caben más de ${LIMITES_PRODUCTOS.maximo} productos`);
    await guardarProductos(validos);
    return Response.json({ ok: true, productos: await leerProductos() });
  } catch (e) {
    logError("al guardar los productos", e);
    return fallo(500, "Algo ha fallado. Vuelve a intentarlo en un momento.");
  }
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) return fallo(400, "Falta el producto");
  try {
    if (!(await borrarProducto(id))) return fallo(404, "Ese producto ya no existe");
    return Response.json({ ok: true, productos: await leerProductos() });
  } catch (e) {
    logError("al borrar un producto", e);
    return fallo(500, "Algo ha fallado. Vuelve a intentarlo en un momento.");
  }
}
