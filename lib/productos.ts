// La lista de productos con precio y disponibilidad (la frutería la actualiza cada semana desde el
// móvil). Puro: lo usan el servidor, el navegador y el asistente. Los precios los decide esta lista,
// nunca el modelo: el asistente solo los lee de la tabla que le añade `bloqueProductos`.

export const UNIDADES = ["kg", "unidad", "manojo", "bandeja", "caja"] as const;
export type Unidad = (typeof UNIDADES)[number];

export const NOMBRES_UNIDAD: Record<Unidad, string> = { kg: "kilo", unidad: "unidad", manojo: "manojo", bandeja: "bandeja", caja: "caja" };

export interface Producto {
  id: string;
  nombre: string;
  unidad: Unidad;
  /** En céntimos de euro, por la unidad (por kilo si la unidad es kg). */
  precio: number;
  disponible: boolean;
}

export const LIMITES_PRODUCTOS = { nombre: 60, maximo: 300, precioMaximo: 100_000 /* 1.000 € */ };

const esUnidad = (v: unknown): v is Unidad => (UNIDADES as readonly unknown[]).includes(v);

/** Quita saltos de línea y barras: el nombre va dentro de una tabla del prompt y no puede colar instrucciones. */
export function limpiarNombre(texto: string): string {
  return Array.from(
    String(texto ?? "")
      .replace(/[\r\n|#*`<>]/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  )
    .slice(0, LIMITES_PRODUCTOS.nombre)
    .join("")
    .trim();
}

/** «2,5», «2.50 €» o 2.5 → 250 céntimos. Lo que no es un precio razonable, null. */
export function centimosDe(valor: unknown): number | null {
  const euros =
    typeof valor === "number" ? valor : Number(String(valor ?? "").replace(/[€\s]/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", "."));
  if (!Number.isFinite(euros) || euros < 0) return null;
  const centimos = Math.round(euros * 100);
  return centimos <= LIMITES_PRODUCTOS.precioMaximo ? centimos : null;
}

/** Un producto entrante, revisado. Lo que no vale (sin nombre, precio absurdo) devuelve null. */
export function normalizarProducto(v: unknown, nuevoId: () => string = () => crypto.randomUUID()): Producto | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const nombre = limpiarNombre(typeof o.nombre === "string" ? o.nombre : "");
  const precio = centimosDe(o.precio);
  if (!nombre || precio === null) return null;
  const id = typeof o.id === "string" && /^[A-Za-z0-9-]{1,64}$/.test(o.id) ? o.id : nuevoId();
  return { id, nombre, unidad: esUnidad(o.unidad) ? o.unidad : "kg", precio, disponible: o.disponible !== false };
}

/** 250 → «2,50 €». */
export function formatoPrecio(centimos: number): string {
  return `${(centimos / 100).toFixed(2).replace(".", ",")} €`;
}

/** Cómo se dice el precio: «2,50 € el kilo (500 g: 1,25 €)» o «1,20 € la unidad». */
export function textoPrecio(p: Pick<Producto, "unidad" | "precio">): string {
  if (p.unidad === "kg") return `${formatoPrecio(p.precio)} el kilo (500 g: ${formatoPrecio(Math.ceil(p.precio / 2))})`;
  const femenino = p.unidad === "unidad" || p.unidad === "bandeja" || p.unidad === "caja";
  return `${formatoPrecio(p.precio)} ${femenino ? "la" : "el"} ${NOMBRES_UNIDAD[p.unidad]}`;
}

/**
 * El bloque que se añade a las instrucciones del asistente en cada mensaje. Sin productos, nada. La tabla no
 * lleva columnas «Ref» y «Estado» a propósito: eso activaría el catálogo de citas (los pisos de la inmobiliaria).
 */
export function bloqueProductos(productos: Producto[]): string {
  if (productos.length === 0) return "";
  const filas = [...productos]
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
    .map((p) => `| ${limpiarNombre(p.nombre)} | ${textoPrecio(p)} | ${p.disponible ? "Hay" : "Ahora mismo no hay"} |`);
  return [
    "## Productos, precios y disponibilidad de hoy",
    "Esta tabla es lo único que sabes de productos. Si algo no está en ella, di que no lo tienes apuntado y ofrece pasar con una persona de la tienda. Nunca calcules ni inventes precios que no estén escritos aquí.",
    "",
    "| Producto | Precio | Disponibilidad |",
    "| --- | --- | --- |",
    ...filas,
  ].join("\n");
}

/** Las instrucciones con la tabla de productos al final (si hay productos). */
export function conProductos(instrucciones: string, productos: Producto[]): string {
  const bloque = bloqueProductos(productos);
  return bloque ? `${instrucciones.trimEnd()}\n\n${bloque}\n` : instrucciones;
}
