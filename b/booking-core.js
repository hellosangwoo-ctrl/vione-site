/* 오셔요 온라인 예약 페이지 — 화면과 상관없는 순수 함수 모음 (2026-11-08)
   b/index.html 과 _tests/booking/core.test.mjs 가 같이 쓴다. DOM, fetch 를 만지지 않는다. */
(function (root) {
  "use strict";

  var SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
  var REF_RE = /^[2-9A-HJKMNP-Z]{8}$/;

  // ── 주소에서 매장, 예약번호, 구글 토큰 꺼내기 ──
  //  /b/?s=yeonhui-nail   /b/yeonhui-nail   /b/?ref=K7M2QX9A   ...&rwg_token=...
  function parseEntry(href) {
    var u;
    try { u = new URL(href); } catch (e) { return { slug: null, ref: null, rwg: null }; }
    var q = u.searchParams;
    var slug = (q.get("s") || "").trim().toLowerCase();
    if (!slug) {
      var m = u.pathname.match(/^\/b\/([^/?#]+)\/?$/);
      if (m) slug = decodeURIComponent(m[1]).toLowerCase();
    }
    var ref = (q.get("ref") || "").trim().toUpperCase();
    var rwg = q.get("rwg_token");
    return {
      slug: SLUG_RE.test(slug) ? slug : null,
      ref: REF_RE.test(ref) ? ref : null,
      rwg: rwg && rwg.length <= 512 ? rwg : null
    };
  }

  // ── 전화번호 ──
  function phoneDigits(s) {
    var d = String(s == null ? "" : s).replace(/[^0-9]/g, "");
    if (/^8210[0-9]{7,8}$/.test(d)) d = "0" + d.slice(2);
    return d;
  }
  function isValidPhone(s, country) {
    var d = phoneDigits(s);
    if ((country || "KR") === "KR") return /^01[016789][0-9]{7,8}$/.test(d);
    return /^[0-9]{8,15}$/.test(d);
  }
  function formatPhoneKR(s) {
    var d = phoneDigits(s);
    if (d.length <= 3) return d;
    if (d.length <= 7) return d.slice(0, 3) + "-" + d.slice(3);
    if (d.length === 10) return d.slice(0, 3) + "-" + d.slice(3, 6) + "-" + d.slice(6);
    return d.slice(0, 3) + "-" + d.slice(3, 7) + "-" + d.slice(7, 11);
  }

  function validateForm(f, country, lang) {
    var e = {};
    var name = String(f.name || "").trim();
    if (!name) e.name = t(lang, "errNameEmpty");
    else if (name.length > 30) e.name = t(lang, "errNameLong");
    if (!isValidPhone(f.phone, country)) e.phone = t(lang, "errPhone");
    if (String(f.note || "").length > 200) e.note = t(lang, "errNote");
    if (!f.agree) e.agree = t(lang, "errAgree");
    return e;
  }

  // 재시도해도 예약이 하나만 생기게 하는 요청 ID
  function requestId(rand) {
    var bytes = new Uint8Array(12);
    (rand || globalThis.crypto.getRandomValues.bind(globalThis.crypto))(bytes);
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += ("0" + bytes[i].toString(16)).slice(-2);
    return "web-" + s;
  }

  // ── 구글 예약(Actions Center) 전환 추적 ──
  // 구글에서 들어오면 주소에 rwg_token 이 붙는다. 30일 동안 매장 ID 와 함께 보관하고,
  // 같은 매장에서 예약이 끝나면 구글에 전환을 알린다(merchant_changed=2: 원래 매장에서 완료).
  var RWG_COOKIE = "_rwg_token", RWG_MERCHANT = "_rwg_merchant", RWG_MAXAGE = 2592000;
  function rwgCookies(token, entityId) {
    var tail = ";max-age=" + RWG_MAXAGE + ";path=/;SameSite=Lax;Secure";
    return [RWG_COOKIE + "=" + encodeURIComponent(token) + tail,
            RWG_MERCHANT + "=" + encodeURIComponent(entityId || "") + tail];
  }
  function readCookie(cookieStr, name) {
    var parts = String(cookieStr || "").split(/;\s*/);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p.indexOf(name + "=") === 0) { try { return decodeURIComponent(p.slice(name.length + 1)); } catch (e) { return null; } }
    }
    return null;
  }
  function rwgFor(cookieStr, entityId) {
    var tok = readCookie(cookieStr, RWG_COOKIE), m = readCookie(cookieStr, RWG_MERCHANT);
    return tok && m && m === entityId ? tok : null;
  }
  function conversionBody(partnerId, token) {
    if (!partnerId || !token) return null;
    return JSON.stringify({ conversion_partner_id: String(partnerId), rwg_token: token, merchant_changed: "2" });
  }

  // ── 날짜 ──
  function addDays(ymd, n) {
    var p = ymd.split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
    return d.toISOString().slice(0, 10);
  }
  function weekday(ymd) {
    var p = ymd.split("-").map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
  }
  // 오늘(매장 시간대) 'YYYY-MM-DD'
  function todayIn(tz, now) {
    var f = new Intl.DateTimeFormat("en-CA", { timeZone: tz || "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
    return f.format(now || new Date());
  }
  // API 의 dates[] 를 빈 날 포함 연속된 날짜 칸으로 펼친다
  function dayStrip(fromYmd, count, apiDates) {
    var map = {};
    (apiDates || []).forEach(function (d) { map[d.date] = d.times || []; });
    var out = [];
    for (var i = 0; i < count; i++) {
      var ymd = addDays(fromYmd, i);
      out.push({ date: ymd, dow: weekday(ymd), day: Number(ymd.slice(8, 10)), month: Number(ymd.slice(5, 7)), times: map[ymd] || [] });
    }
    return out;
  }
  // 시간 칸을 오전, 오후, 저녁으로 나눈다
  function groupTimes(times) {
    var g = { am: [], pm: [], eve: [] };
    (times || []).forEach(function (hm) {
      var h = Number(hm.slice(0, 2));
      (h < 12 ? g.am : h < 17 ? g.pm : g.eve).push(hm);
    });
    return g;
  }

  // ── 표기 ──
  function fmtPrice(n, currency, lang) {
    var v = Number(n) || 0;
    if (!v) return "";
    if ((currency || "KRW") === "KRW") return v.toLocaleString("ko-KR") + (lang === "ko" ? "원" : " KRW");
    try { return new Intl.NumberFormat(lang === "ko" ? "ko-KR" : lang === "es" ? "es-MX" : "en-US", { style: "currency", currency: currency }).format(v); }
    catch (e) { return v + " " + currency; }
  }
  function fmtDuration(min, lang) {
    var m = Number(min) || 0;
    if (!m) return "";
    var h = Math.floor(m / 60), r = m % 60;
    if (lang === "ko") return (h ? h + "시간" : "") + (h && r ? " " : "") + (r ? r + "분" : "");
    return (h ? h + "h" : "") + (h && r ? " " : "") + (r ? r + "m" : "");
  }
  var DOW = { ko: ["일", "월", "화", "수", "목", "금", "토"], en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
              es: ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"] };
  function fmtWhen(localStart, lang) { // 'YYYY-MM-DD HH:MM'
    var ymd = localStart.slice(0, 10), hm = localStart.slice(11, 16);
    var mo = Number(ymd.slice(5, 7)), d = Number(ymd.slice(8, 10)), w = weekday(ymd);
    var h = Number(hm.slice(0, 2)), mi = hm.slice(3, 5);
    if (lang === "ko") {
      var ap = h < 12 ? "오전" : "오후", h12 = h % 12 === 0 ? 12 : h % 12;
      return mo + "월 " + d + "일(" + DOW.ko[w] + ") " + ap + " " + h12 + ":" + mi;
    }
    if (lang === "es") { // 2026-12-07 멕시코: "mar 9 dic, 15:30"
      return DOW.es[w] + " " + d + " " + ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"][mo - 1] + ", " + h + ":" + mi;
    }
    var ap2 = h < 12 ? "AM" : "PM", h2 = h % 12 === 0 ? 12 : h % 12;
    return DOW.en[w] + ", " + ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][mo - 1] + " " + d + ", " + h2 + ":" + mi + " " + ap2;
  }

  // ── 문구 ──
  var STR = {
    ko: {
      loading: "불러오는 중…", pickService: "시술을 골라 주세요", pickTime: "날짜와 시간을 골라 주세요",
      yourInfo: "예약하실 분", name: "이름", phone: "휴대폰 번호", note: "요청사항 (선택)",
      notePh: "예: 길이는 짧게 해주세요", agree: "예약 확인과 안내를 위해 이름과 휴대폰 번호를 매장에 전달하는 것에 동의합니다.",
      privacy: "개인정보 처리방침", submit: "예약 요청하기", submitAuto: "예약하기", sending: "보내는 중…",
      noSlots: "이날은 예약 가능한 시간이 없어요", am: "오전", pm: "오후", eve: "저녁", change: "변경",
      doneReqTitle: "예약 요청을 보냈어요", doneReqText: "원장님이 확인하면 예약이 확정돼요. 확정되면 문자로 알려드릴 수 있어요.",
      doneOkTitle: "예약이 확정됐어요", doneOkText: "예약 시간에 맞춰 와 주세요. 바뀌면 매장으로 연락해 주세요.",
      refLabel: "예약번호", keepRef: "예약번호와 휴대폰 끝 4자리로 예약을 확인하거나 취소할 수 있어요.",
      viewMine: "내 예약 보기", call: "매장에 전화", map: "지도 보기", another: "다른 예약 하기",
      statusTitle: "내 예약 확인", phone4: "휴대폰 번호 끝 4자리", check: "확인", cancel: "예약 취소",
      cancelConfirm: "이 예약을 취소할까요?", cancelled: "예약을 취소했어요", tooLate: "시작 1시간 전부터는 매장으로 전화해 주세요.",
      st_requested: "확정 대기", st_confirmed: "확정", st_done: "완료", st_cancelled: "취소됨",
      notFoundTitle: "예약 페이지를 찾을 수 없어요", notFoundText: "주소를 다시 확인하거나 매장에 문의해 주세요.",
      errorTitle: "잠시 후 다시 시도해 주세요", errorText: "인터넷 연결을 확인해 주세요.", retry: "다시 시도",
      inapp: "카카오톡 안에서 열렸어요. 버튼이 안 되면 다른 브라우저로 열어 주세요.", openExternal: "브라우저로",
      errNameEmpty: "이름을 입력해 주세요", errNameLong: "이름은 30자까지 입력할 수 있어요", errPhone: "휴대폰 번호를 확인해 주세요",
      errNote: "요청사항은 200자까지 입력할 수 있어요", errAgree: "동의가 필요해요",
      e_slot_unavailable: "방금 다른 분이 그 시간을 예약했어요. 다른 시간을 골라 주세요.",
      e_too_many: "같은 번호로 오늘 예약이 너무 많아요. 매장에 전화로 문의해 주세요.",
      e_busy: "지금 예약이 몰려 있어요. 잠시 후 다시 시도해 주세요.",
      e_bad_phone: "휴대폰 번호를 확인해 주세요", e_bad_name: "이름을 확인해 주세요",
      e_service_not_found: "선택한 시술을 지금은 예약할 수 없어요.", e_not_found: "예약을 찾을 수 없어요. 번호를 확인해 주세요.",
      e_generic: "예약하지 못했어요. 잠시 후 다시 시도해 주세요.",
      poweredBy: "오셔요 예약", minutes: "소요",
      fromPhoto: "사진 보고 예약해요", fromPhotoWho: "희망 디자이너",
      more: "더 보기 ›", booking: "예약", st_pending: "결제 대기",
      depTitle: "예약 선입금", depAmount: "선입금", depHold: "{m}분 안에 결제하지 않으면 예약이 자동으로 취소돼요.",
      depWindow: "예약 {h}시간 전까지 취소하면 선입금을 돌려드려요.", depLateForfeit: "그 뒤에 취소하거나 오지 않으면 돌려드리지 않아요.",
      depLateCredit: "그 뒤에 취소하면 다음 방문에 쓸 수 있어요. 오지 않으면 돌려드리지 않아요.",
      depConsent: "선입금 금액과 취소 규정을 확인했어요.", errDepConsent: "선입금 규정에 동의해 주세요",
      submitPay: "결제하고 예약하기", depRedirect: "결제 페이지로 이동해요…",
      paidTitle: "선입금을 받았어요", paidText: "예약이 확정됐어요. 예약 시간에 맞춰 와 주세요.",
      unpaidTitle: "결제가 끝나지 않았어요", unpaidText: "결제하지 않으면 잠시 뒤 예약이 자동으로 취소돼요. 다시 예약해 주세요.",
      dep_pending: "선입금 결제 대기", dep_paid: "선입금 받음", dep_expired: "결제 기한 지남", dep_refunded: "선입금 돌려드림",
      dep_forfeited: "선입금 돌려드리지 않음", dep_credited: "다음 방문에 사용",
      e_deposit_required: "이 예약은 선입금이 필요해요. 페이지를 새로 고쳐 주세요.",
      e_deposit_unavailable: "지금은 선입금 결제를 할 수 없어요. 매장에 연락해 주세요.",
      e_consent_required: "선입금 규정에 동의해 주세요",
      // 2026-12-08 직접 받기(0050): 돈은 매장 계좌나 링크로 바로 간다
      depSoon: "입금할 시간이 필요해서 지금부터 {m}분 뒤 시간부터 고를 수 있어요.",
      depLateKeep: "그 뒤에 취소하거나 오지 않으면 시술 가격의 {p}%를 빼고 돌려드려요.",
      submitManual: "예약하고 입금 안내 받기",
      // 2026-12-08 손님이 고르는 선입금(0051)
      prepay: "선입금하고 {d} 할인받기", prepayPlain: "선입금하기", depDiscount: "방문 때 {d} 할인해 드려요.",
      manualTitle: "입금하면 예약이 확정돼요", manualText: "아래로 선입금을 보내 주세요. 매장이 확인하면 예약이 확정돼요.",
      payBy: "입금 기한", copy: "복사", copied: "복사했어요",
      k_bank: "계좌", k_toss: "토스", k_kakaopay: "카카오페이", k_clabe: "CLABE", k_mp_link: "Mercado Pago", k_link: "결제 링크",
      dep_partial: "선입금 일부 돌려드림",
      e_too_soon_for_deposit: "입금할 시간이 부족한 시간이에요. 조금 더 뒤 시간을 골라 주세요."
    },
    en: {
      loading: "Loading…", pickService: "Choose a service", pickTime: "Choose a date and time",
      yourInfo: "Your details", name: "Name", phone: "Mobile number", note: "Note (optional)",
      notePh: "e.g. Keep it short, please", agree: "I agree to share my name and mobile number with the shop to confirm this booking.",
      privacy: "Privacy policy", submit: "Request booking", submitAuto: "Book now", sending: "Sending…",
      noSlots: "No times available on this day", am: "Morning", pm: "Afternoon", eve: "Evening", change: "Change",
      doneReqTitle: "Booking request sent", doneReqText: "The shop will confirm your booking. You may get a text once it's confirmed.",
      doneOkTitle: "You're booked", doneOkText: "See you then. Contact the shop if anything changes.",
      refLabel: "Booking code", keepRef: "Use your booking code and the last 4 digits of your number to check or cancel.",
      viewMine: "View my booking", call: "Call the shop", map: "Map", another: "Book another",
      statusTitle: "Check my booking", phone4: "Last 4 digits of your mobile", check: "Check", cancel: "Cancel booking",
      cancelConfirm: "Cancel this booking?", cancelled: "Booking cancelled", tooLate: "Within 1 hour of the start, please call the shop.",
      st_requested: "Awaiting confirmation", st_confirmed: "Confirmed", st_done: "Completed", st_cancelled: "Cancelled",
      notFoundTitle: "Booking page not found", notFoundText: "Check the link or contact the shop.",
      errorTitle: "Please try again shortly", errorText: "Check your internet connection.", retry: "Try again",
      inapp: "Opened inside KakaoTalk. If buttons don't work, open in your browser.", openExternal: "Open in browser",
      errNameEmpty: "Enter your name", errNameLong: "Up to 30 characters", errPhone: "Check your mobile number",
      errNote: "Up to 200 characters", errAgree: "Please agree to continue",
      e_slot_unavailable: "Someone just booked that time. Please choose another.",
      e_too_many: "Too many bookings from this number today. Please call the shop.",
      e_busy: "Lots of bookings right now. Please try again shortly.",
      e_bad_phone: "Check your mobile number", e_bad_name: "Check your name",
      e_service_not_found: "That service can't be booked right now.", e_not_found: "Booking not found. Check the code and digits.",
      e_generic: "Couldn't book. Please try again shortly.",
      poweredBy: "Booked with OSEYO", minutes: "Duration",
      fromPhoto: "Booking from a photo", fromPhotoWho: "Preferred stylist",
      more: "More ›", booking: "booking", st_pending: "Awaiting payment",
      depTitle: "Booking deposit", depAmount: "Deposit", depHold: "Pay within {m} minutes or the booking is cancelled automatically.",
      depWindow: "Cancel at least {h} hours before and the deposit is refunded.", depLateForfeit: "Later cancellations and no-shows are not refunded.",
      depLateCredit: "Later cancellations become credit for your next visit. No-shows are not refunded.",
      depConsent: "I've read the deposit amount and cancellation policy.", errDepConsent: "Please accept the deposit policy",
      submitPay: "Pay and book", depRedirect: "Taking you to payment…",
      paidTitle: "Deposit received", paidText: "Your booking is confirmed. See you then.",
      unpaidTitle: "Payment not completed", unpaidText: "Without payment the booking is cancelled shortly. Please book again.",
      dep_pending: "Deposit pending", dep_paid: "Deposit paid", dep_expired: "Payment time ran out", dep_refunded: "Deposit refunded",
      dep_forfeited: "Deposit kept", dep_credited: "Credit for next visit",
      e_deposit_required: "This booking needs a deposit. Please reload the page.",
      e_deposit_unavailable: "Deposit payment isn't available right now. Please contact the shop.",
      e_consent_required: "Please accept the deposit policy",
      depSoon: "You need time to send the deposit, so times start {m} minutes from now.",
      depLateKeep: "If you cancel later or don't show up, {p}% of the service price is kept and the rest is refunded.",
      submitManual: "Book and get payment details",
      prepay: "Pay a deposit and get {d} off", prepayPlain: "Pay a deposit", depDiscount: "You get {d} off at your visit.",
      manualTitle: "Send the deposit to confirm", manualText: "Send the deposit below. Your booking is confirmed once the shop sees it.",
      payBy: "Pay by", copy: "Copy", copied: "Copied",
      k_bank: "Bank account", k_toss: "Toss", k_kakaopay: "KakaoPay", k_clabe: "CLABE", k_mp_link: "Mercado Pago", k_link: "Payment link",
      dep_partial: "Deposit partly refunded",
      e_too_soon_for_deposit: "That time is too soon to send the deposit. Please pick a later time."
    },
    // 2026-12-07 멕시코(es-MX). 가운뎃점 없이, 손님에게는 tú 로 통일
    es: {
      loading: "Cargando…", pickService: "Elige un servicio", pickTime: "Elige fecha y hora",
      yourInfo: "Tus datos", name: "Nombre", phone: "Celular", note: "Nota (opcional)",
      notePh: "Ej.: corto, por favor", agree: "Acepto compartir mi nombre y celular con el negocio para confirmar la cita.",
      privacy: "Aviso de privacidad", submit: "Solicitar cita", submitAuto: "Reservar", sending: "Enviando…",
      noSlots: "No hay horarios este día", am: "Mañana", pm: "Tarde", eve: "Noche", change: "Cambiar",
      doneReqTitle: "Solicitud enviada", doneReqText: "El negocio confirmará tu cita. Te avisaremos cuando quede confirmada.",
      doneOkTitle: "Cita confirmada", doneOkText: "Te esperamos. Si algo cambia, contacta al negocio.",
      refLabel: "Código de cita", keepRef: "Con tu código y los últimos 4 dígitos de tu celular puedes ver o cancelar la cita.",
      viewMine: "Ver mi cita", call: "Llamar al negocio", map: "Ver mapa", another: "Hacer otra cita",
      statusTitle: "Consultar mi cita", phone4: "Últimos 4 dígitos de tu celular", check: "Consultar", cancel: "Cancelar cita",
      cancelConfirm: "¿Cancelar esta cita?", cancelled: "Cita cancelada", tooLate: "A menos de 1 hora del inicio, llama al negocio.",
      st_requested: "Por confirmar", st_confirmed: "Confirmada", st_done: "Terminada", st_cancelled: "Cancelada",
      notFoundTitle: "No encontramos la página de citas", notFoundText: "Revisa el enlace o contacta al negocio.",
      errorTitle: "Inténtalo de nuevo en un momento", errorText: "Revisa tu conexión a internet.", retry: "Reintentar",
      inapp: "Se abrió dentro de KakaoTalk. Si los botones no funcionan, ábrelo en tu navegador.", openExternal: "Abrir en navegador",
      errNameEmpty: "Escribe tu nombre", errNameLong: "Máximo 30 caracteres", errPhone: "Revisa tu número de celular",
      errNote: "Máximo 200 caracteres", errAgree: "Necesitamos tu aceptación",
      e_slot_unavailable: "Alguien acaba de reservar ese horario. Elige otro.",
      e_too_many: "Demasiadas citas con este número hoy. Llama al negocio.",
      e_busy: "Hay muchas reservas ahora. Inténtalo en un momento.",
      e_bad_phone: "Revisa tu número de celular", e_bad_name: "Revisa tu nombre",
      e_service_not_found: "Ese servicio no se puede reservar ahora.", e_not_found: "No encontramos la cita. Revisa el código y los dígitos.",
      e_generic: "No se pudo reservar. Inténtalo en un momento.",
      poweredBy: "Reservado con OSEYO", minutes: "Duración",
      fromPhoto: "Cita desde una foto", fromPhotoWho: "Estilista preferida",
      more: "Más ›", booking: "citas", st_pending: "Pago pendiente",
      depTitle: "Depósito de la cita", depAmount: "Depósito", depHold: "Paga en {m} minutos o la cita se cancela automáticamente.",
      depWindow: "Si cancelas con {h} horas o más de anticipación, te devolvemos el depósito.", depLateForfeit: "Si cancelas después o no llegas, no se devuelve.",
      depLateCredit: "Si cancelas después, queda como saldo para tu próxima visita. Si no llegas, no se devuelve.",
      depConsent: "Leí el monto del depósito y la política de cancelación.", errDepConsent: "Acepta la política del depósito",
      submitPay: "Pagar y reservar", depRedirect: "Te llevamos al pago…",
      paidTitle: "Recibimos tu depósito", paidText: "Tu cita está confirmada. Te esperamos.",
      unpaidTitle: "El pago no se completó", unpaidText: "Sin el pago, la cita se cancela en unos minutos. Vuelve a reservar.",
      dep_pending: "Depósito pendiente", dep_paid: "Depósito pagado", dep_expired: "Se venció el tiempo de pago", dep_refunded: "Depósito devuelto",
      dep_forfeited: "Depósito no devuelto", dep_credited: "Saldo para tu próxima visita",
      e_deposit_required: "Esta cita requiere depósito. Recarga la página.",
      e_deposit_unavailable: "Ahora no se puede pagar el depósito. Contacta al negocio.",
      e_consent_required: "Acepta la política del depósito",
      depSoon: "Necesitas tiempo para enviar el depósito, así que los horarios empiezan en {m} minutos.",
      depLateKeep: "Si cancelas después o no llegas, se descuenta el {p}% del precio del servicio y te devolvemos el resto.",
      submitManual: "Reservar y ver datos de pago",
      prepay: "Paga un anticipo y obtén {d} de descuento", prepayPlain: "Pagar anticipo", depDiscount: "Tienes {d} de descuento en tu visita.",
      manualTitle: "Envía el depósito para confirmar", manualText: "Envía el depósito a estos datos. Tu cita se confirma cuando el negocio lo reciba.",
      payBy: "Pagar antes de", copy: "Copiar", copied: "Copiado",
      k_bank: "Cuenta bancaria", k_toss: "Toss", k_kakaopay: "KakaoPay", k_clabe: "CLABE", k_mp_link: "Mercado Pago", k_link: "Enlace de pago",
      dep_partial: "Depósito devuelto en parte",
      e_too_soon_for_deposit: "Ese horario es muy pronto para enviar el depósito. Elige uno más tarde."
    }
  };
  // ── 사진 보고 예약(/p/ 포트폴리오, /t/ 감사 페이지에서 들어옴, 2026-11-11) ──
  //  ?svc=<시술 uuid>&look=<사진 설명>&who=<디자이너 이름>
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function clean(s, n) { return String(s == null ? "" : s).replace(/[\u0000-\u001f<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, n); }
  function parsePrefill(href) {
    var q; try { q = new URL(href).searchParams; } catch (e) { return { svc: null, look: "", who: "" }; }
    var svc = (q.get("svc") || "").trim();
    return { svc: UUID_RE.test(svc) ? svc.toLowerCase() : null, look: clean(q.get("look"), 30), who: clean(q.get("who"), 20) };
  }
  // 원장님이 예약 메모에서 보는 줄. 손님 메모와 합쳐 200자 안.
  function prefillNote(pre, userNote, lang) {
    var bits = [];
    if (pre && pre.look) bits.push((lang === "ko" ? "사진 보고 예약: " : "Booked from photo: ") + pre.look);
    if (pre && pre.who) bits.push((lang === "ko" ? "희망 디자이너 " : "Preferred stylist ") + pre.who);
    var head = bits.join(", "), u = String(userNote || "").trim();
    var out = head && u ? head + " / " + u : (head || u);
    return out ? out.slice(0, 200) : null;
  }

  function pickLang(navLangs) {
    var l = (navLangs && navLangs[0]) || "ko";
    return /^ko/i.test(l) ? "ko" : /^es/i.test(l) ? "es" : "en";
  }
  function t(lang, key) { var d = STR[lang] || STR.ko; return d[key] != null ? d[key] : lang !== "ko" && STR.en[key] != null ? STR.en[key] : (STR.ko[key] || key); }
  // 선입금 규정 문장(2026-12-07). terms: {hold_minutes, cancel_window_hours, late_cancel_policy}
  //   2026-12-08 직접 받기(collect: "manual"): 늦은 취소, 노쇼는 late_keep_pct(추천 10)% 만 빼고 돌려준다
  function depositTerms(terms, lang) {
    var x = terms || {}, m = String(x.hold_minutes || 120);
    var late = x.collect === "manual"
      ? t(lang, "depLateKeep").replace("{p}", String(x.late_keep_pct == null ? 10 : Number(x.late_keep_pct)))
      : t(lang, x.late_cancel_policy === "credit" ? "depLateCredit" : "depLateForfeit");
    return [t(lang, "depSoon").replace("{m}", m), t(lang, "depHold").replace("{m}", m),
            t(lang, "depWindow").replace("{h}", String(x.cancel_window_hours == null ? 24 : x.cancel_window_hours)), late]
      .concat(x.discount_display ? [t(lang, "depDiscount").replace("{d}", x.discount_display)] : []);
  }
  // 선입금 예약은 지금 + 결제 대기 시간 이후 시작만 (서버 deposit_slot_ok 와 같다). "YYYY-MM-DD HH:MM" 끼리 비교
  function depositCutoff(tz, holdMinutes, now) {
    var d = new Date((now || new Date()).getTime() + Math.min(1440, Math.max(10, Number(holdMinutes) || 120)) * 60000);
    var p = {};
    new Intl.DateTimeFormat("en-CA", { timeZone: tz || "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return p.year + "-" + p.month + "-" + p.day + " " + p.hour + ":" + p.minute;
  }
  function timesAfter(day, times, cutoff) {
    return (times || []).filter(function (hm) { return !cutoff || (day + " " + hm) >= cutoff; });
  }
  // 결제 대행사에서 돌아온 주소: ?r=<예약번호>&paid=1|0
  function parseReturn(href) {
    var q; try { q = new URL(href).searchParams; } catch (e) { return null; }
    var r = (q.get("r") || "").trim().toUpperCase(), p = q.get("paid");
    return REF_RE.test(r) && (p === "1" || p === "0") ? { ref: r, paid: p === "1" } : null;
  }
  function errorText(code, lang) { var k = "e_" + code; return STR.ko[k] != null ? t(lang, k) : t(lang, "e_generic"); }

  var api = {
    parseEntry: parseEntry, phoneDigits: phoneDigits, isValidPhone: isValidPhone, formatPhoneKR: formatPhoneKR,
    validateForm: validateForm, requestId: requestId, rwgCookies: rwgCookies, readCookie: readCookie, rwgFor: rwgFor,
    conversionBody: conversionBody, addDays: addDays, weekday: weekday, todayIn: todayIn, dayStrip: dayStrip,
    groupTimes: groupTimes, fmtPrice: fmtPrice, fmtDuration: fmtDuration, fmtWhen: fmtWhen, pickLang: pickLang,
    t: t, errorText: errorText, depositTerms: depositTerms, depositCutoff: depositCutoff, timesAfter: timesAfter, parseReturn: parseReturn, parsePrefill: parsePrefill, prefillNote: prefillNote, DOW: DOW, SLUG_RE: SLUG_RE, REF_RE: REF_RE, STR: STR
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BookingCore = api;
})(typeof self !== "undefined" ? self : this);
