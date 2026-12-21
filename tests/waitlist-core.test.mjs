// Pruebas de las funciones puras de la lista de espera (es/waitlist-core.js).
// Ejecutar: node --test tests/waitlist-core.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const W = require(path.resolve(import.meta.dirname, "../es/waitlist-core.js"));

test("normalizePhoneMX: 10 dígitos, +52, 52, 521 y formatos con espacios", () => {
  assert.equal(W.normalizePhoneMX("55 1234 5678"), "+525512345678");
  assert.equal(W.normalizePhoneMX("5512345678"), "+525512345678");
  assert.equal(W.normalizePhoneMX("+52 55 1234 5678"), "+525512345678");
  assert.equal(W.normalizePhoneMX("+52 (55) 1234-5678"), "+525512345678");
  assert.equal(W.normalizePhoneMX("52 55 1234 5678"), "+525512345678");
  assert.equal(W.normalizePhoneMX("+52 1 55 1234 5678"), "+525512345678");
  assert.equal(W.normalizePhoneMX("5215512345678"), "+525512345678");
  assert.equal(W.normalizePhoneMX("0052 55 1234 5678"), "+525512345678");
  assert.equal(W.normalizePhoneMX("52 81 8765 4321"), "+528187654321");
});

test("normalizePhoneMX rechaza otro país, largo raro o cero inicial", () => {
  assert.equal(W.normalizePhoneMX(""), null);
  assert.equal(W.normalizePhoneMX("123"), null);
  assert.equal(W.normalizePhoneMX("+1 415 555 0100"), null);
  assert.equal(W.normalizePhoneMX("+82 10 9189 7853"), null);
  assert.equal(W.normalizePhoneMX("55 1234 567"), null);
  assert.equal(W.normalizePhoneMX("55 1234 56789"), null);
  assert.equal(W.normalizePhoneMX("055 1234 5678"), null);
  assert.equal(W.normalizePhoneMX("+521 55 1234"), null);
});

test("formatPhoneMX", () => {
  assert.equal(W.formatPhoneMX("+525512345678"), "+52 55 1234 5678");
  assert.equal(W.formatPhoneMX("otro"), "otro");
});

test("validate: campos obligatorios, correo opcional, consentimiento", () => {
  const ok = { salon_name: "Uñas Lupita", whatsapp: "55 1234 5678", city: "CDMX", email: "", consent: true, uses_whatsapp_business: true };
  assert.deepEqual(W.validate(ok), {});
  assert.deepEqual(W.validate({ ...ok, email: "lupita@correo.mx", city: "" }), {});
  assert.deepEqual(W.validate({ ...ok, email: "  LUPITA@Correo.MX " }), {});

  assert.match(W.validate({ ...ok, salon_name: " " }).salon_name, /nombre de tu salón/);
  assert.match(W.validate({ ...ok, salon_name: "A" }).salon_name, /corto/);
  assert.match(W.validate({ ...ok, salon_name: "x".repeat(121) }).salon_name, /largo/);
  assert.match(W.validate({ ...ok, whatsapp: "12" }).whatsapp, /México/);
  assert.match(W.validate({ ...ok, email: "no-es-correo" }).email, /correo/);
  assert.match(W.validate({ ...ok, city: "x".repeat(81) }).city, /ciudad/);
  assert.match(W.validate({ ...ok, consent: false }).consent, /casilla/);
  assert.equal(Object.keys(W.validate({})).sort().join(","), "consent,salon_name,whatsapp"); // ciudad y correo son opcionales
});

test("parseUtm lee la URL, guarda lo que falta de la sesión y filtra basura", () => {
  const u = W.parseUtm("?utm_source=meta&utm_medium=paid&utm_campaign=mx_wa_coex&utm_content=angleA|B|C&utm_term=salon%20wa", null);
  assert.deepEqual(u, { utm_source: "meta", utm_medium: "paid", utm_campaign: "mx_wa_coex", utm_content: "angleA|B|C", utm_term: "salonwa" });
  const u2 = W.parseUtm("", u);
  assert.equal(u2.utm_source, "meta", "sin utm en la URL conserva lo guardado");
  assert.equal(u2.utm_campaign, "mx_wa_coex");
  const uNew = W.parseUtm("?utm_campaign=nueva", u);
  assert.equal(uNew.utm_campaign, "nueva", "la URL manda");
  assert.equal(uNew.utm_source, null, "campaña nueva en la URL reemplaza lo guardado, no lo mezcla");
  const u3 = W.parseUtm("", null);
  assert.deepEqual(u3, { utm_source: null, utm_medium: null, utm_campaign: null, utm_content: null, utm_term: null });
  assert.equal(W.hasUtm(u3), false);
  assert.equal(W.hasUtm(u), true);
  assert.equal(W.sanitizeUtm("x".repeat(250)).length, 200);
  assert.equal(W.sanitizeUtm("<script>"), "script");
  assert.equal(W.sanitizeUtm("   "), null);
});

test("buildPayload: columnas de wa_waitlist, nulos donde aplica", () => {
  const p = W.buildPayload(
    { salon_name: "  Uñas   Lupita ", whatsapp: "+52 55 1234 5678", uses_whatsapp_business: true, city: " CDMX ", email: " Lupita@Correo.MX ", consent: true },
    { locale: "es-MX", page_url: "https://oseyo.app/es/?utm_source=meta", referrer: "https://l.facebook.com/", utm: W.parseUtm("?utm_source=meta&utm_medium=paid&utm_campaign=mx_wa_coex&utm_content=angleA", null) }
  );
  assert.deepEqual(p, {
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
    page_url: "https://oseyo.app/es/?utm_source=meta",
    referrer: "https://l.facebook.com/"
  });
  const min = W.buildPayload({ salon_name: "Salón A", whatsapp: "5512345678", consent: true }, {});
  assert.equal(min.uses_whatsapp_business, false);
  assert.equal(min.city, null);
  assert.equal(min.email, null);
  assert.equal(min.locale, null);
  assert.equal(min.utm_source, null);
  assert.equal(min.page_url, null);
  assert.equal(min.referrer, null);
  assert.ok(!("id" in min) && !("status" in min) && !("created_at" in min), "el cliente no manda columnas protegidas");
});

test("submitWaitlist: POST a wa_waitlist con llave publishable y Prefer return=minimal", async () => {
  let seen = null;
  const fakeFetch = async (url, init) => {
    seen = { url, init };
    return { status: 201 };
  };
  const payload = { salon_name: "Uñas Lupita", whatsapp_number: "+525512345678" };
  const r = await W.submitWaitlist(payload, fakeFetch);
  assert.deepEqual(r, { ok: true, status: 201 });
  assert.equal(seen.url, "https://awnumaschuictuclucmt.supabase.co/rest/v1/wa_waitlist");
  assert.equal(seen.init.method, "POST");
  assert.equal(seen.init.headers.apikey, W.PUBLISHABLE_KEY);
  assert.equal(seen.init.headers.Authorization, "Bearer " + W.PUBLISHABLE_KEY);
  assert.equal(seen.init.headers["Content-Type"], "application/json");
  assert.equal(seen.init.headers.Prefer, "return=minimal");
  assert.ok(!/resolution=ignore-duplicates/.test(seen.init.headers.Prefer), "anon no tiene SELECT: no debe forzar ON CONFLICT");
  assert.equal(seen.init.body, JSON.stringify(payload));
  assert.ok(W.PUBLISHABLE_KEY.startsWith("sb_publishable_"));
  assert.ok(!/service_role|eyJhbGciOi/i.test(W.PUBLISHABLE_KEY));
});

test("submitWaitlist: 204/200 ok, 409 duplicado ok, 400/401/404/red error", async () => {
  for (const [status, expect] of [
    [204, { ok: true, status: 204 }],
    [200, { ok: true, status: 200 }],
    [409, { ok: true, status: 409, duplicate: true }],
    [400, { ok: false, status: 400, reason: "http_400" }],
    [401, { ok: false, status: 401, reason: "http_401" }],
    [404, { ok: false, status: 404, reason: "http_404" }],
  ]) {
    const r = await W.submitWaitlist({}, async () => ({ status }));
    assert.deepEqual(r, expect, `status ${status}`);
  }
  const net = await W.submitWaitlist({}, async () => { throw new Error("offline"); });
  assert.deepEqual(net, { ok: false, status: 0, reason: "network" });
});
