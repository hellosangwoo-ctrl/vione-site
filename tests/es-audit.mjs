// Auditoría de la página es-MX (oseyo.app/es/): texto exacto del plan 2026-12-21, sin coreano,
// sin promesas que no correspondan a la lista de espera y sin llaves que no sean públicas.
// Ejecutar: node --test tests/es-audit.mjs   (o node tests/es-audit.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const ES = fs.readFileSync(path.join(ROOT, "es/index.html"), "utf8");
const CORE = fs.readFileSync(path.join(ROOT, "es/waitlist-core.js"), "utf8");
const KO = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const B = fs.readFileSync(path.join(ROOT, "b/index.html"), "utf8");
const P = fs.readFileSync(path.join(ROOT, "p/index.html"), "utf8");

const decode = (s) =>
  s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
   .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const visibleText = (html) =>
  decode(html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ").trim();
const textOf = (re) => {
  const m = re.exec(ES);
  return m ? decode(m[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim() : null;
};
const has = (s, label) => assert.ok(ES.includes(s), `falta: ${label || s}`);

test("lang, título, canónicas y og de es-MX", () => {
  assert.match(ES, /<html lang="es-MX">/);
  assert.equal(textOf(/<title>([\s\S]*?)<\/title>/), "OSEYO — No cambies tu WhatsApp, automatízalo");
  has('<link rel="canonical" href="https://oseyo.app/es/">', "canonical");
  has('<link rel="alternate" hreflang="es-MX" href="https://oseyo.app/es/">', "hreflang es-MX");
  has('<link rel="alternate" hreflang="ko" href="https://oseyo.app/">', "hreflang ko");
  has('<meta property="og:locale" content="es_MX">', "og:locale");
  has('<meta property="og:title" content="OSEYO — No cambies tu WhatsApp, automatízalo">', "og:title");
  has('<meta property="og:url" content="https://oseyo.app/es/">', "og:url");
  has('<meta property="og:image" content="https://oseyo.app/assets/img/og.png">', "og:image");
  has('<meta name="viewport" content="width=device-width,initial-scale=1">', "viewport");
  assert.ok(ES.indexOf('name="description"') > 0, "meta description");
  assert.ok(!/property="og:description" content="[^"]*Que tus clientas vuelvan/.test(ES), "og:description viejo");
});

test("copy exacto del plan §1-3", () => {
  assert.equal(textOf(/<h1>([\s\S]*?)<\/h1>/), "No cambies tu WhatsApp. Automatízalo con Oseyo.");
  has("Sigue usando tu mismo número y tus mismos chats. Oseyo se conecta a tu WhatsApp Business y envía por ti los recordatorios de cita —con botón para confirmar o reagendar— y los mensajes para que tus clientas vuelvan.", "subheadline");

  for (const b of [
    ["Tu número de siempre", "No cambias de número ni pierdes tus contactos. Tus clientas te siguen escribiendo al mismo chat de siempre."],
    ["Confirmar o reagendar con un toque", "La clienta toca el botón en el recordatorio y su cita se actualiza sola en tu agenda."],
    ["Clientas que no vuelven, recuperadas", "Oseyo detecta a quien se está tardando y le manda un mensaje con tu tono, solo a clientas que aceptaron recibirlo."],
  ]) {
    has(`<h3>${b[0]}</h3>`, `beneficio ${b[0]}`);
    has(`<p>${b[1]}</p>`, `texto ${b[0]}`);
  }

  has('<a class="btn" id="ctaWaitlist" href="#lista-de-espera">Quiero conectar mi WhatsApp</a>', "CTA principal");
  has("Estamos abriendo lugares poco a poco. Déjanos tu número y te avisamos cuando te toque.", "nota bajo el CTA");
  has("Gratis hasta 10 clientas. La conexión con WhatsApp está en lista de espera.", "línea de precio");
  has("Descargar gratis para Android", "descarga Android");
  has("Descargar gratis para iPhone", "descarga iPhone");
  has("Tú sigues contestando tus chats en la app de WhatsApp como siempre. Oseyo solo manda los avisos que antes escribías a mano.", "línea de confianza");

  const faq = [
    ["¿Necesito cambiar de número?", "No. Conectas tu número de WhatsApp Business actual; tus clientas te siguen escribiendo al mismo chat."],
    ["¿Puedo seguir usando WhatsApp en mi celular?", "Sí. Seguirás viendo y contestando tus conversaciones en la app de WhatsApp Business."],
    ["¿Cuándo puedo conectarlo?", "Estamos abriendo la conexión por grupos. Regístrate y te avisamos en cuanto haya lugar para tu salón."],
  ];
  for (const [q, a] of faq) {
    has(`<summary>${q}</summary>`, `FAQ pregunta ${q}`);
    has(`<p>${a}</p>`, `FAQ respuesta ${q}`);
  }
});

test("dice claramente que la conexión está en lista de espera (no promete que ya funciona)", () => {
  const vis = visibleText(ES);
  assert.ok(/lista de espera/i.test(vis));
  assert.ok((vis.match(/lista de espera/gi) || []).length >= 4, "la lista de espera aparece en hero, precio, ejemplo y footer");
  assert.ok(/Ejemplo ilustrativo/i.test(vis));
  assert.ok(/no está afiliado ni avalado por Meta/i.test(vis));
  for (const bad of [
    /oficial(es)? de Meta/i, /aprobad[oa] por Meta/i, /certificad[oa] por Meta/i,
    /recupera el \d+\s*%/i, /garantiza(mos)? (más|\d+)/i,
    /Conecta tu WhatsApp ahora/i, /ya funciona/i,
  ]) assert.ok(!bad.test(vis), `promesa prohibida: ${bad}`);
});

test("sin copia vieja ni texto en coreano", () => {
  assert.ok(!/<h1>Que tus clientas vuelvan/i.test(ES), "H1 viejo");
  assert.ok(!/<title>[^<]*Que tus clientas vuelvan/i.test(ES), "title viejo");
  assert.ok(!/para que le escribas por WhatsApp/i.test(ES), "posicionamiento viejo");
  assert.ok(!/Descargar en Google Play|Descargar en App Store/.test(ES), "etiquetas viejas de tienda");
  assert.ok(!/[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/.test(ES), "no debe haber hangul en es/index.html");
  assert.ok(!/[\uAC00-\uD7A3]/.test(CORE.replace(/\/\/.*$/gm, "")), "no debe haber hangul en el código servido");
});

test("formulario de lista de espera: campos, pistas y privacidad", () => {
  for (const id of ["wlSalon", "wlPhone", "wlCity", "wlBusiness", "wlEmail", "wlConsent", "wlWebsite", "wlSubmit", "wlForm", "wlDone"]) {
    assert.ok(ES.includes(`id="${id}"`), `falta #${id}`);
  }
  has('name="salon_name"', "salon_name");
  has('name="uses_whatsapp_business"', "uses_whatsapp_business");
  has('name="consent"', "consent");
  has('type="tel"', "tel");
  has('inputmode="tel"', "inputmode tel");
  has('<span class="dial" aria-hidden="true">+52</span>', "lada +52 visible");
  assert.match(ES, /Solo números de México \(\+52\)/);
  assert.match(ES, /app de WhatsApp Business \(no el WhatsApp normal\)/);
  assert.match(ES, /type="email"/);
  assert.match(ES, /placeholder="nombre@correo\.com"/);
  assert.match(ES, /Acepto que Oseyo me contacte por WhatsApp o correo sobre la lista de espera/);
  assert.match(ES, /hellosangwoo-ctrl\.github\.io\/vione-legal\/privacy-policy\.html/);
  assert.match(ES, /type="submit"[^>]*>Quiero conectar mi WhatsApp<\/button>/);
  assert.match(ES, /<noscript>/);
  assert.match(ES, /<script src="\/es\/waitlist-core\.js"><\/script>/);
  assert.match(ES, /id="wlWebsite"[^>]*tabindex="-1"/);
});

test("enlaces externos en https y con noopener cuando abren otra pestaña", () => {
  for (const m of ES.matchAll(/href="([^"]+)"/g)) {
    const href = m[1];
    if (href.startsWith("#") || href.startsWith("/") || href.startsWith("mailto:")) continue;
    assert.ok(href.startsWith("https://"), `enlace sin https: ${href}`);
    assert.ok(!href.includes(" "), `enlace con espacio: ${href}`);
  }
  for (const m of ES.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) {
    assert.ok(/rel="noopener/.test(m[0]), `falta rel=noopener: ${m[0]}`);
  }
});

test("llaves: solo la publishable que ya usa el sitio; nada de secretos", () => {
  const key = /sb_publishable_[A-Za-z0-9_]+/.exec(CORE);
  assert.ok(key, "llave publishable en waitlist-core.js");
  assert.ok(B.includes(key[0]) && P.includes(key[0]), "es la misma llave pública de /b/ y /p/");
  assert.ok(CORE.includes("https://awnumaschuictuclucmt.supabase.co/rest/v1/wa_waitlist"), "endpoint REST");
  for (const [name, src] of [["es/index.html", ES], ["waitlist-core.js", CORE]]) {
    assert.ok(!/service_role|sb_secret_|SUPABASE_SERVICE|eyJhbGciOi/i.test(src), `posible secreto en ${name}`);
  }
});

test("las páginas coreana (y demás) no se tocaron", () => {
  assert.match(KO, /<title>오셔요 — 오던 손님이 계속 오게<\/title>/);
  assert.ok(!/wa_waitlist|No cambies tu WhatsApp/.test(KO), "index.html coreano intacto");
  assert.ok(!/wa_waitlist|No cambies tu WhatsApp/.test(B), "b/index.html intacto");
  assert.ok(!/wa_waitlist|No cambies tu WhatsApp/.test(P), "p/index.html intacto");
});
