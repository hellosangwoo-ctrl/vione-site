// OSEYO — lista de espera de WhatsApp (oseyo.app/es/). 2026-12-21 (P0).
//
// Funciones puras que usan la página (es/index.html) y las pruebas (tests/waitlist-core.test.mjs).
// La URL y la llave de abajo son las de la página pública de Supabase: es la llave "publishable",
// la misma que ya usan /b/ y /p/. No es un secreto. Con esta llave el rol es anon y solo tiene
// permiso de INSERT en public.wa_waitlist (ver 0052_wa_waitlist.sql en vione-ios-app).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OseyoWaitlist = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var ENDPOINT = "https://awnumaschuictuclucmt.supabase.co/rest/v1/wa_waitlist";
  var PUBLISHABLE_KEY = "sb_publishable_JPdIb72UcP7lZfmOtFXflg_GFMh_0tT";
  var UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  var LIMITS = { salon: 120, city: 80, email: 254, utm: 200, url: 500, locale: 35 };
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function cleanText(v) {
    if (v == null) return "";
    return String(v).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  }

  // Número de WhatsApp de México → "+52" + 10 dígitos. Si no se puede, null.
  // Acepta 10 dígitos, 52+10, 521+10 (forma vieja de celular) y "+52 ...".
  // Cualquier otro país (+1, +82...) se rechaza: esta página es solo para México.
  function normalizePhoneMX(input) {
    var raw = cleanText(input);
    if (!raw) return null;
    var plus = raw.charAt(0) === "+";
    var d = raw.replace(/\D/g, "");
    if (!d) return null;
    if (!plus && d.slice(0, 2) === "00") d = d.slice(2);
    if (plus && d.slice(0, 2) !== "52") return null;
    if (d.length === 12 && d.slice(0, 2) === "52") d = d.slice(2);
    else if (d.length === 13 && d.slice(0, 3) === "521") d = d.slice(3);
    else if (d.length === 11 && d.charAt(0) === "1") d = d.slice(1);
    else if (d.length !== 10) return null;
    if (d.length !== 10 || d.charAt(0) === "0") return null;
    return "+52" + d;
  }

  function formatPhoneMX(e164) {
    var m = /^\+52(\d{2})(\d{4})(\d{4})$/.exec(String(e164 || ""));
    return m ? "+52 " + m[1] + " " + m[2] + " " + m[3] : String(e164 || "");
  }

  // Devuelve { campo: mensaje } para los campos con error. Vacío = todo bien.
  function validate(d) {
    d = d || {};
    var errs = {};
    var salon = cleanText(d.salon_name);
    if (!salon) errs.salon_name = "Escribe el nombre de tu salón.";
    else if (salon.length < 2) errs.salon_name = "El nombre del salón es demasiado corto.";
    else if (salon.length > LIMITS.salon) errs.salon_name = "El nombre del salón es demasiado largo (máximo 120 caracteres).";

    if (!normalizePhoneMX(d.whatsapp)) {
      errs.whatsapp = "Escribe un número de WhatsApp de México: 10 dígitos, o con lada +52.";
    }

    var email = cleanText(d.email);
    if (email && !EMAIL_RE.test(email)) errs.email = "Revisa tu correo (por ejemplo, nombre@correo.com).";
    else if (email.length > LIMITS.email) errs.email = "El correo es demasiado largo.";

    var city = cleanText(d.city);
    if (city.length > LIMITS.city) errs.city = "La ciudad es demasiado larga (máximo 80 caracteres).";

    if (!d.consent) errs.consent = "Marca la casilla para que podamos avisarte.";
    return errs;
  }

  function sanitizeUtm(v) {
    var s = cleanText(v).replace(/[^A-Za-z0-9._~|\-]/g, "");
    return s ? s.slice(0, LIMITS.utm) : null;
  }

  // Lee utm_* de la URL. Si la URL trae alguno, ese manda (campaña nueva reemplaza la guardada).
  // Si la URL no trae ninguno, usa el objeto guardado antes (sessionStorage).
  // Devuelve las 5 llaves siempre; null cuando no hay valor.
  function parseUtm(search, stored) {
    var sp = new URLSearchParams(search || "");
    var fromUrl = {};
    var anyUrl = false;
    UTM_KEYS.forEach(function (k) {
      fromUrl[k] = sanitizeUtm(sp.get(k));
      if (fromUrl[k]) anyUrl = true;
    });
    if (anyUrl) return fromUrl;
    var src = stored && typeof stored === "object" ? stored : {};
    var out = {};
    UTM_KEYS.forEach(function (k) { out[k] = sanitizeUtm(src[k]); });
    return out;
  }

  function hasUtm(u) {
    return UTM_KEYS.some(function (k) { return !!(u && u[k]); });
  }

  function buildPayload(d, ctx) {
    d = d || {};
    ctx = ctx || {};
    var u = ctx.utm || {};
    var email = cleanText(d.email).toLowerCase();
    return {
      salon_name: cleanText(d.salon_name),
      whatsapp_number: normalizePhoneMX(d.whatsapp),
      uses_whatsapp_business: d.uses_whatsapp_business === true,
      city: cleanText(d.city) || null,
      email: email || null,
      country: "MX",
      locale: cleanText(ctx.locale).slice(0, LIMITS.locale) || null,
      utm_source: sanitizeUtm(u.utm_source),
      utm_medium: sanitizeUtm(u.utm_medium),
      utm_campaign: sanitizeUtm(u.utm_campaign),
      utm_content: sanitizeUtm(u.utm_content),
      utm_term: sanitizeUtm(u.utm_term),
      page_url: cleanText(ctx.page_url).slice(0, LIMITS.url) || null,
      referrer: cleanText(ctx.referrer).slice(0, LIMITS.url) || null
    };
  }

  // INSERT en public.wa_waitlist con la llave publishable (rol anon).
  // Prefer: return=minimal → no usa ON CONFLICT (el rol anon solo tiene INSERT, sin SELECT).
  // Si el número ya estaba, la restricción única responde 409 y aquí se trata como éxito.
  // Devuelve { ok, status, duplicate?, reason? }.
  function submitWaitlist(payload, fetchImpl, opts) {
    opts = opts || {};
    var f = fetchImpl || (typeof fetch === "function" ? fetch : null);
    if (!f) return Promise.resolve({ ok: false, status: 0, reason: "no_fetch" });
    var endpoint = opts.endpoint || ENDPOINT;
    var key = opts.key || PUBLISHABLE_KEY;
    return Promise.resolve()
      .then(function () {
        return f(endpoint, {
          method: "POST",
          headers: {
            apikey: key,
            Authorization: "Bearer " + key,
            "Content-Type": "application/json",
            Prefer: "return=minimal"
          },
          body: JSON.stringify(payload),
          keepalive: true
        });
      })
      .then(function (res) {
        var s = res && res.status;
        if (s === 200 || s === 201 || s === 204) return { ok: true, status: s };
        if (s === 409) return { ok: true, status: s, duplicate: true };
        return { ok: false, status: s || 0, reason: "http_" + (s || 0) };
      })
      .catch(function () {
        return { ok: false, status: 0, reason: "network" };
      });
  }

  return {
    ENDPOINT: ENDPOINT,
    PUBLISHABLE_KEY: PUBLISHABLE_KEY,
    UTM_KEYS: UTM_KEYS,
    LIMITS: LIMITS,
    cleanText: cleanText,
    normalizePhoneMX: normalizePhoneMX,
    formatPhoneMX: formatPhoneMX,
    validate: validate,
    sanitizeUtm: sanitizeUtm,
    parseUtm: parseUtm,
    hasUtm: hasUtm,
    buildPayload: buildPayload,
    submitWaitlist: submitWaitlist
  };
});
