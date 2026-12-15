"use client";

import { Camera, Check, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { centimosDe, formatoPrecio, NOMBRES_UNIDAD, textoPrecio, UNIDADES, type Producto, type Unidad } from "@/lib/productos";
import { confirmar } from "./confirmaciones";
import { BOTON, BOTON_PRINCIPAL, ENTRADA } from "./configuracion/controles";

// Precios y productos, pensado para el móvil: se hace una foto a la pizarra o a la etiqueta, el asistente
// lee los productos y la clienta solo los revisa y guarda. También se puede añadir o cambiar uno a mano, y
// marcar «hoy no hay» con un toque. El precio viaja en euros («2,50»); el servidor lo guarda en céntimos. Lo que se guarda aquí es lo que el asistente de WhatsApp dice.

interface Borrador {
  clave: string;
  id: string | null;
  nombre: string;
  precio: string; // lo que escribe la clienta: «2,50»
  unidad: Unidad;
  incluir: boolean;
  precioAnterior: number | null;
}

type RespuestaLista = { ok: true; productos: Producto[] } | { ok: false; error: string };
type RespuestaFoto = { ok: true; productos: { nombre: string; precio: number | null; unidad: Unidad; id: string | null; precioAnterior: number | null }[] } | { ok: false; error: string };

async function pedir<T>(url: string, init?: RequestInit): Promise<T | { ok: false; error: string }> {
  try {
    const r = await fetch(url, init);
    return (await r.json()) as T;
  } catch {
    return { ok: false, error: "No hay conexión. Vuelve a intentarlo en un momento." };
  }
}

/** La foto del móvil pesa varios MB: se reduce a 1.600 px de lado y JPEG antes de enviarla. */
async function reducirFoto(archivo: File): Promise<string> {
  const bitmap = await createImageBitmap(archivo, { imageOrientation: "from-image" });
  const escala = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(bitmap.width * escala);
  lienzo.height = Math.round(bitmap.height * escala);
  lienzo.getContext("2d")?.drawImage(bitmap, 0, 0, lienzo.width, lienzo.height);
  bitmap.close();
  return lienzo.toDataURL("image/jpeg", 0.82);
}

const aEuros = (centimos: number) => (centimos / 100).toFixed(2).replace(".", ",");

function EditorFila({ b, cambiar, quitar }: { b: Borrador; cambiar: (c: Partial<Borrador>) => void; quitar?: () => void }) {
  const precioValido = centimosDe(b.precio) !== null;
  return (
    <li className={`flex flex-col gap-2 rounded-[12px] border border-linea bg-white p-3 ${b.incluir ? "" : "opacity-50"}`}>
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={b.incluir}
          onChange={(e) => cambiar({ incluir: e.target.checked })}
          aria-label={`Guardar ${b.nombre || "este producto"}`}
          className="size-5 shrink-0 accent-tinta"
        />
        <input value={b.nombre} onChange={(e) => cambiar({ nombre: e.target.value })} placeholder="Producto" aria-label="Producto" maxLength={60} className={`${ENTRADA} min-w-0 flex-1`} />
        {quitar && (
          <button type="button" onClick={quitar} aria-label="Quitar" className={`${BOTON} px-2.5`}>
            <Trash2 aria-hidden className="size-4" />
          </button>
        )}
      </div>
      <div className="flex items-center gap-2 pl-7">
        <input
          value={b.precio}
          onChange={(e) => cambiar({ precio: e.target.value })}
          inputMode="decimal"
          placeholder="Precio"
          aria-label="Precio en euros"
          aria-invalid={!precioValido}
          className={`${ENTRADA} w-24 ${precioValido ? "" : "border-atencion"}`}
        />
        <span className="text-[14px] text-secundario">€ por</span>
        <select value={b.unidad} onChange={(e) => cambiar({ unidad: e.target.value as Unidad })} aria-label="Unidad" className={`${ENTRADA} min-w-0 flex-1`}>
          {UNIDADES.map((u) => (
            <option key={u} value={u}>
              {NOMBRES_UNIDAD[u]}
            </option>
          ))}
        </select>
      </div>
      {b.precioAnterior !== null && b.precioAnterior !== centimosDe(b.precio) && (
        <p className="pl-7 text-[13px] text-secundario">Antes: {formatoPrecio(b.precioAnterior)}</p>
      )}
    </li>
  );
}

export function VistaPrecios() {
  const [productos, setProductos] = useState<Producto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [borradores, setBorradores] = useState<Borrador[] | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [editando, setEditando] = useState<Borrador | null>(null);
  const entradaFoto = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async () => {
    const r = await pedir<RespuestaLista>("/api/productos", { cache: "no-store" });
    if (r.ok) {
      setProductos(r.productos);
      setError(null);
    } else setError(r.error);
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);

  const leerFoto = async (archivo: File | undefined) => {
    if (!archivo) return;
    setLeyendo(true);
    try {
      const dataUrl = await reducirFoto(archivo);
      const r = await pedir<RespuestaFoto>("/api/productos/foto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dataUrl }) });
      if (!r.ok) return confirmar(r.error, { tono: "error" });
      if (r.productos.length === 0) return confirmar("No veo productos en esa foto. Prueba con otra, más cerca.", { tono: "error" });
      setBorradores(
        r.productos.map((p, i) => ({
          clave: `${i}-${p.nombre}`,
          id: p.id,
          nombre: p.nombre,
          precio: p.precio === null ? "" : aEuros(p.precio),
          unidad: p.unidad,
          incluir: p.precio !== null,
          precioAnterior: p.precioAnterior,
        })),
      );
    } catch {
      confirmar("No he podido abrir esa foto.", { tono: "error" });
    } finally {
      setLeyendo(false);
      if (entradaFoto.current) entradaFoto.current.value = "";
    }
  };

  const guardar = async (lista: Borrador[]): Promise<boolean> => {
    const elegidos = lista.filter((b) => b.incluir);
    if (elegidos.some((b) => !b.nombre.trim() || centimosDe(b.precio) === null)) {
      confirmar("Falta el nombre o el precio de algún producto.", { tono: "error" });
      return false;
    }
    setGuardando(true);
    const existentes = new Map((productos ?? []).map((p) => [p.id, p]));
    const cuerpo = elegidos.map((b) => ({ id: b.id ?? undefined, nombre: b.nombre, precio: b.precio, unidad: b.unidad, disponible: b.id ? (existentes.get(b.id)?.disponible ?? true) : true }));
    const r = await pedir<RespuestaLista>("/api/productos", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productos: cuerpo }) });
    setGuardando(false);
    if (!r.ok) {
      confirmar(r.error, { tono: "error" });
      return false;
    }
    setProductos(r.productos);
    confirmar(elegidos.length === 1 ? "Producto guardado" : `${elegidos.length} productos guardados`);
    return true;
  };

  const cambiarDisponible = async (p: Producto) => {
    const r = await pedir<RespuestaLista>("/api/productos", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productos: [{ id: p.id, disponible: !p.disponible }] }) });
    if (r.ok) setProductos(r.productos);
    else confirmar(r.error, { tono: "error" });
  };

  const borrar = async (p: Producto) => {
    if (!window.confirm(`¿Quitar ${p.nombre} de la lista?`)) return;
    const r = await pedir<RespuestaLista>(`/api/productos?id=${encodeURIComponent(p.id)}`, { method: "DELETE" });
    if (r.ok) setProductos(r.productos);
    else confirmar(r.error, { tono: "error" });
  };

  const aBorrador = (p: Producto): Borrador => ({ clave: p.id, id: p.id, nombre: p.nombre, precio: aEuros(p.precio), unidad: p.unidad, incluir: true, precioAnterior: null });
  const nuevo = (): Borrador => ({ clave: `nuevo-${Date.now()}`, id: null, nombre: "", precio: "", unidad: "kg", incluir: true, precioAnterior: null });

  return (
    <div className="flex w-full flex-col gap-5 pb-10">
      <input ref={entradaFoto} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void leerFoto(e.target.files?.[0])} />

      <section className="flex flex-col gap-3 rounded-[14px] border border-linea bg-white p-4">
        <p className="text-[14px] leading-5 text-secundario">
          Haz una foto a la pizarra de precios o a la etiqueta y el asistente lee los productos. Tú solo revisas y guardas. Lo que guardes aquí es lo que el asistente dirá por WhatsApp.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={leyendo} onClick={() => entradaFoto.current?.click()} className={`${BOTON_PRINCIPAL} h-12 flex-1 text-[15px]`}>
            <Camera aria-hidden className="size-5" /> {leyendo ? "Leyendo la foto…" : "Hacer foto"}
          </button>
          <button type="button" onClick={() => setEditando(nuevo())} className={`${BOTON} h-12 text-[15px]`}>
            <Plus aria-hidden className="size-5" /> A mano
          </button>
        </div>
      </section>

      {borradores && (
        <section aria-label="Productos de la foto" className="flex flex-col gap-3">
          <h2 className="text-[15px] font-medium">Esto es lo que he leído. Revísalo.</h2>
          <ul className="flex flex-col gap-2">
            {borradores.map((b, i) => (
              <EditorFila key={b.clave} b={b} cambiar={(c) => setBorradores((l) => l && l.map((x, j) => (j === i ? { ...x, ...c } : x)))} quitar={() => setBorradores((l) => l && l.filter((_, j) => j !== i))} />
            ))}
          </ul>
          <div className="flex gap-2">
            <button type="button" disabled={guardando || !borradores.some((b) => b.incluir)} onClick={async () => { if (await guardar(borradores)) setBorradores(null); }} className={`${BOTON_PRINCIPAL} h-12 flex-1 text-[15px]`}>
              <Check aria-hidden className="size-5" /> Guardar {borradores.filter((b) => b.incluir).length}
            </button>
            <button type="button" onClick={() => setBorradores(null)} className={`${BOTON} h-12 text-[15px]`}>
              Descartar
            </button>
          </div>
        </section>
      )}

      {editando && (
        <section aria-label="Producto" className="flex flex-col gap-3">
          <h2 className="text-[15px] font-medium">{editando.id ? "Cambiar producto" : "Producto nuevo"}</h2>
          <ul>
            <EditorFila b={editando} cambiar={(c) => setEditando((e) => e && { ...e, ...c })} />
          </ul>
          <div className="flex gap-2">
            <button type="button" disabled={guardando} onClick={async () => { if (await guardar([editando])) setEditando(null); }} className={`${BOTON_PRINCIPAL} h-12 flex-1 text-[15px]`}>
              Guardar
            </button>
            <button type="button" onClick={() => setEditando(null)} className={`${BOTON} h-12 text-[15px]`}>
              Cancelar
            </button>
          </div>
        </section>
      )}

      <section aria-label="Lista de productos" className="flex flex-col gap-2">
        <h2 className="text-[15px] font-medium">Tus productos{productos ? ` (${productos.length})` : ""}</h2>
        {error && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-[12px] border border-linea bg-white p-3 text-[14px]">
            {error}
            <button type="button" onClick={() => void cargar()} className={BOTON}>
              Reintentar
            </button>
          </div>
        )}
        {productos?.length === 0 && <p className="text-[14px] text-secundario">Todavía no hay productos. Empieza con una foto.</p>}
        <ul className="flex flex-col gap-2">
          {productos?.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-[12px] border border-linea bg-white p-3">
              <button type="button" onClick={() => setEditando(aBorrador(p))} className="min-w-0 flex-1 cursor-pointer text-left">
                <span className={`block truncate text-[15px] font-medium ${p.disponible ? "" : "text-secundario line-through"}`}>{p.nombre}</span>
                <span className="block text-[13px] text-secundario">{textoPrecio(p)}</span>
              </button>
              <label className="flex shrink-0 cursor-pointer items-center gap-2 text-[13px]">
                <input type="checkbox" checked={p.disponible} onChange={() => void cambiarDisponible(p)} className="size-5 accent-tinta" />
                Hay
              </label>
              <button type="button" onClick={() => void borrar(p)} aria-label={`Quitar ${p.nombre}`} className={`${BOTON} px-2.5`}>
                <Trash2 aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
