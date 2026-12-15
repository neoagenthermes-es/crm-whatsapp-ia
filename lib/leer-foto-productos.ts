// Lee una foto (la pizarra de precios, la etiqueta, un tique o el propio puesto) y devuelve los productos
// que se ven, para que la clienta solo tenga que revisarlos. El modelo solo transcribe lo que ve: guardar
// el precio lo hace la clienta con un toque, y el asistente lo lee después de la lista, no de la foto.

import { anthropic } from "@ai-sdk/anthropic";
import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";
import { centimosDe, limpiarNombre, UNIDADES, type Unidad } from "./productos";

const TIEMPO_MAXIMO_MS = 45_000;
const MODELO = "claude-sonnet-5-5"; // leer letra a mano en una pizarra pide el modelo más cuidadoso
const MAXIMO_POR_FOTO = 60;

const esquema = z.object({
  productos: z
    .array(
      z.object({
        nombre: z.string().describe("Nombre del producto tal como se lee, en español: «Tomate pera», «Cocos»"),
        precio: z.number().nullable().describe("El precio en euros que se lee junto al producto, por su unidad. null si no se ve ningún precio"),
        unidad: z.enum(UNIDADES).describe("kg si el precio es por kilo; unidad si es por pieza (cocos, piñas); manojo, bandeja o caja si lo pone"),
      }),
    )
    .describe("Solo lo que se ve en la foto. Si no hay productos, una lista vacía"),
});

export interface ProductoLeido {
  nombre: string;
  /** En céntimos; null si en la foto no se ve el precio. */
  precio: number | null;
  unidad: Unidad;
}

const INSTRUCCIONES = `Eres el ayudante de una frutería. Te llega una foto: una pizarra o cartel de precios, la etiqueta de un producto, un tique o el propio puesto.
Anota cada producto que se vea con su precio en euros y su unidad. Reglas:
- Copia solo lo que se ve. Nunca te inventes un producto ni un precio: si un precio no se lee bien, pon null.
- Si el precio dice «€/kg», «el kilo» o «kg», la unidad es kg. Si es por pieza («1,20 €/ud»), unidad.
- Escribe los nombres en español normal, con la primera letra en mayúscula.
- Ignora lo que no sea un producto de la tienda.`;

export async function leerFotoProductos(dataUrl: string, deps?: { modelo?: LanguageModel; senal?: AbortSignal }): Promise<ProductoLeido[]> {
  const m = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!m) throw Object.assign(new Error("La foto no es una imagen que pueda leer (JPG, PNG o WebP)"), { status: 400 });
  const senal = AbortSignal.any([...(deps?.senal ? [deps.senal] : []), AbortSignal.timeout(TIEMPO_MAXIMO_MS)]);
  const { output } = await generateText({
    model: deps?.modelo ?? anthropic(MODELO),
    system: INSTRUCCIONES,
    output: Output.object({ schema: esquema }),
    maxRetries: 1,
    abortSignal: senal,
    messages: [{ role: "user", content: [{ type: "text", text: "Anota los productos y precios de esta foto." }, { type: "file", data: Buffer.from(m[2], "base64"), mediaType: m[1] }] }],
  });
  const vistos = new Set<string>();
  const lista: ProductoLeido[] = [];
  for (const p of output.productos) {
    const nombre = limpiarNombre(p.nombre);
    const clave = nombre.toLowerCase();
    if (!nombre || vistos.has(clave)) continue;
    vistos.add(clave);
    lista.push({ nombre, precio: p.precio === null ? null : centimosDe(p.precio), unidad: p.unidad });
    if (lista.length >= MAXIMO_POR_FOTO) break;
  }
  return lista;
}
