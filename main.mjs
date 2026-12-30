import http from "node:http";
import { gzipSync } from "node:zlib";

// Aviones y navíos de EE. UU. cerca de Cuba. Un solo archivo, sin dependencias. Node 20 o superior: node main.mjs
// Aviones: adsb.fi y adsb.lol (uso personal, no comercial). Navíos: USNI News y prensa.

// Navíos citados por la prensa. Edita esta lista cuando haya un avistamiento nuevo.
// lat/lon/radio (km) dibujan una zona aproximada, nunca una posición exacta.
const VISTOS = [
  { nombre: "USS Hershel “Woody” Williams (ESB-4)", clase: "Base móvil expedicionaria",
    nota: "Vista por última vez al sureste de la bahía de Guantánamo. El día 24 pasó a unos 12 km de la playa de Covarrubias, en Las Tunas.",
    fecha: "2026-12-25T12:00:00-05:00", lat: 19.4, lon: -74.7, radio: 70, medio: "Periskopi / Reuters",
    url: "https://periskopi.com/es/2026/12/buque-guerra-ee-uu-cuba-ejercicios-tensiones-politicas" },
  { nombre: "USNS Comfort (T-AH-20)", clase: "Buque hospital",
    nota: "Salió de Miami hacia el área del Comando Sur, en una misión médica. Sin posición publicada.",
    fecha: "2026-12-25T12:00:00-05:00", medio: "USNI News",
    url: "https://news.usni.org/2026/12/28/usni-news-fleet-and-marine-tracker-dec-28-2026" },
];

const FUENTES = [
  ["adsb.fi", "https://opendata.adsb.fi/api/v2/mil"],
  ["adsb.lol", "https://api.adsb.lol/v2/mil"],
  ["adsb.lol (solo Cuba)", "https://api.adsb.lol/v2/lat/22.5/lon/-80/dist/250"],
];
// Códigos OACI que EE. UU. usa para aeronaves militares
const HEX_MIN = 0xadf7c8, HEX_MAX = 0xafffff;
const TIPOS = {"cisterna": {"K35R": "KC-135 Stratotanker", "K35E": "KC-135 Stratotanker", "K46A": "KC-46 Pegasus", "KC46": "KC-46 Pegasus", "B762": "KC-46 / Boeing 767", "DC10": "KC-10 Extender"}, "vigilancia": {"P8": "P-8A Poseidon", "Q4": "RQ-4 / MQ-4C (dron)", "U2": "U-2", "R135": "RC-135", "E3TF": "E-3 Sentry", "E3CF": "E-3 Sentry", "E6": "E-6B Mercury", "E2": "E-2 Hawkeye", "P3": "P-3 Orion", "E8": "E-8", "E737": "E-7", "Q9": "MQ-9 Reaper (dron)", "B350": "King Air 350 / MC-12", "BE20": "King Air 200 / C-12", "DH8C": "Dash 8 (vigilancia)", "DH8B": "Dash 8 (vigilancia)", "C144": "HC-144 Ocean Sentry", "CN35": "HC-144 Ocean Sentry"}, "combate": {"F35": "F-35", "F35LTNG": "F-35", "F22": "F-22", "F15": "F-15", "F16": "F-16", "F18S": "F/A-18", "F18H": "F/A-18", "F18": "F/A-18", "A10": "A-10", "AV8B": "AV-8B", "B52": "B-52", "B1": "B-1B", "B2": "B-2"}, "helicoptero": {"H60": "H-60 Black Hawk / Seahawk", "S70": "H-60", "H47": "CH-47 Chinook", "H64": "AH-64 Apache", "H53": "CH-53", "H53S": "CH-53", "V22": "V-22 Osprey", "AS65": "MH-65 Dolphin", "EC45": "UH-72 Lakota", "UH1Y": "UH-1Y", "H1": "UH-1"}, "transporte": {"C17": "C-17 Globemaster", "C5M": "C-5M Galaxy", "C5": "C-5 Galaxy", "C130": "C-130 Hercules", "C30J": "C-130J Hercules", "C40": "C-40", "B737": "C-40 / Boeing 737", "B752": "C-32 / Boeing 757", "GLF5": "C-37 / Gulfstream", "GA7C": "Gulfstream G700", "GLF4": "C-20 / Gulfstream", "GLF6": "Gulfstream G650", "LJ35": "C-21 Learjet", "C560": "UC-35 Citation", "GLEX": "Global / E-11"}, "entrenamiento": {"TEX2": "T-6 Texan II", "T38": "T-38 Talon", "BE40": "T-1 Jayhawk", "HAWK": "T-45 Goshawk", "T45": "T-45 Goshawk"}};
const POR_TIPO = {};
for (const rol in TIPOS) for (const c in TIPOS[rol]) POR_TIPO[c] = [rol, TIPOS[rol][c]];

const AGENTE = { "User-Agent": "RastreadorCuba/2.0 (uso personal)" };
const num = (x) => typeof x === "number" && isFinite(x) ? x : null;
const ahora = () => Math.floor(Date.now() / 1000);

// Espacio aéreo soberano de Cuba: 12 millas náuticas desde las líneas de base del Decreto-Ley 1 de 1977 [lat, lon].
// No es la FIR Habana, que es mucho mayor y cubre aguas internacionales.
const LIMITE = [[21.939,-85.154],[22.018,-85.118],[22.075,-85.06],[22.252,-84.943],[22.386,-84.878],[22.568,-84.695],[22.68,-84.535],[22.755,-84.384],[22.843,-84.254],[22.899,-84.144],[22.919,-84.065],[23.087,-83.685],[23.167,-83.355],[23.199,-83.268],[23.202,-83.192],[23.331,-82.493],[23.394,-82.25],[23.385,-82.144],[23.4,-82.023],[23.389,-81.96],[23.482,-80.915],[23.423,-80.284],[23.404,-80.225],[23.132,-79.672],[22.882,-78.828],[22.74,-78.293],[22.664,-78.077],[22.525,-77.753],[22.328,-77.505],[21.818,-76.993],[21.454,-76.262],[21.311,-75.631],[20.794,-74.627],[20.425,-74.019],[20.37,-73.971],[20.299,-73.936],[20.227,-73.918],[20.17,-73.922],[20.105,-73.944],[20.057,-73.975],[19.93,-74.102],[19.886,-74.177],[19.869,-74.236],[19.869,-74.304],[19.698,-75.067],[19.682,-75.286],[19.68,-75.531],[19.696,-75.652],[19.761,-75.898],[19.752,-75.992],[19.777,-76.184],[19.757,-76.322],[19.744,-76.513],[19.746,-76.69],[19.692,-76.926],[19.688,-77.133],[19.653,-77.335],[19.626,-77.677],[19.638,-77.778],[19.662,-77.853],[19.697,-77.9],[20.349,-78.459],[20.617,-79.048],[20.882,-79.452],[20.94,-79.563],[21.09,-79.72],[21.396,-79.954],[21.427,-81.074],[21.38,-81.608],[21.274,-82.186],[21.237,-82.922],[21.286,-83.168],[21.689,-84.048],[21.577,-84.37],[21.552,-84.486],[21.555,-84.554],[21.636,-84.98],[21.69,-85.082],[21.751,-85.134],[21.848,-85.168],[21.939,-85.154]];
function dentroDeCuba(lat, lon) {
  let d = false;
  for (let i = 0, j = LIMITE.length - 1; i < LIMITE.length; j = i++) {
    const [a, b] = LIMITE[i], [c, e] = LIMITE[j];
    if ((a > lat) !== (c > lat) && lon < (e - b) * (lat - a) / (c - a) + b) d = !d;
  }
  return d;
}

function limpiar(j) {
  const lista = j.ac ?? j.aircraft;
  if (!Array.isArray(lista)) throw new Error("respuesta sin aeronaves");
  const sale = [];
  for (const a of lista) {
    const hex = String(a.hex ?? "").toLowerCase();
    if (!/^[0-9a-f]{6}$/.test(hex)) continue;
    const n = parseInt(hex, 16), lat = num(a.lat), lon = num(a.lon);
    if (n < HEX_MIN || n > HEX_MAX || lat === null || lon === null || (num(a.seen_pos) ?? 0) > 120) continue;
    const tipo = String(a.t ?? "").trim().toUpperCase(), tierra = a.alt_baro === "ground";
    const [rol, nombre] = POR_TIPO[tipo] ?? ["otro", String(a.desc || tipo || "Tipo no identificado")];
    sale.push({ hex, vuelo: String(a.flight ?? "").trim(), matricula: String(a.r ?? "").trim(), tipo, nombre, rol,
      lat, lon, tierra, alt: tierra ? 0 : num(a.alt_baro), vel: num(a.gs), rumbo: num(a.track) ?? num(a.true_heading),
      cuba: dentroDeCuba(lat, lon) });
  }
  return sale;
}

let aire = { aviones: [], fuente: null, ultimo_ok: 0, error: null }, intento = 0, pidiendo = null;
async function leerAviones() {
  const errores = [];
  for (const [fuente, url] of FUENTES) {
    try {
      const r = await fetch(url, { headers: AGENTE, signal: AbortSignal.timeout(12000) });
      if (!r.ok) { await r.body?.cancel(); throw new Error("HTTP " + r.status); }
      aire = { aviones: limpiar(await r.json()), fuente, ultimo_ok: ahora(), error: null };
      return;
    } catch (e) { errores.push(fuente + ": " + e.message); }
  }
  aire = { ...aire, error: errores.join(" | ") };
}
async function aviones() {
  // Una consulta cada 12 s como máximo, aunque haya varios teléfonos mirando
  if (!pidiendo && ahora() - intento >= 12) {
    intento = ahora();
    pidiendo = leerAviones().finally(() => pidiendo = null);
  }
  if (pidiendo) await pidiendo;
  return { ...aire, ahora: ahora(), avisos: { activo: hayDestino(), via: TG ? "Telegram" : CANAL ? "ntfy" : "", falta: !!TG && !chat ? "start" : !!TG && !CHAT_FIJO ? "chat" : "", despierto: DESPIERTO, desde: ARRANQUE, lista: registro, envio: { ...envio, pendientes: pendientes.length } } };
}

const texto = (h) => h.replace(/<\/(p|h\d|li|div|figcaption)>|<br[^>]*>/gi, " ").replace(/<[^>]*>/g, "").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
  .replace(/\s+/g, " ").trim();
const etiqueta = (x, t) => (x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] ?? "").replace(/<!\[CDATA\[|\]\]>/g, "");
const REGION = /caribbean|cuba|guant[aá]namo|havana|gulf of (mexico|america)|florida/i;
async function articulos(url) {
  const r = await fetch(url, { headers: AGENTE, signal: AbortSignal.timeout(20000) });
  if (!r.ok) { await r.body?.cancel(); throw new Error("HTTP " + r.status); }
  return (await r.text()).split(/<item>/).slice(1).map((x) => ({
    titulo: texto(etiqueta(x, "title")), url: texto(etiqueta(x, "link")),
    fecha: new Date(texto(etiqueta(x, "pubDate"))).toJSON(), resumen: texto(etiqueta(x, "description")),
    html: etiqueta(x, "content:encoded"),
  })).filter((a) => a.fecha);
}
function flotaDe(items) {
  const a = items.filter((i) => /tracker/i.test(i.titulo)).sort((x, y) => y.fecha.localeCompare(x.fecha))[0];
  if (!a) return null;
  const naves = new Map();
  let zona = "";
  // El informe separa las regiones con títulos del estilo "In the Caribbean Sea"
  for (const parte of a.html.split(/(?=<h[1-4][^>]*>)/)) {
    const t = texto(parte.match(/^<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/)?.[1] ?? "");
    if (/^(in|off|near) /i.test(t)) zona = t;
    if (!REGION.test(zona)) continue;
    for (const m of texto(parte).matchAll(/\b(USS|USNS|USCGC) ([^()]{2,45}?) ?\(([A-Z][A-Z-]* ?-?\d+)\)/g)) {
      const casco = m[3].replace(/[ -]+(?=\d)/, "-");
      if (!naves.has(casco)) naves.set(casco, { nombre: m[1] + " " + m[2], casco,
        zona: /caribbean/i.test(zona) ? "Mar Caribe" : zona });
    }
  }
  return { fecha: a.fecha, url: a.url, naves: [...naves.values()] };
}
let mar = { t: 0, flota: null, noticias: [] }, pidiendoMar = null;
async function leerNavios() {
  // El canal del informe a veces se queda atrás, así que también se busca en el general
  const [f, n] = await Promise.allSettled([
    articulos("https://news.usni.org/category/fleet-tracker/feed"),
    articulos("https://news.usni.org/feed"),
  ]);
  for (const r of [f, n]) if (r.status === "rejected") console.log("USNI:", r.reason?.message);
  const bien = f.status === "fulfilled" && n.status === "fulfilled";
  const flota = flotaDe([...(n.value ?? []), ...(f.value ?? [])]);
  const noticias = n.value?.filter((a) => REGION.test(a.titulo + " " + a.resumen)).slice(0, 6)
    .map(({ titulo, url, fecha }) => ({ titulo, url, fecha }));
  mar = { t: ahora() - (bien ? 0 : 3300), noticias: noticias ?? mar.noticias,
    flota: flota && (!mar.flota || flota.fecha >= mar.flota.fecha) ? flota : mar.flota };
}
async function navios() {
  if (!pidiendoMar && ahora() - mar.t > 3600) pidiendoMar = leerNavios().finally(() => pidiendoMar = null);
  if (pidiendoMar) await pidiendoMar;
  return { limite: LIMITE, vistos: VISTOS, flota: mar.flota, noticias: mar.noticias };
}

// ---- Avisos al celular ----
// Todo esto va en las variables de Render, nunca en este archivo.
// TELEGRAM_TOKEN: ficha del bot que da @BotFather. TELEGRAM_CHAT: número que el bot contesta al escribirle /start.
// NTFY_TOPIC: alternativa sin Telegram. En Render suele fallar, porque ntfy cuenta su cupo diario por dirección compartida.
// MANTENER_DESPIERTO=si: la app se visita a sí misma para que el plan gratuito no la duerma.
const CANAL = /^[-_A-Za-z0-9]{8,64}$/.test(process.env.NTFY_TOPIC?.trim() ?? "") ? process.env.NTFY_TOPIC.trim() : "";
const TG = /^\d+:[-_A-Za-z0-9]{30,}$/.test(process.env.TELEGRAM_TOKEN?.trim() ?? "") ? process.env.TELEGRAM_TOKEN.trim() : "";
const CHAT_FIJO = /^-?\d+$/.test(process.env.TELEGRAM_CHAT?.trim() ?? "") ? process.env.TELEGRAM_CHAT.trim() : "";
let chat = CHAT_FIJO;
const hayDestino = () => TG ? !!chat : !!CANAL;
const URL_APP = process.env.RENDER_EXTERNAL_URL || "";
const DESPIERTO = /^s[ií]$/i.test(process.env.MANTENER_DESPIERTO?.trim() ?? "") && !!URL_APP;
const CADA = Number(process.env.VIGILAR_CADA_MS) || 20000;
const ARRANQUE = ahora();
const PAUSA = 1800;      // segundos fuera o sin señal antes de volver a avisar del mismo avión
const SIN_DATOS = 900;   // segundos sin fuentes antes de avisar del corte

const LUGARES = [["La Habana", 23.13, -82.36], ["Pinar del Río", 22.42, -83.7], ["cabo San Antonio", 21.87, -84.95],
  ["Varadero", 23.15, -81.25], ["Isla de la Juventud", 21.7, -82.8], ["Cienfuegos", 22.15, -80.45], ["Santa Clara", 22.4, -79.97],
  ["Cayo Coco", 22.5, -78.4], ["Ciego de Ávila", 21.85, -78.77], ["Camagüey", 21.38, -77.92], ["Las Tunas", 20.96, -76.95],
  ["Holguín", 20.89, -76.26], ["Manzanillo", 20.34, -77.12], ["cabo Cruz", 19.84, -77.72], ["Santiago de Cuba", 20.02, -75.83],
  ["Guantánamo", 20.14, -75.21], ["la base de Guantánamo", 19.91, -75.15], ["Baracoa", 20.35, -74.5]];
function km(a, b, c, d) {
  const r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r;
  return Math.hypot(x, y) * 6371;
}
function lugar(a) {
  const [n, d] = LUGARES.map(([n, x, y]) => [n, km(a.lat, a.lon, x, y)]).sort((p, q) => p[1] - q[1])[0];
  return d < 8 ? "sobre " + n : "a " + Math.round(d) + " km de " + n;
}
const deBase = (a) => km(a.lat, a.lon, 19.91, -75.15) < 45;

const registro = [], pendientes = [], casos = new Map();
let enviando = false, corte = false, esperar = 0, espera = 30;
const envio = { ultimo: 0, enviados: 0, error: null };
function encolar(title, message, priority, tags) {
  if (!hayDestino()) return;
  pendientes.push({ title, message, priority, tags });
  if (pendientes.length > 20) pendientes.shift();
}
const telegram = (metodo, datos) => fetch(`https://api.telegram.org/bot${TG}/${metodo}`, { method: "POST",
  headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos), signal: AbortSignal.timeout(12000) });
// Mientras falte TELEGRAM_CHAT, espera a que alguien le escriba /start al bot y usa esa conversación
let leido = 0;
async function buscarChat() {
  if (!TG || chat) return;
  try {
    const r = await telegram("getUpdates", { offset: leido + 1, timeout: 0, allowed_updates: ["message"] });
    const j = await r.json();
    if (!j.ok) throw new Error("Telegram: " + j.description);
    envio.error = null;
    for (const u of j.result) {
      leido = u.update_id;
      if (u.message?.chat?.type !== "private" || !/^\/start\b/.test(u.message.text ?? "")) continue;
      chat = String(u.message.chat.id);
      encolar("Conectado", "Tu número es " + chat + "\n\nPara que siga funcionando si la app se reinicia, agrégalo en Render, en Environment:\n\nTELEGRAM_CHAT = " + chat, 3, []);
      break;
    }
  } catch (e) { envio.error = e.message; }
}
async function enviar() {
  if (enviando || !pendientes.length || ahora() < esperar) return;
  enviando = true;
  try {
    while (pendientes.length) {
      const m = pendientes[0];
      const r = TG
        ? await telegram("sendMessage", { chat_id: chat, text: m.title + "\n\n" + m.message + (URL_APP ? "\n\n" + URL_APP : ""),
          disable_notification: m.priority < 3, link_preview_options: { is_disabled: true } })
        : await fetch("https://ntfy.sh/", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(12000),
          body: JSON.stringify({ topic: CANAL, ...m, ...(URL_APP && { click: URL_APP }) }) });
      if (!r.ok) throw new Error("HTTP " + r.status + " " + (await r.text()).slice(0, 200));
      await r.body?.cancel();
      if (pendientes[0] === m) pendientes.shift();
      envio.ultimo = ahora(); envio.enviados++; envio.error = null; espera = 30;
    }
  } catch (e) { envio.error = e.message; esperar = ahora() + espera; espera = Math.min(espera * 2, 300); console.log("No se pudo enviar el aviso, se reintentará:", e.message); }
  finally { enviando = false; }
}

let revisado = 0;
async function vigilar() {
  await aviones();
  const t = ahora();
  if (aire.ultimo_ok > revisado) {
    revisado = aire.ultimo_ok;
    const entran = [], vistos = new Set();
    for (const a of aire.aviones) {
      vistos.add(a.hex);
      const c = casos.get(a.hex) ?? { veces: 0, ultimo: 0, avisado: false, pos: "" };
      if (a.cuba && !a.tierra) {
        // Pide dos posiciones distintas seguidas para no avisar por un dato suelto erróneo
        const pos = a.lat + "," + a.lon;
        if (pos !== c.pos) { c.veces++; c.pos = pos; }
        c.ultimo = t;
        if (c.veces >= 2 && !c.avisado) { c.avisado = true; entran.push(a); }
        casos.set(a.hex, c);
      } else if (!c.avisado) casos.delete(a.hex);
    }
    for (const [h, c] of casos) {
      if (!vistos.has(h) && !c.avisado && t - c.ultimo > 120) casos.delete(h);
      if (c.avisado && t - c.ultimo > PAUSA) casos.delete(h);
    }
    if (entran.length) {
      const fila = (a) => {
        const datos = [a.alt == null ? "" : Math.round(a.alt * 0.3048) + " m", a.vel == null ? "" : Math.round(a.vel * 1.852) + " km/h"];
        return `${a.vuelo || a.matricula || a.hex.toUpperCase()} · ${a.nombre}, ${lugar(a)}` +
          (datos.some(Boolean) ? ` (${datos.filter(Boolean).join(", ")})` : "") + (deBase(a) ? ". Puede ser tráfico normal de la base." : "");
      };
      for (const a of entran) registro.unshift({ ts: t, hex: a.hex, vuelo: a.vuelo || a.matricula || a.hex.toUpperCase(),
        nombre: a.nombre, lugar: lugar(a), base: deBase(a) });
      registro.length = Math.min(registro.length, 50);
      const soloBase = entran.every(deBase);
      encolar(entran.length > 1 ? entran.length + " aviones de EE. UU. en espacio aéreo cubano" : "Avión de EE. UU. en espacio aéreo cubano",
        entran.slice(0, 12).map(fila).join("\n") + (entran.length > 12 ? `\nY ${entran.length - 12} más.` : ""), soloBase ? 3 : 5, ["airplane"]);
    }
  }
  const sin = t - Math.max(aire.ultimo_ok, ARRANQUE);
  if (sin > SIN_DATOS && !corte) {
    corte = true;
    encolar("El rastreador se quedó sin datos", "Las fuentes de aviones no responden. Mientras tanto no habrá avisos, aunque haya vuelos.", 3, ["warning"]);
  } else if (corte && aire.ultimo_ok && t - aire.ultimo_ok < 60) {
    corte = false;
    encolar("El rastreador volvió a recibir datos", "La vigilancia sigue.", 2, ["white_check_mark"]);
  }
  await buscarChat();
  await enviar();
}
function arrancar() {
  encolar("Avisos activados", DESPIERTO ? "Vigilando el espacio aéreo cubano día y noche."
    : "Vigilando solo mientras la app esté despierta. Se duerme tras 15 minutos sin visitas.", 2, ["eyes"]);
  const vuelta = () => vigilar().catch((e) => console.error("vigilar:", e.message)).finally(() => setTimeout(vuelta, CADA));
  vuelta();
  if (DESPIERTO) setInterval(() => fetch(URL_APP + "/salud", { signal: AbortSignal.timeout(20000) })
    .then((r) => r.body?.cancel()).catch(() => {}), 600000);
  console.log("Rastreador en marcha. Avisos:", TG ? "Telegram" : CANAL ? "ntfy" : "no", "· Siempre despierto:", DESPIERTO ? "sí" : "no");
}

const ICONO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" fill="#0b3c5d"/><path transform="translate(6 6) scale(1.5)" fill="#fff" d="M12 1.5c.9 0 1.5 1.2 1.5 3V9l8.500 5v2.200L13.500 14v5l2.600 1.800v1.700L12 21.400l-4.100 1.100v-1.700l2.600-1.800v-5L2 16.200V14l8.500-5V4.500c0-1.800.600-3 1.500-3z"/></svg>`;
const MANIFIESTO = { name: "Aviones y navíos cerca de Cuba", short_name: "Cuba en vivo", start_url: "/", display: "standalone",
  background_color: "#ffffff", theme_color: "#0b3c5d", icons: [{ src: "/icono.svg", sizes: "any", type: "image/svg+xml" }] };

const PAGINA = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Aviones y navíos cerca de Cuba</title>
<link rel="manifest" href="/manifest.json"><link rel="icon" href="/icono.svg"><meta name="theme-color" content="#0b3c5d">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css">
<style>
:root{--ink:#14202b;--gris:#5a6975;--linea:#d5dce1;--mar:#0b3c5d;--rojo:#c2261c}
*{box-sizing:border-box;min-width:0}
body{margin:0;font:16px/1.45 system-ui,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:#fff}
header{background:var(--mar);color:#fff;padding:12px 16px;display:flex;flex-wrap:wrap;gap:4px 20px;align-items:baseline}
h1{font-size:20px;margin:0;line-height:1.2}h2{font-size:17px;margin:24px 0 8px}
#sello{font-size:14px;margin-left:auto}#sello.mal{background:var(--rojo);padding:2px 8px;border-radius:4px}
main{display:grid;grid-template-columns:minmax(0,1fr) 400px;height:calc(100vh - 50px)}
#mapa{height:100%;background:#cfe0ea;z-index:0}
aside{overflow-y:auto;padding:14px 16px 32px}
.cifra{display:flex;gap:12px;align-items:center}.cifra b{font-size:52px;line-height:1;color:var(--mar)}
.aviso{font-size:14px;color:var(--gris);margin:10px 0}
.botones{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}
button{font:inherit;font-size:14px;min-height:44px;padding:0 13px;border:1px solid var(--linea);background:#fff;color:var(--ink);border-radius:6px;cursor:pointer}
button[aria-pressed=true]{background:var(--mar);color:#fff;border-color:var(--mar)}
button:focus-visible,a:focus-visible{outline:3px solid #f2a900;outline-offset:1px}
#lista button{display:flex;width:100%;text-align:left;gap:10px;align-items:center;border:0;border-bottom:1px solid var(--linea);border-radius:0;padding:9px 2px;font-size:15px}
#lista small,#nov small{display:block;color:var(--gris);font-size:13px}
.punto{width:12px;height:12px;border-radius:50%;flex:none}
.perdido{opacity:.65}
#horas{display:flex;align-items:flex-end;gap:2px;height:80px;border-bottom:1px solid var(--ink)}
#horas i{flex:1;background:var(--mar);min-height:1px}#horas i.sin{background:repeating-linear-gradient(45deg,#dfe5e9 0 3px,#fff 3px 6px);height:100%}
.eje{display:flex;justify-content:space-between;font-size:13px;color:var(--gris)}
#nov{list-style:none;margin:0;padding:0}#nov li{padding:7px 0;border-bottom:1px solid var(--linea)}
a{color:#0b5a8f}.leaflet-popup-content{font:14px/1.45 system-ui,sans-serif}
.av{background:none;border:0}.av svg{display:block;filter:drop-shadow(0 0 1px #fff) drop-shadow(0 0 1px #fff)}
@media(max-width:820px){main{display:block;height:auto}#mapa{height:52vh}aside{overflow:visible}#sello{margin-left:0;width:100%}}
.pest{display:grid;grid-template-columns:1fr 1fr;margin-bottom:14px}.pest button{border-radius:0;font-size:16px}
.barco{padding:10px 0;border-bottom:1px solid var(--linea)}.barco small{display:block;color:var(--gris);font-size:13px}
.ir{display:block;min-height:44px;padding:11px 13px;margin:8px 0;border:1px solid var(--mar);border-radius:6px;text-decoration:none}
[hidden]{display:none!important}</style></head><body>
<header><h1>Aviones y navíos de EE. UU. cerca de Cuba</h1><span id="sello" role="status">Conectando…</span></header>
<main><div id="mapa"></div><aside>
<div class="pest"><button data-p="aire" aria-pressed="true">Aviones</button><button data-p="mar" aria-pressed="false">Navíos</button></div>
<section id="aire">
<div class="cifra"><b id="n">–</b><span id="ntxt">en vuelo y visibles</span></div>
<p class="aviso"><strong>Pocos aviones en el mapa no significa calma.</strong> Muchos vuelos militares apagan el transpondedor, sobre todo en combate. Aquí solo sale lo que emite señal pública.</p>
<div class="botones" id="zonas" aria-label="Zona"></div>
<div class="botones" id="roles" aria-label="Tipo de avión"></div>
<div id="lista"></div>
<h2>Entradas al espacio aéreo cubano</h2><p class="aviso" id="avi"></p><ul id="nov"></ul>
<p class="aviso">Datos: <a href="https://adsb.lol">adsb.lol</a> y <a href="https://adsb.fi">adsb.fi</a>. El tipo de avión y su función son aproximados. Uso personal, no comercial.</p>
</section>
<section id="mar" hidden>
<p class="aviso"><strong>Los navíos no salen en vivo.</strong> Los buques de guerra casi nunca emiten su posición. Aquí ves lo último que publicó la prensa, con su fecha; el círculo del mapa es una zona aproximada.</p>
<h2>Vistos cerca de Cuba</h2><div id="vistos"></div>
<h2>Flota en el Caribe, según USNI News</h2><div id="flota"></div>
<h2>Noticias navales sobre Cuba y el Caribe</h2><div id="notis"></div>
<h2>Barcos con señal AIS, en vivo</h2>
<p class="aviso">Incluye mercantes, cruceros y a veces guardacostas. Se abre en otro sitio.</p>
<a class="ir" target="_blank" rel="noopener" href="https://www.marinetraffic.com/en/ais/home/centerx:-79/centery:22.5/zoom:6">Abrir MarineTraffic en Cuba</a>
</section>
</aside></main>
<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"></script>
<script>{
const $=i=>document.getElementById(i),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const ROL={cisterna:['Cisterna','#b35c00'],vigilancia:['Vigilancia','#7b2fa0'],combate:['Combate','#c2261c'],helicoptero:['Helicóptero','#00796b'],transporte:['Transporte','#1f5fbf'],entrenamiento:['Entrenamiento','#6d6d00'],otro:['Otro','#4a5560']};
const ZONA={cuba:['Cuba',[18.5,25.5,-86.5,-73]],region:['Florida y Caribe',[14,32,-92,-64]],mundo:['Mundo',[-90,90,-180,180]]};
let zona='region',rol='',d=null,fallo=false;
try{const z=localStorage.getItem('zona');if(ZONA[z])zona=z}catch{}
let mapa=null,capa,marcas={};
if(window.L){
  mapa=L.map('mapa',{worldCopyJump:true});
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:12,attribution:'© OpenStreetMap'}).addTo(mapa);
  capa=L.layerGroup().addTo(mapa);
}else $('mapa').textContent='No se pudo cargar el mapa. Revisa la conexión a internet.';
const encuadrar=()=>{if(!mapa)return;const z=ZONA[zona][1];zona==='mundo'?mapa.setView([25,-40],2):mapa.fitBounds([[z[0],z[2]],[z[1],z[3]]])};
const en=a=>{const z=ZONA[zona][1];return a.lat>=z[0]&&a.lat<=z[1]&&a.lon>=z[2]&&a.lon<=z[3]};
const hora=t=>new Date(t*1000).toLocaleTimeString('es',{hour:'2-digit',minute:'2-digit'});
const nombre=a=>a.vuelo||a.matricula||a.hex.toUpperCase();
const datos=a=>a.tierra?'En tierra':[a.alt==null?'':Math.round(a.alt*.3048).toLocaleString('es')+' m',a.vel==null?'':Math.round(a.vel*1.852)+' km/h'].filter(Boolean).join(' · ');
const icono=(a,gris)=>L.divIcon({className:'av',iconSize:[28,28],html:\`<svg width="28" height="28" viewBox="0 0 24 24" style="opacity:\${gris?.45:1};transform:rotate(\${Number(a.rumbo)||0}deg)"><path fill="\${ROL[a.rol][1]}" d="M12 1.5c.9 0 1.5 1.2 1.5 3V9l8.5 5v2.2L13.5 14v5l2.6 1.8v1.7L12 21.4l-4.1 1.1v-1.7l2.6-1.8v-5L2 16.2V14l8.5-5V4.500c0-1.800.600-3 1.500-3z"/></svg>\`});
const ficha=(a,p)=>\`<strong>\${esc(nombre(a))}</strong><br>\${esc(a.nombre)} · \${ROL[a.rol][0]}<br>\${esc(datos(a))}<br>\${a.cuba&&!a.tierra?'<strong>Dentro del espacio aéreo cubano</strong><br>':''}\${p?'Señal perdida, visto a las '+hora(a.ts):'Matrícula '+esc(a.matricula||'desconocida')}<br><a target="_blank" rel="noopener" href="https://adsb.lol/?icao=\${esc(a.hex)}">Ver en adsb.lol</a>\`;
function pintar(){
  $('zonas').innerHTML=Object.entries(ZONA).map(([k,v])=>\`<button data-z="\${k}" aria-pressed="\${k===zona}">\${v[0]}</button>\`).join('');
  if(!d)return;
  const zonaV=d.aviones.filter(en),vivos=zonaV.filter(a=>!rol||a.rol===rol),
    perd=zona==='mundo'?[]:d.perdidos.filter(a=>en(a)&&(!rol||a.rol===rol)).sort((a,b)=>b.ts-a.ts);
  const c={};zonaV.forEach(a=>c[a.rol]=(c[a.rol]||0)+1);
  $('roles').innerHTML=\`<button data-r="" aria-pressed="\${!rol}">Todos \${zonaV.length}</button>\`+Object.keys(ROL).filter(k=>c[k]||k===rol).map(k=>\`<button data-r="\${k}" aria-pressed="\${k===rol}">\${ROL[k][0]} \${c[k]||0}</button>\`).join('');
  $('n').textContent=d.ultimo_ok?vivos.filter(a=>!a.tierra).length:'–';
  $('ntxt').textContent='en vuelo y visibles · '+ZONA[zona][0]+(rol?' · '+ROL[rol][0]:'');
  vivos.sort((a,b)=>a.tierra-b.tierra||a.rol.localeCompare(b.rol));
  const fila=(a,p)=>\`<button data-h="\${esc(a.hex)}" class="\${p?'perdido':''}"><span class="punto" style="background:\${ROL[a.rol][1]}"></span><span><strong>\${esc(nombre(a))}</strong> \${esc(a.nombre)}<small>\${ROL[a.rol][0]} · \${p?'sin señal desde '+hora(a.ts):esc(datos(a))}</small></span></button>\`;
  const total=vivos.length;
  $('lista').innerHTML=(vivos.slice(0,150).map(a=>fila(a)).join('')+perd.map(a=>fila(a,1)).join(''))||\`<p class="aviso">\${d.ultimo_ok?'Ninguno emite señal pública en esta zona ahora mismo.':'Esperando los primeros datos…'}</p>\`;
  if(total>150)$('lista').insertAdjacentHTML('beforeend',\`<p class="aviso">Y \${total-150} más en el mapa.</p>\`);
  if(mapa){
    const usados=new Set();
    capa.eachLayer(l=>{if(l instanceof L.Polyline)capa.removeLayer(l)});
    for(const [a,p] of [...vivos.map(a=>[a,0]),...perd.map(a=>[a,1])]){
      usados.add(a.hex);const t=d.rastros[a.hex];
      if(t&&t.length)L.polyline([...t,[a.lat,a.lon]],{color:ROL[a.rol][1],weight:2,opacity:p?.3:.65,interactive:false}).addTo(capa);
      let m=marcas[a.hex];
      if(!m){m=marcas[a.hex]=L.marker([a.lat,a.lon],{icon:icono(a,p),title:nombre(a)}).bindPopup('').addTo(capa)}
      m.setLatLng([a.lat,a.lon]).setIcon(icono(a,p));m.setPopupContent(ficha(a,p));
    }
    for(const h in marcas)if(!usados.has(h)){capa.removeLayer(marcas[h]);delete marcas[h]}
  }
  const v=d.avisos;
  $('avi').textContent=(v.falta==='start'?'Falta escribirle /start a tu bot de Telegram.':v.activo?(v.despierto?'Avisos al celular activos, día y noche.':'Avisos al celular activos solo mientras la app está despierta.'):'Avisos al celular sin configurar.')+(v.envio.error?' Atención: '+v.via+' está rechazando los avisos y no están llegando.':'')+' El límite es la línea roja: 12 millas náuticas. Registro desde el '+new Date(v.desde*1000).toLocaleString('es',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})+'.';
  $('nov').innerHTML=v.lista.map(x=>\`<li><strong>\${esc(x.vuelo)}</strong> \${esc(x.nombre)}<small>\${new Date(x.ts*1000).toLocaleString('es',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})} · \${esc(x.lugar)}\${x.base?' · puede ser tráfico de la base':''}</small></li>\`).join('')||'<li><small>Ninguna detectada.</small></li>';
}
let mem={};
try{mem=JSON.parse(localStorage.getItem('mem'))||{}}catch{}
mem.vistos??={};delete mem.nov;mem.t??=0;
// El telefono guarda las rutas y las senales perdidas de la ultima hora
function recordar(x){
  const t=x.ultimo_ok,hay=new Set(x.aviones.map(a=>a.hex)),R=ZONA.region[1],q=(a,z)=>a.lat>=z[0]&&a.lat<=z[1]&&a.lon>=z[2]&&a.lon<=z[3];
  if(t>mem.t){
    for(const a of x.aviones)if(q(a,R)){
      const v=mem.vistos[a.hex];
      const r=(v?.r||[]).filter(y=>y[2]>t-3600);r.push([+a.lat.toFixed(3),+a.lon.toFixed(3),t]);
      mem.vistos[a.hex]={a:{...a,ts:t},r:r.slice(-200)};
    }
    for(const h in mem.vistos)if(mem.vistos[h].a.ts<t-3600)delete mem.vistos[h];
    mem.t=t;
    try{localStorage.setItem('mem',JSON.stringify(mem))}catch{}
  }
  x.rastros={};x.perdidos=[];
  for(const h in mem.vistos){const v=mem.vistos[h];x.rastros[h]=v.r.map(y=>[y[0],y[1]]);if(t&&!hay.has(h))x.perdidos.push(v.a)}
  return x;
}
const fecha=s=>new Date(s).toLocaleDateString('es',{day:'numeric',month:'long',year:'numeric'});
const link=(u,t)=>/^https:\\/\\//.test(u)?\`<a target="_blank" rel="noopener" href="\${esc(u)}">\${esc(t)}</a>\`:esc(t);
let barcosOk=false;
async function barcos(){
  let b;try{const r=await fetch('/api/navios');if(!r.ok)throw 0;b=await r.json()}catch{if(!barcosOk)$('vistos').innerHTML='<p class="aviso">No se pudo cargar. Se reintentará en un minuto.</p>';setTimeout(barcos,60000);return}
  $('vistos').innerHTML=b.vistos.map(v=>\`<div class="barco"><strong>\${esc(v.nombre)}</strong><br>\${esc(v.clase)}. \${esc(v.nota)}<small>Dato del \${fecha(v.fecha)} · \${link(v.url,v.medio)}</small></div>\`).join('');
  $('flota').innerHTML=b.flota?\`<p class="aviso">Informe del \${fecha(b.flota.fecha)} · \${link(b.flota.url,'leer en USNI')}</p>\`+(b.flota.naves.map(n=>\`<div class="barco"><strong>\${esc(n.nombre)}</strong> (\${esc(n.casco)})<small>\${esc(n.zona)}</small></div>\`).join('')||'<p class="aviso">El informe no nombra navíos en el Caribe.</p>'):'<p class="aviso">USNI no respondió. <a target="_blank" rel="noopener" href="https://news.usni.org/category/fleet-tracker">Abrir el informe</a></p>';
  $('notis').innerHTML=b.noticias.map(n=>\`<div class="barco">\${link(n.url,n.titulo)}<small>\${fecha(n.fecha)} · en inglés</small></div>\`).join('')||'<p class="aviso">Sin noticias recientes.</p>';
  if(mapa&&!barcosOk)L.polygon(b.limite,{color:'#c2261c',weight:2,fill:false,interactive:false}).addTo(mapa);
  if(mapa&&!barcosOk)for(const v of b.vistos)if(v.lat)L.circle([v.lat,v.lon],{radius:v.radio*1000,color:'#0b3c5d',weight:2,dashArray:'6 5',fillOpacity:.1}).bindPopup(\`<strong>\${esc(v.nombre)}</strong><br>Zona aproximada, no posición actual<br>Dato del \${fecha(v.fecha)}\`).addTo(mapa);
  barcosOk=true;setTimeout(barcos,1800000);
}
function sello(){
  const s=$('sello');if(fallo){s.className='mal';s.textContent='Sin conexión con la app';return}
  if(!d)return;const e=d.ultimo_ok?d.ahora-d.ultimo_ok:null,mal=!!d.error||e>90;
  s.className=mal?'mal':'';s.title=d.error||'';
  s.textContent=e==null?(d.error?'No hay conexión con las fuentes de datos':'Buscando datos…'):mal?'Datos atrasados: última lectura '+hora(d.ultimo_ok):'En vivo · '+hora(d.ultimo_ok)+' · '+d.fuente;
}
async function leer(){
  if(document.hidden){setTimeout(leer,3000);return}
  try{const r=await fetch('/api/aviones',{cache:'no-store'});if(!r.ok)throw 0;d=recordar(await r.json());fallo=false}catch{fallo=true}
  sello();if(!fallo)pintar();setTimeout(leer,d&&d.ultimo_ok?10000:2500);
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.p){for(const x of document.querySelectorAll('[data-p]'))x.setAttribute('aria-pressed',x===b);$('aire').hidden=b.dataset.p!=='aire';$('mar').hidden=b.dataset.p!=='mar'}
  else if(b.dataset.z){zona=b.dataset.z;try{localStorage.setItem('zona',zona)}catch{}encuadrar();pintar()}
  else if(b.dataset.r!==undefined){rol=b.dataset.r;pintar()}
  else if(b.dataset.h&&mapa&&marcas[b.dataset.h]){const m=marcas[b.dataset.h];mapa.setView(m.getLatLng(),Math.max(mapa.getZoom(),7));m.openPopup();if(innerWidth<=820)$('mapa').scrollIntoView()}
});
encuadrar();pintar();leer();barcos();
}</script></body></html>`;

const JSN = "application/json; charset=utf-8";
http.createServer(async (req, res) => {
  const manda = (cuerpo, tipo, codigo = 200) => {
    const cab = { "Content-Type": tipo, "Cache-Control": "no-store", "Vary": "Accept-Encoding" };
    // Comprimir ahorra datos del celular y del plan gratuito
    if (/\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) { cuerpo = gzipSync(cuerpo); cab["Content-Encoding"] = "gzip"; }
    res.writeHead(codigo, cab);
    res.end(cuerpo);
  };
  try {
    const ruta = req.url.split("?")[0];
    if (ruta === "/") return manda(PAGINA, "text/html; charset=utf-8");
    if (ruta === "/api/aviones") return manda(JSON.stringify(await aviones()), JSN);
    if (ruta === "/api/navios") return manda(JSON.stringify(await navios()), JSN);
    if (ruta === "/salud") return manda("ok", "text/plain");
    if (ruta === "/manifest.json") return manda(JSON.stringify(MANIFIESTO), JSN);
    if (ruta === "/icono.svg") return manda(ICONO, "image/svg+xml");
    manda("No encontrado", "text/plain; charset=utf-8", 404);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) manda("Error interno", "text/plain; charset=utf-8", 500);
  }
}).listen(process.env.PORT || 8000, "0.0.0.0", arrancar);
