/* 오셔요 매장 QR 등록 페이지 — 화면과 상관없는 순수 함수와 문구 (2026-12-23)
   c/index.html 과 tests/checkin.test.mjs 가 같이 쓴다. DOM, fetch 를 만지지 않는다.
   고지 문구를 한 글자라도 바꾸면 NOTICE_VERSION 도 바꾼다. 등록 기록(customer_checkins.notice_version)에 남는 값이다. */
(function (root) {
  "use strict";

  var NOTICE_VERSION = "2026-12-23";
  var TOKEN_RE = /^[2-9A-HJKMNP-Z]{16}$/;
  var PRIVACY_URL = "https://hellosangwoo-ctrl.github.io/vione-legal/privacy-policy.html";

  function parseEntry(href) {
    var u;
    try { u = new URL(href); } catch (e) { return { token: null, print: false }; }
    var k = (u.searchParams.get("k") || "").trim().toUpperCase();
    return { token: TOKEN_RE.test(k) ? k : null, print: u.searchParams.get("print") === "1" };
  }
  function pageUrl(token) { return "https://oseyo.app/c/?k=" + token; }

  // ── 전화번호 (b/booking-core.js, 서버 booking_phone_digits 와 같은 규칙) ──
  function phoneDigits(s) {
    var d = String(s == null ? "" : s).replace(/[^0-9]/g, "");
    if (/^8210[0-9]{7,8}$/.test(d)) d = "0" + d.slice(2);
    return d;
  }
  function isValidPhone(s, country) {
    var d = phoneDigits(s);
    return (country || "KR") === "KR" ? /^01[016789][0-9]{7,8}$/.test(d) : /^[0-9]{8,15}$/.test(d);
  }
  function formatPhoneKR(s) {
    var d = phoneDigits(s).slice(0, 11);
    if (d.length <= 3) return d;
    if (d.length <= 7) return d.slice(0, 3) + "-" + d.slice(3);
    if (d.length === 10) return d.slice(0, 3) + "-" + d.slice(3, 6) + "-" + d.slice(6);
    return d.slice(0, 3) + "-" + d.slice(3, 7) + "-" + d.slice(7);
  }

  function validate(f, country) {
    var e = {}, name = String(f.name || "").trim();
    if (!name) e.name = "errNameEmpty";
    else if (name.length > 30 || /(\/|www\.|\.(com|net|org|kr|io|me|ly|co|app|link|shop|xyz|gl|mx)($|[^a-z]))/i.test(name)) e.name = "errName";
    if (!isValidPhone(f.phone, country)) e.phone = "errPhone";
    if (!f.privacy) e.privacy = "errPrivacy";
    return e;
  }

  function requestId(rand) {
    var b = new Uint8Array(12);
    (rand || globalThis.crypto.getRandomValues.bind(globalThis.crypto))(b);
    return "qr-" + Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
  }

  var STR = {
    ko: {
      title: "손님 등록", lead: "이름과 번호를 남기면 {store} 손님으로 등록돼요.",
      name: "이름", phone: "휴대폰 번호",
      privacy: "개인정보 수집과 이용에 동의해요", required: "필수", optional: "선택",
      marketing: "{store}의 이벤트, 할인, 재방문 안내를 문자나 카카오톡으로 받을게요",
      more: "내용 보기", policy: "오셔요 개인정보 처리방침",
      under14: "만 14세 미만이면 여기서 등록하지 말고 매장에 말씀해 주세요.",
      submit: "등록하기", sending: "보내는 중이에요",
      doneTitle: "다 됐어요", doneText: "적어 주신 내용을 {store}에 전했어요.",
      resYes: "{date}, {store}의 이벤트와 할인 안내를 받는 데 동의하셨어요. 그만 받고 싶으면 매장에 말씀해 주세요.",
      resNo: "이벤트와 할인 안내는 받지 않는 것으로 전했어요.",
      nfTitle: "지금은 등록할 수 없는 QR이에요", nfText: "매장에 말씀해 주세요.",
      errTitle: "불러오지 못했어요", errText: "인터넷 연결을 확인하고 다시 눌러 주세요.", retry: "다시 하기",
      errNameEmpty: "이름을 입력해 주세요", errName: "이름만 30자 안으로 적어 주세요", errPhone: "휴대폰 번호를 확인해 주세요",
      errPrivacy: "필수 항목에 동의해야 등록할 수 있어요", errBusy: "등록이 몰려 있어요. 잠시 뒤에 다시 하거나 매장에 말씀해 주세요.",
      errSend: "보내지 못했어요. 다시 눌러 주세요.",
      printTitle: "{store} 손님 등록", printText: "휴대폰 카메라로 찍고\n이름과 번호를 남겨 주세요", printBtn: "인쇄하기", saveBtn: "그림으로 저장",
      n: ["받는 곳: {store}{tel}", "쓰는 곳: 손님 확인과 관리, 예약 안내", "받는 정보: 이름, 휴대폰 번호",
          "보관: 손님이 지워 달라고 하거나 매장이 오셔요를 그만 쓸 때까지",
          "동의하지 않아도 돼요. QR 등록만 안 되고 매장은 그대로 이용할 수 있어요.",
          "매장의 부탁을 받아 오셔요(리지포인트 어드바이저리)가 정보를 보관해요."],
      m: ["받는 곳: {store}{tel}", "쓰는 곳: 이벤트, 할인, 재방문 안내 보내기", "받는 정보: 이름, 휴대폰 번호", "보관: 동의를 거두실 때까지",
          "동의하지 않아도 등록할 수 있어요."]
    },
    en: {
      title: "Client sign-up", lead: "Leave your name and number to be added as a client of {store}.",
      name: "Name", phone: "Mobile number",
      privacy: "I agree to the collection and use of my personal information", required: "Required", optional: "Optional",
      marketing: "Send me offers, discounts and rebooking reminders from {store} by text or messaging app",
      more: "Details", policy: "OSEYO privacy policy",
      under14: "If you are under 14, please don't sign up here. Ask the staff instead.",
      submit: "Sign up", sending: "Sending",
      doneTitle: "All set", doneText: "We passed your details to {store}.",
      resYes: "On {date} you agreed to receive offers from {store}. To stop, just tell the shop.",
      resNo: "We told the shop not to send you offers.",
      nfTitle: "This QR code isn't active", nfText: "Please ask the staff.",
      errTitle: "Couldn't load", errText: "Check your connection and try again.", retry: "Try again",
      errNameEmpty: "Enter your name", errName: "Name only, up to 30 characters", errPhone: "Check your mobile number",
      errPrivacy: "The required item is needed to sign up", errBusy: "Too many sign-ups right now. Try again later or ask the staff.",
      errSend: "Couldn't send. Please try again.",
      printTitle: "{store} client sign-up", printText: "Scan with your phone camera\nand leave your name and number", printBtn: "Print", saveBtn: "Save as image",
      n: ["Collected by: {store}{tel}", "Used for: client records and booking notices", "Information: name, mobile number",
          "Kept until: you ask for deletion or the shop stops using OSEYO",
          "You can say no. Only this QR sign-up won't work, and you can still use the shop as usual.",
          "OSEYO (Rigid Point Advisory) stores the information on behalf of the shop."],
      m: ["Collected by: {store}{tel}", "Used for: sending offers, discounts and rebooking reminders", "Information: name, mobile number", "Kept until: you withdraw consent",
          "You can sign up without agreeing to this."]
    },
    es: {
      title: "Registro de clientes", lead: "Deja tu nombre y número para registrarte como cliente de {store}.",
      name: "Nombre", phone: "Número de celular",
      privacy: "Acepto la recopilación y el uso de mis datos personales", required: "Obligatorio", optional: "Opcional",
      marketing: "Quiero recibir ofertas, descuentos y recordatorios de {store} por mensaje o WhatsApp",
      more: "Ver detalles", policy: "Política de privacidad de OSEYO",
      under14: "Si tienes menos de 14 años, no te registres aquí. Avisa al personal.",
      submit: "Registrarme", sending: "Enviando",
      doneTitle: "Listo", doneText: "Pasamos tus datos a {store}.",
      resYes: "El {date} aceptaste recibir ofertas de {store}. Si ya no quieres recibirlas, avisa al salón.",
      resNo: "Avisamos que no quieres recibir ofertas.",
      nfTitle: "Este código QR no está activo", nfText: "Pregunta al personal.",
      errTitle: "No se pudo cargar", errText: "Revisa tu conexión e inténtalo de nuevo.", retry: "Reintentar",
      errNameEmpty: "Escribe tu nombre", errName: "Solo el nombre, hasta 30 caracteres", errPhone: "Revisa tu número de celular",
      errPrivacy: "Debes aceptar el punto obligatorio para registrarte", errBusy: "Hay muchos registros ahora. Inténtalo más tarde o avisa al personal.",
      errSend: "No se pudo enviar. Inténtalo de nuevo.",
      printTitle: "Registro de clientes de {store}", printText: "Escanea con la cámara\ny deja tu nombre y número", printBtn: "Imprimir", saveBtn: "Guardar imagen",
      n: ["Quién los recibe: {store}{tel}", "Para qué: registro de clientes y avisos de citas", "Datos: nombre y número de celular",
          "Hasta cuándo: hasta que pidas borrarlos o el salón deje de usar OSEYO",
          "Puedes decir que no. Solo no funcionará este registro y podrás usar el salón igual.",
          "OSEYO (Rigid Point Advisory) guarda los datos por encargo del salón."],
      m: ["Quién los recibe: {store}{tel}", "Para qué: enviar ofertas, descuentos y recordatorios", "Datos: nombre y número de celular", "Hasta cuándo: hasta que retires tu permiso",
          "Puedes registrarte sin aceptar esto."]
    }
  };
  function pickLang(list) {
    for (var i = 0; i < (list || []).length; i++) { var c = String(list[i] || "").slice(0, 2).toLowerCase(); if (STR[c]) return c; }
    return "en";
  }
  function fill(s, v) { return s.replace(/\{(\w+)\}/g, function (_, k) { return v && v[k] != null ? v[k] : ""; }); }
  function t(lang, key, v) { return fill((STR[lang] || STR.en)[key], v); }
  function lines(lang, key, store) {
    var v = { store: store.name, tel: store.phone ? " (" + store.phone + ")" : "" };
    return (STR[lang] || STR.en)[key].map(function (s) { return fill(s, v); });
  }
  function fmtDate(d, lang) { return new Intl.DateTimeFormat(lang === "ko" ? "ko-KR" : lang, { year: "numeric", month: "long", day: "numeric" }).format(d); }

  var api = { NOTICE_VERSION: NOTICE_VERSION, PRIVACY_URL: PRIVACY_URL, STR: STR, parseEntry: parseEntry, pageUrl: pageUrl, phoneDigits: phoneDigits,
              isValidPhone: isValidPhone, formatPhoneKR: formatPhoneKR, validate: validate, requestId: requestId, pickLang: pickLang, t: t, lines: lines, fmtDate: fmtDate };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CheckinCore = api;
})(typeof window !== "undefined" ? window : globalThis);
