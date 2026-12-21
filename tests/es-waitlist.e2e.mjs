// Lista de espera de WhatsApp (oseyo.app/es/) — recorrido real en Chromium (390×844 y 1280×800).
// Ejecutar: node tests/es-waitlist.e2e.mjs   (requiere playwright-core; CHROME=binary opcional)
//   SHOTS_DIR=deliverables/... node tests/es-waitlist.e2e.mjs
// Verifica: copy y beneficio, formulario (validación es-MX, honeypot, envío al REST con Prefer
// ignore-duplicates y llave publishable), UTM, pantalla de éxito, error de red y que en escritorio
// no haya desborde horizontal. No manda nada a Supabase: intercepta la petición.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import os from "node:os";
import { chromium } from "playwright-core";

const ROOT = path.resolve(import.meta.dirname, "..");
const SHOTS = process.env.SHOTS_DIR || "/tmp/es-waitlist-shots";
fs.mkdirSync(SHOTS, { recursive: true });

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = path.join(os.homedir(), ".cache", "ms-playwright");
  if (fs.existsSync(base)) {
    for (const d of fs.readdirSync(base)) {
      if (d.startsWith("chromium_headless_shell-")) {
        const c = path.join(base, d, "chrome-headless-shell-linux64", "chrome-headless-shell");
        if (fs.existsSync(c)) return c;
      }
    }
    for (const d of fs.readdirSync(base)) {
      if (d.startsWith("chromium-")) {
        const c = path.join(base, d, "chrome-linux64", "chrome");
        if (fs.existsSync(c)) return c;
      }
    }
  }
  return undefined;
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${srv.address().port}`;

const browser = await chromium.launch({ executablePath: findChrome(), args: ["--no-sandbox"] });
const URL_UTM = `${BASE}/es/?utm_source=meta&utm_medium=paid&utm_campaign=mx_wa_coex&utm_content=angleA`;

async function open(viewport = { width: 390, height: 844 }, { status = 201, url = URL_UTM, locale = "es-MX" } = {}) {
  const ctx = await browser.newContext({ viewport, locale, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const reqs = [];
  await page.route("**/rest/v1/wa_waitlist", async (route) => {
    const req = route.request();
    reqs.push({ method: req.method(), headers: req.headers(), body: req.postDataJSON() });
    await route.fulfill({ status, contentType: "application/json", body: status < 300 ? "" : JSON.stringify({ message: "boom" }) });
  });
  await page.route(/fonts\.|googletagmanager|google-analytics/, (r) => r.abort());
  await page.goto(url, { waitUntil: "load" });
  return { ctx, page, errors, reqs };
}

// ── 1. móvil: copy, sin coreano, CTA lleva al formulario ──
{
  const { ctx, page, errors } = await open();
  assert.equal((await page.textContent("h1")).replace(/\s+/g, " ").trim(), "No cambies tu WhatsApp. Automatízalo con Oseyo.");
  const text = await page.evaluate(() => document.body.innerText);
  assert.ok(!/[\uAC00-\uD7A3]/.test(text), "sin hangul en pantalla");
  assert.ok(text.includes("Quiero conectar mi WhatsApp"));
  assert.ok(text.includes("La conexión con WhatsApp está en lista de espera."));
  assert.ok(text.includes("Tú sigues contestando tus chats en la app de WhatsApp como siempre."));
  const ctaBox = await page.locator("#ctaWaitlist").boundingBox();
  assert.ok(ctaBox.width > 200 && ctaBox.height >= 44, "CTA táctil grande");

  await page.click("#ctaWaitlist");
  await page.waitForTimeout(650);
  assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), "wlSalon", "el foco va al nombre del salón");

  // FAQ se abre
  await page.click(".faq details:first-of-type summary");
  assert.ok(await page.locator(".faq details:first-of-type p").isVisible());

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(SHOTS, "mobile-390x844-top.png") });
  await page.screenshot({ path: path.join(SHOTS, "mobile-390x844-full.png"), fullPage: true });
  assert.deepEqual(errors, []);
  await ctx.close();
}

// ── 2. validación: vacío, teléfono de otro país, correo malo, sin consentimiento ──
{
  const { ctx, page, errors, reqs } = await open();
  await page.click("#wlSubmit");
  assert.ok(await page.locator("#wlSalonErr").isVisible());
  assert.match(await page.textContent("#wlSalonErr"), /Escribe el nombre de tu salón/);
  assert.ok(await page.locator("#wlPhoneErr").isVisible());
  assert.match(await page.textContent("#wlPhoneErr"), /México/);
  assert.ok(await page.locator("#wlConsentErr").isVisible());
  assert.equal(await page.getAttribute("#wlSalon", "aria-invalid"), "true");
  assert.equal(reqs.length, 0, "no se envía nada con errores");
  await page.screenshot({ path: path.join(SHOTS, "mobile-390x844-form-errors.png"), fullPage: true });

  await page.fill("#wlSalon", "Uñas Lupita");
  await page.fill("#wlPhone", "+1 415 555 0100");
  await page.fill("#wlEmail", "no-es-correo");
  await page.fill("#wlCity", "CDMX");
  await page.check("#wlBusiness");
  await page.click("#wlSubmit");
  assert.match(await page.textContent("#wlPhoneErr"), /México/);
  assert.match(await page.textContent("#wlEmailErr"), /correo/);
  assert.ok(await page.locator("#wlSalonErr").isHidden());
  assert.ok(await page.locator("#wlConsentErr").isVisible());
  assert.equal(reqs.length, 0);
  assert.deepEqual(errors, []);
  await ctx.close();
}

// ── 3. envío correcto: campos, UTM, encabezados, pantalla de éxito ──
{
  const { ctx, page, errors, reqs } = await open();
  await page.fill("#wlSalon", "  Uñas   Lupita ");
  await page.fill("#wlPhone", "+52 55 1234 5678");
  await page.fill("#wlCity", "CDMX");
  await page.check("#wlBusiness");
  await page.fill("#wlEmail", "Lupita@Correo.MX");
  await page.check("#wlConsent");
  await page.click("#wlSubmit");
  await page.waitForSelector("#wlDone:not([hidden])");
  assert.equal(reqs.length, 1);
  const r = reqs[0];
  assert.equal(r.method, "POST");
  assert.equal(r.headers["apikey"], "sb_publishable_JPdIb72UcP7lZfmOtFXflg_GFMh_0tT");
  assert.equal(r.headers["authorization"], "Bearer sb_publishable_JPdIb72UcP7lZfmOtFXflg_GFMh_0tT");
  assert.equal(r.headers["prefer"], "resolution=ignore-duplicates,return=minimal");
  assert.equal(r.headers["content-type"], "application/json");
  assert.deepEqual(r.body, {
    salon_name: "Uñas Lupita",
    whatsapp_number: "+525512345678",
    uses_whatsapp_business: true,
    city: "CDMX",
    email: "lupita@correo.mx",
    country: "MX",
    locale: "es-MX",
    utm_source: "meta",
    utm_medium: "paid",
    utm_campaign: "mx_wa_coex",
    utm_content: "angleA",
    utm_term: null,
    page_url: URL_UTM,
    referrer: null
  });
  assert.ok(await page.locator("#wlForm").isHidden());
  const doneText = await page.textContent("#wlDone");
  assert.ok(doneText.includes("¡Listo! Ya estás en la lista."));
  assert.ok(doneText.includes("+52 55 1234 5678"));
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(SHOTS, "mobile-390x844-success.png"), fullPage: true });
  assert.deepEqual(errors, []);
  await ctx.close();
}

// ── 4. sin WhatsApp Business: se envía false ──
{
  const { ctx, page, reqs } = await open();
  await page.fill("#wlSalon", "Salón Luz");
  await page.fill("#wlPhone", "55 1234 5678");
  await page.check("#wlConsent");
  await page.click("#wlSubmit");
  await page.waitForSelector("#wlDone:not([hidden])");
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0].body.uses_whatsapp_business, false);
  assert.equal(reqs[0].body.city, null);
  assert.equal(reqs[0].body.email, null);
  assert.equal(reqs[0].body.utm_source, "meta");
  await ctx.close();
}

// ── 5. error del servidor (p. ej. 0052 aún sin aplicar → 404): aviso y reintento ──
{
  const { ctx, page, errors, reqs } = await open({ width: 390, height: 844 }, { status: 404 });
  await page.fill("#wlSalon", "Uñas Lupita");
  await page.fill("#wlPhone", "55 1234 5678");
  await page.check("#wlConsent");
  await page.click("#wlSubmit");
  await page.waitForSelector("#wlFormErr:not([hidden])");
  assert.match(await page.textContent("#wlFormErr"), /No pudimos guardar tus datos/);
  assert.ok(await page.locator("#wlForm").isVisible());
  assert.equal(await page.isDisabled("#wlSubmit"), false, "el botón vuelve a estar activo");
  assert.equal(reqs.length, 1);
  await page.screenshot({ path: path.join(SHOTS, "mobile-390x844-form-error.png"), fullPage: true });
  assert.deepEqual(errors, []);
  await ctx.close();
}

// ── 6. honeypot: no manda petición ──
{
  const { ctx, page, reqs } = await open();
  await page.fill("#wlSalon", "Bot");
  await page.fill("#wlPhone", "55 1234 5678");
  await page.check("#wlConsent");
  await page.evaluate(() => { document.getElementById("wlWebsite").value = "http://spam.example"; });
  await page.click("#wlSubmit");
  await page.waitForSelector("#wlDone:not([hidden])");
  assert.equal(reqs.length, 0, "el botón trampa no envía nada");
  await ctx.close();
}

// ── 7. escritorio 1280×800: 3 columnas, sin desborde horizontal ──
{
  const { ctx, page, errors } = await open({ width: 1280, height: 800 });
  const cols = await page.evaluate(() => getComputedStyle(document.querySelector(".benefits .cards3")).gridTemplateColumns.split(" ").length);
  assert.equal(cols, 3, "tres columnas en escritorio");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, "sin scroll horizontal");
  await page.screenshot({ path: path.join(SHOTS, "desktop-1280x800-top.png") });
  await page.screenshot({ path: path.join(SHOTS, "desktop-1280x800-full.png"), fullPage: true });
  assert.deepEqual(errors, []);
  await ctx.close();
}

await browser.close();
srv.close();
console.log("OK es-waitlist e2e — capturas en", SHOTS);
