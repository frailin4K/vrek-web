/* ============================================================================
   VREK · Sorteos en vivo (web / iOS PWA)
   Módulo independiente: CSS inyectado por este mismo archivo, sin tocar el
   monolito. Se integra con UNA línea en index.html (después de supabase.js):
       <script src="/assets/sorteos.js" defer></script>
   Expone window.VrekSorteos = { renderPage(el), refresh() } y se auto-inicia:
   pastilla superior en .app-top (sin overlay/modal global: retirado por orden de Frailin),
   y página /app/sorteos pintada sobre #app-root tras el render del monolito.

   Contratos backend (RPC de Supabase, tal cual fueron especificados):
     raffle_public_state(p_preview_id) -> { server_now, raffle|null, history }
     raffle_enter(p_id) / raffle_leave(p_id)
   La sesión se lee del storageKey compartido 'vrek-web-auth' en cada llamada
   (sin crear otro cliente GoTrue que rote el refresh token por su cuenta).
   Reglas: gratis, invitados ven invitación y crear cuenta/entrar, Niños
   nunca, admins y ganadores de los últimos 3 sorteos quedan fuera (lo
   rechaza el servidor y aquí se muestra el error amable).
   ============================================================================ */
(function () {
  "use strict";
  if (window.VrekSorteos && window.VrekSorteos.__loaded) return;

  var SUPABASE_URL = "https://awkmefvkzsaencazhpyt.supabase.co";
  var SUPABASE_KEY = "sb_publishable_sqCjpLESYpINPiy6aQOkDg_3I-dgRCl";
  var AUTH_STORAGE_KEY = "vrek-web-auth";
  var REDUCED = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);

  /* ------------------------------------------------------------------ */
  /* Utilidades                                                          */
  /* ------------------------------------------------------------------ */
  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function num(v, d) { var n = Number(v); return isFinite(n) ? n : (d || 0); }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function parseTime(v) {
    if (v == null || v === "") return null;
    if (typeof v === "number") return v > 1e12 ? v : v * 1000;
    var t = Date.parse(v);
    return isNaN(t) ? null : t;
  }
  function safeImg(u) {
    u = String(u || "").trim();
    if (/^https?:\/\//i.test(u) || u.charAt(0) === "/") return u;
    return "";
  }
  function route() { return location.pathname.replace(/\/+$/, "") || "/"; }
  function isSorteosRoute() { return route() === "/app/sorteos"; }
  function isKids() {
    return document.body.classList.contains("kids-mode") ||
      !!document.querySelector(".app-top .kids-badge");
  }
  function playerOpen() { return !!document.querySelector("#va-player-modal.open"); }
  function dialogOpen() {
    return !!document.querySelector("dialog[open]") || playerOpen();
  }
  function go(path) {
    if (window.vrekGo) window.vrekGo(String(path).replace(/^\//, ""));
    else location.href = path;
  }
  function previewId() {
    try {
      var p = new URLSearchParams(location.search).get("preview") || "";
      return /^[A-Za-z0-9_-]{1,80}$/.test(p) ? p : null;
    } catch (e) { return null; }
  }

  var ICONS = {
    ticket: '<path d="M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6Z"/><path d="M13 5v2M13 11v2M13 17v2"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4a1 1 0 0 0-1 1c0 2.2 1.8 4 4 4M17 6h3a1 1 0 0 1 1 1c0 2.2-1.8 4-4 4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5"/><path d="M16 5.2a3.5 3.5 0 0 1 0 5.6M17.8 15.3c2 .7 3.3 2.3 3.7 4.7"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    gift: '<rect x="3" y="8" width="18" height="4"/><path d="M12 8v13M5 12v9h14v-9"/><path d="M12 8H7.5a2.5 2.5 0 1 1 0-5C10 3 12 8 12 8Zm0 0h4.5a2.5 2.5 0 1 0 0-5C14 3 12 8 12 8Z"/>',
    sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    shield: '<path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z"/><path d="m9 11.5 2 2 4-4"/>',
    crown: '<path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7Z"/><path d="M5 20h14"/>',
    live: '<circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/><path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9M4.8 4.8a10.2 10.2 0 0 0 0 14.4M19.2 4.8a10.2 10.2 0 0 1 0 14.4"/>'
  };
  function icon(name, size) {
    return '<svg class="vs-ico" width="' + (size || 18) + '" height="' + (size || 18) +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (ICONS[name] || ICONS.ticket) + "</svg>";
  }

  /* Niveles y beneficios (los mismos de Membresías VREK) */
  var TIER_ORDER = { pro: 0, fan: 1, plus: 2 };
  var TIER_META = {
    plus: { name: "VREK+", img: "/assets/vrek-plus.jpg", cls: "plus" },
    fan: { name: "VREK Fan", img: "/assets/vrek-fan.jpg", cls: "fan" },
    pro: { name: "VREK Pro", img: "/assets/vrek-pro.jpg", cls: "pro" }
  };
  var BENEFITS = {
    plus: ["Sin anuncios", "Insignia VREK+", "Temas exclusivos", "Avatares exclusivos", "Portada a tu gusto"],
    fan: ["Todo lo de VREK+", "Comunidad VREK básica", "Marco azul", "Créditos en la comunidad"],
    pro: ["Todo lo de VREK Fan", "Nombre dorado animado", "Canal privado Pro", "Reacciones exclusivas",
      "Acceso a betas", "Voto de próximas funciones", "Prioridad en soporte"]
  };
  function tierKey(t) {
    t = String(t || "").toLowerCase();
    if (t.indexOf("pro") >= 0) return "pro";
    if (t.indexOf("fan") >= 0) return "fan";
    if (t.indexOf("plus") >= 0 || t.indexOf("+") >= 0) return "plus";
    return "";
  }
  function tierName(t) {
    var k = tierKey(t);
    return k ? TIER_META[k].name : (String(t || "").trim() || "Membresía VREK");
  }
  function durationText(days) {
    days = Math.round(num(days));
    if (!days) return "";
    if (days === 1) return "1 día";
    if (days === 365) return "1 año";
    if (days % 365 === 0) return (days / 365) + " años";
    if (days % 30 === 0) { var m = days / 30; return m === 1 ? "1 mes" : m + " meses"; }
    if (days < 30) return days + " días";
    return days + " días";
  }
  function prizeTitle(p) {
    if (p && p.title) return String(p.title);
    var d = durationText(p && p.duration_days);
    return tierName(p && p.tier) + (d ? " por " + d : "");
  }
  function fmtDate(ms) {
    if (!ms) return "";
    try {
      return new Intl.DateTimeFormat("es-DO", {
        weekday: "long", day: "numeric", month: "long",
        hour: "numeric", minute: "2-digit"
      }).format(new Date(ms));
    } catch (e) { return new Date(ms).toLocaleString(); }
  }
  function fmtDateShort(ms) {
    if (!ms) return "";
    try {
      return new Intl.DateTimeFormat("es-DO", { day: "numeric", month: "short", year: "numeric" })
        .format(new Date(ms));
    } catch (e) { return new Date(ms).toLocaleDateString(); }
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  /* Cuenta regresiva compacta para la pastilla / chips */
  function compactLeft(ms) {
    if (ms == null) return "";
    var s = Math.max(0, Math.floor(ms / 1000));
    var d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600),
        m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (d >= 2) return d + "d " + h + "h";
    if (d === 1) return "1d " + pad2(h) + "h";
    if (h >= 1) return pad2(h) + ":" + pad2(m) + ":" + pad2(sec);
    if (m >= 1) return pad2(m) + ":" + pad2(sec);
    return sec + "s";
  }
  /* Cuenta regresiva completa para la página */
  function fullLeft(ms) {
    if (ms == null) return "";
    var s = Math.max(0, Math.floor(ms / 1000));
    var d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600),
        m = Math.floor((s % 3600) / 60), sec = s % 60;
    var clock = pad2(h) + ":" + pad2(m) + ":" + pad2(sec);
    if (d > 0) return d + (d === 1 ? " día " : " días ") + clock;
    return clock;
  }

  /* ------------------------------------------------------------------ */
  /* Estado                                                              */
  /* ------------------------------------------------------------------ */
  var S = {
    data: null,            // { server_now, raffle, history }
    error: null,
    offset: 0,             // serverNow - Date.now()
    fetching: null,
    rerun: false,
    fails: 0,
    pollTimer: null,
    lastPhase: "",
    lastRevealed: -1,
    burstKey: "",
    userId: "",
    modalFor: "",          // id del sorteo con modal abierto
    modalSuccess: "",
    lastModalTry: 0,
    leaveArmUntil: 0,
    transitionRefreshed: ""
  };
  function serverNow() { return Date.now() + S.offset; }
  function raffle() { return S.data && S.data.raffle ? S.data.raffle : null; }
  function history() { return S.data ? arr(S.data.history) : []; }

  /* Sesión compartida con el monolito (storageKey vrek-web-auth) */
  function readSession() {
    try {
      var raw = localStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) return null;
      var j = JSON.parse(raw);
      var s = (j && (j.currentSession || j.session)) || j;
      if (!s || !s.access_token) return null;
      return s;
    } catch (e) { return null; }
  }
  function sessionUser() {
    var s = readSession();
    return s && s.user ? s.user : null;
  }
  function tokenValid(s) {
    if (!s || !s.access_token) return false;
    if (s.expires_at) return num(s.expires_at) * 1000 > Date.now() + 5000;
    try {
      var payload = JSON.parse(atob(s.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      return !payload.exp || payload.exp * 1000 > Date.now() + 5000;
    } catch (e) { return true; }
  }

  /* ------------------------------------------------------------------ */
  /* RPC                                                                 */
  /* ------------------------------------------------------------------ */
  function rpc(name, args) {
    var s = readSession();
    var token = tokenValid(s) ? s.access_token : SUPABASE_KEY;
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 12000) : null;
    return fetch(SUPABASE_URL + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        "apikey": SUPABASE_KEY,
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify(args || {}),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.text().then(function (txt) {
        var j = null;
        try { j = txt ? JSON.parse(txt) : null; } catch (e) { /* texto plano */ }
        if (!r.ok) {
          var err = new Error((j && (j.message || j.error)) || ("HTTP " + r.status));
          err.code = (j && j.code) || String(r.status);
          err.status = r.status;
          throw err;
        }
        return j;
      });
    }, function (e) {
      if (timer) clearTimeout(timer);
      throw e;
    });
  }


  /* Correo al ganador: se dispara una vez al revelarse su premio.
     La Edge Function es idempotente (email_sent_at), sin masivos. */
  function maybeWinnerEmail() {
    var r = raffle();
    if (!r || isDraft(r) || !r.my_entry || !r.my_entry.is_winner) return;
    var key = "vrek-raffle-email-" + r.id;
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch (e) {}
    var sess = readSession();
    if (!sess || !tokenValid(sess)) return;
    fetch(SUPABASE_URL + "/functions/v1/sorteo-ganador-email", {
      method: "POST",
      headers: { "apikey": SUPABASE_KEY, "Authorization": "Bearer " + sess.access_token, "Content-Type": "application/json" },
      body: JSON.stringify({ raffle_id: r.id })
    }).catch(function () {
      try { localStorage.removeItem(key); } catch (e) {}
    });
  }
  function normalizeData(j) {
    if (Array.isArray(j)) j = j[0] || null;
    if (j && j.state && typeof j.state === "object") j = j.state;
    if (!j || typeof j !== "object") return { server_now: null, raffle: null, history: [] };
    var r = j.raffle || null;
    if (r) {
      r.prizes = arr(r.prizes).slice().sort(function (a, b) {
        return (TIER_ORDER[tierKey(a.tier)] != null ? TIER_ORDER[tierKey(a.tier)] : 9) -
               (TIER_ORDER[tierKey(b.tier)] != null ? TIER_ORDER[tierKey(b.tier)] : 9);
      });
      r.finalists = arr(r.finalists).slice().sort(function (a, b) { return num(a.rank, 99) - num(b.rank, 99); });
      r.winners = arr(r.winners).slice().sort(function (a, b) {
        return (num(a.rank, 99) - num(b.rank, 99)) ||
               ((parseTime(a.reveal_at) || 0) - (parseTime(b.reveal_at) || 0));
      });
      r.entry_count = num(r.entry_count);
      r.max_entries = r.max_entries == null ? null : num(r.max_entries);
    }
    return { server_now: j.server_now || null, raffle: r, history: arr(j.history) };
  }

  function fetchState() {
    if (S.fetching) { S.rerun = true; return S.fetching; }
    var t0 = Date.now();
    /* El preview privado solo se pide en la propia página del sorteo: así un
       borrador jamás asoma en la pastilla ni en el modal del resto de la web. */
    var pid = isSorteosRoute() ? previewId() : null;
    S.fetching = rpc("raffle_public_state", { p_preview_id: pid }).then(function (j) {
      var t1 = Date.now();
      var data = normalizeData(j);
      var sn = parseTime(data.server_now);
      if (sn) S.offset = sn - Math.round((t0 + t1) / 2);
      S.data = data;
      S.error = null;
      S.fails = 0;
      var u = sessionUser();
      S.userId = u ? String(u.id || "") : "";
      applyUI();
      maybeWinnerEmail();
      maybeShowModal();
      return data;
    }).catch(function (e) {
      S.fails++;
      /* Función aún no desplegada: estado vacío lindo, sin pastilla ni modal. */
      if (e && (e.code === "PGRST202" || e.status === 404)) {
        S.data = { server_now: null, raffle: null, history: [] };
        S.error = null;
      } else {
        S.error = e;
        if (window.console) console.warn("[VREK Sorteos] raffle_public_state:", e && e.message);
      }
      applyUI();
      return null;
    }).then(function (data) {
      S.fetching = null;
      schedulePoll();
      if (S.rerun) { S.rerun = false; return fetchState(); }
      return data;
    });
    return S.fetching;
  }

  /* ------------------------------------------------------------------ */
  /* Fase efectiva (tolera nombres del servidor y avanza con el reloj)   */
  /* ------------------------------------------------------------------ */
  function mapPhase(p) {
    p = String(p || "").toLowerCase();
    if (/cancel/.test(p)) return "cancelled";
    if (/finish|done|complete|ended|closed_draw|drawn/.test(p)) return "finished";
    if (/countdown|starting|pre_?live/.test(p)) return "countdown";
    if (/live|drawing|draw|reveal|in_progress|running/.test(p)) return "live";
    if (/upcoming|scheduled|soon|announced|draft|preview/.test(p)) return "upcoming";
    if (/entries_closed|closed|waiting|locked/.test(p)) return "closed";
    if (/open|entries|registration|active|published/.test(p)) return "open";
    return "";
  }
  function isDraft(r) {
    if (!r) return false;
    var st = String(r.status || "").toLowerCase();
    return st === "draft" || st === "private" || st === "preview" || r.is_public === false;
  }
  function expectedWinners(r) {
    var n = arr(r.prizes).reduce(function (a, p) { return a + num(p.winners_count); }, 0);
    return n > 0 ? n : null;
  }
  function revealAtOf(r, w, idx) {
    var t = parseTime(w && w.reveal_at);
    if (t) return t;
    var base = parseTime(r.drawn_at) || parseTime(r.starts_at);
    var step = num(r.reveal_seconds) * 1000;
    if (base && step) return base + step * (num(w && w.rank, idx + 1));
    return null;
  }
  function revealedWinners(r) {
    if (!r) return [];
    var now = serverNow();
    return arr(r.winners).filter(function (w, i) {
      var t = revealAtOf(r, w, i);
      return !t || t <= now;
    });
  }
  function phase() {
    var r = raffle();
    if (!r) return "";
    var st = String(r.status || "").toLowerCase();
    if (/cancel/.test(st)) return "cancelled";
    var ph = mapPhase(r.phase) || mapPhase(st);
    var now = serverNow();
    var opens = parseTime(r.opens_at), closes = parseTime(r.closes_at),
        starts = parseTime(r.starts_at);
    var cdMs = num(r.countdown_seconds) * 1000;
    if (!ph) {
      if (starts && now >= starts) ph = "live";
      else if (starts && cdMs && now >= starts - cdMs) ph = "countdown";
      else if (closes && now >= closes) ph = "closed";
      else if (opens && now < opens) ph = "upcoming";
      else ph = "open";
    }
    /* El reloj manda cuando una fase ya venció y el servidor aún no refresca. */
    if (ph === "upcoming" && opens && now >= opens && (!closes || now < closes)) ph = "open";
    if ((ph === "open" || ph === "upcoming") && closes && now >= closes) ph = "closed";
    if (ph === "closed" && starts && cdMs && now >= starts - cdMs && now < starts) ph = "countdown";
    if ((ph === "closed" || ph === "countdown") && starts && now >= starts) ph = "live";
    if (ph === "live") {
      var exp = expectedWinners(r);
      var rev = revealedWinners(r);
      if (/finish|done|complete|ended/.test(st)) ph = "finished";
      else if (exp && rev.length >= exp) ph = "finished";
    }
    return ph;
  }
  function isPublicActive() {
    var r = raffle();
    if (!r || isDraft(r)) return false;
    return ["upcoming", "open", "closed", "countdown", "live"].indexOf(phase()) >= 0;
  }
  function isFull(r) {
    return !!(r && r.max_entries && r.entry_count >= r.max_entries);
  }
  function myStatus(r) {
    var me = r && r.my_entry;
    if (!me) return "";
    if (me === true) return "entered";
    var st = String(me.status || "").toLowerCase();
    if (me.is_winner || me.won || /winner|won|ganador/.test(st)) return "winner";
    if (/finalist|finalista/.test(st)) return "finalist";
    if (/left|withdraw|removed|cancel/.test(st)) return "left";
    if (/enter|active|registered|apuntado|in\b/.test(st) || st === "") return "entered";
    return st;
  }
  /* Objetivo de cuenta regresiva según fase: { at, label, pill } */
  function countdownTarget() {
    var r = raffle();
    if (!r) return null;
    var ph = phase(), now = serverNow();
    var opens = parseTime(r.opens_at), closes = parseTime(r.closes_at),
        starts = parseTime(r.starts_at);
    if (ph === "upcoming") {
      var at = opens || starts;
      return at ? { at: at, label: "Los cupos abren en", pill: "abre en" } : null;
    }
    if (ph === "open") {
      return closes ? { at: closes, label: "Los cupos cierran en", pill: "cierra en" } : null;
    }
    if (ph === "closed" || ph === "countdown") {
      var at2 = starts;
      if (!at2 && num(r.countdown_seconds)) at2 = now + num(r.countdown_seconds) * 1000;
      return at2 ? { at: at2, label: "El sorteo empieza en", pill: "inicia en" } : null;
    }
    if (ph === "live") {
      var next = null;
      arr(r.winners).forEach(function (w, i) {
        var t = revealAtOf(r, w, i);
        if (t && t > now && (!next || t < next)) next = t;
      });
      return next ? { at: next, label: "Próxima revelación en", pill: "" } : null;
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* CSS inyectado                                                       */
  /* ------------------------------------------------------------------ */
  var CSS = [
    ".vs-ico{flex:none;vertical-align:-3px}",
    "body.kids-mode .vs-pill,body.kids-mode .vs-modal-wrap{display:none!important}",
    /* Pastilla superior RGB */
    ".vs-pill{position:relative;display:inline-flex;align-items:center;gap:7px;max-width:230px;flex:none;margin:4px 2px;",
    ".app-top,.app-top .app-right{overflow:visible!important}",
    " padding:8px 14px;border-radius:999px;color:#fff;text-decoration:none;white-space:nowrap;",
    " font-size:13px;font-weight:800;letter-spacing:.01em;line-height:1;overflow:hidden;isolation:isolate;",
    " background:linear-gradient(100deg,#e50914,#ff5a1f,#ff2e63,#8b3dff,#e50914);background-size:280% 100%;",
    " animation:vsRgb 3.2s linear infinite;box-shadow:0 0 0 1px rgba(255,255,255,.22) inset,",
    " 0 6px 22px rgba(229,9,20,.55),0 0 18px rgba(255,46,99,.45);transition:transform .18s ease}",
    ".vs-pill:hover{transform:translateY(-1px) scale(1.02)}",
    ".vs-pill:focus-visible{outline:2px solid #fff;outline-offset:2px}",
    ".vs-pill::after{content:'';position:absolute;inset:0;z-index:-1;",
    " background:linear-gradient(115deg,transparent 30%,rgba(255,255,255,.45) 50%,transparent 70%);",
    " background-size:250% 100%;animation:vsShine 2.6s ease-in-out infinite}",
    ".vs-pill .vs-pill-txt{font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis}",
    ".vs-pill.vs-live{animation-duration:1.4s}",
    ".vs-pill .vs-dot{width:8px;height:8px;border-radius:50%;background:#fff;flex:none;",
    ".vs-banner{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;margin:14px clamp(16px,4vw,44px) 4px;padding:16px 20px;border-radius:18px;text-decoration:none;color:#fff;background:linear-gradient(120deg,rgba(229,9,20,.32),rgba(255,122,24,.18) 55%,rgba(20,20,24,.9));border:1px solid rgba(255,90,90,.45);box-shadow:0 0 22px rgba(229,9,20,.28)}",
    ".vs-banner b{font-size:16px}.vs-banner span{color:#e8e2e2;font-size:14px}.vs-banner .vs-banner-cta{margin-left:auto;background:#E50914;color:#fff;font-weight:800;padding:9px 16px;border-radius:999px;font-size:14px;white-space:nowrap}",
    "body.kids-mode .vs-banner{display:none!important}",
    " box-shadow:0 0 0 0 rgba(255,255,255,.7);animation:vsPulse 1.2s ease-out infinite}",
    "@keyframes vsRgb{to{background-position:280% 0}}",
    "@keyframes vsShine{0%{background-position:120% 0}60%,100%{background-position:-120% 0}}",
    "@keyframes vsPulse{70%{box-shadow:0 0 0 7px rgba(255,255,255,0)}100%{box-shadow:0 0 0 0 rgba(255,255,255,0)}}",
    /* Tarjeta del sorteo en el hero de Inicio (propuesta 1, limpia) */
    "@property --vs-rgb-angle{syntax:'<angle>';initial-value:0deg;inherits:false}",
    ".vs-home-card{position:absolute;z-index:4;right:clamp(28px,6.2vw,127px);bottom:clamp(10px,1.5vh,18px);",
    " width:min(690px,44vw);display:grid;grid-template-columns:262px minmax(0,1fr);gap:28px;align-items:center;",
    " padding:26px;border-radius:24px;color:#fff;",
    " background:radial-gradient(420px 240px at 78% 0%,rgba(229,9,20,.28),transparent 62%),",
    " radial-gradient(360px 260px at 100% 100%,rgba(99,57,255,.30),transparent 65%),rgba(10,10,18,.78);",
    " box-shadow:0 28px 70px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.10);backdrop-filter:blur(16px) saturate(1.15);isolation:isolate;box-sizing:border-box}",
    ".vs-home-card::before{content:'';position:absolute;inset:0;border-radius:inherit;padding:2px;pointer-events:none;",
    " background:conic-gradient(from var(--vs-rgb-angle),#e50914,#ff7a18,#ffd60a,#8b3dff,#2563eb,#e50914);",
    " -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);",
    " -webkit-mask-composite:xor;mask-composite:exclude;animation:vsHomeRgb 7s linear infinite}",
    "@keyframes vsHomeRgb{to{--vs-rgb-angle:360deg}}",
    "body.kids-mode .vs-home-card{display:none!important}",
    ".vs-home-card *{box-sizing:border-box}",
    ".vs-home-cover{width:262px;height:262px;border-radius:18px;object-fit:cover;display:block;background:#100914;box-shadow:0 16px 38px rgba(0,0,0,.42)}",
    ".vs-home-cover-fallback{display:grid;place-items:center;color:#ff8a80;",
    " background:linear-gradient(145deg,rgba(229,9,20,.35),rgba(20,20,26,.95))}",
    ".vs-home-copy{min-width:0}",
    ".vs-home-badge{display:inline-flex;align-items:center;gap:7px;padding:7px 13px;border-radius:999px;",
    " background:rgba(92,5,16,.72);border:1px solid rgba(255,45,65,.72);color:#fff;",
    " box-shadow:0 0 18px rgba(229,9,20,.28),inset 0 1px 0 rgba(255,255,255,.12);",
    " font-size:12px;font-weight:900;letter-spacing:.07em;text-transform:uppercase}",
    ".vs-home-badge i{width:7px;height:7px;border-radius:50%;background:#ff2635;box-shadow:0 0 10px #ff2635;flex:none}",
    ".vs-home-copy h2{margin:16px 0 9px;font-size:38px;line-height:1.12;letter-spacing:-.028em;font-weight:900}",
    ".vs-home-copy h2 .vs-home-line{display:block}",
    ".vs-home-copy h2 .vs-home-brand{color:#ff2635}",
    ".vs-home-copy p{margin:0;color:rgba(255,255,255,.88);font-size:17px;line-height:1.4}",
    ".vs-home-copy p strong{color:#fff;font-weight:900}",
    ".vs-home-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px 11px;margin-top:13px;color:#f2f3f7;",
    " font-size:15px;font-weight:650;font-variant-numeric:tabular-nums}",
    ".vs-home-meta .vs-home-sep{color:rgba(255,255,255,.48);font-weight:400}",
    ".vs-home-meta b{font-weight:900}",
    ".vs-home-meta span{display:inline-flex;align-items:center;gap:6px}",
    ".vs-home-meta .vs-ico{color:#fff}",
    ".vs-home-cta{display:inline-flex;align-items:center;justify-content:center;gap:18px;margin-top:19px;padding:13px 24px;",
    " border-radius:999px;background:linear-gradient(100deg,#f10d1d,#e50914);color:#fff;text-decoration:none;font-size:16px;font-weight:850;",
    " box-shadow:0 10px 26px rgba(229,9,20,.38);transition:transform .16s ease,filter .16s ease}",
    ".vs-home-cta:hover{transform:translateY(-1px);filter:brightness(1.08)}",
    ".vs-home-cta:focus-visible{outline:2px solid #fff;outline-offset:2px}",
    "@media(max-width:1280px){.vs-home-card{width:min(600px,46vw);grid-template-columns:218px minmax(0,1fr);gap:22px;padding:21px}",
    " .vs-home-cover{width:218px;height:218px}.vs-home-copy h2{font-size:32px}.vs-home-copy p{font-size:15.5px}}",
    "@media(max-width:900px){.vs-home-card{top:92px;right:16px;left:16px;bottom:auto;width:auto;max-width:560px;margin-left:auto;",
    " grid-template-columns:112px minmax(0,1fr);gap:14px;padding:14px;border-radius:20px;align-items:start}",
    " .vs-home-cover{width:112px;height:112px;border-radius:14px}.vs-home-copy h2{font-size:22px;margin-top:9px}",
    " .vs-home-copy p{font-size:13.5px}.vs-home-meta{font-size:12.5px;margin-top:7px}",
    " .vs-home-cta{margin-top:10px;padding:9px 16px;font-size:14px}}",
    "@media(max-width:420px){.vs-home-card{grid-template-columns:92px minmax(0,1fr)}",
    " .vs-home-cover{width:92px;height:92px}.vs-home-badge{font-size:10px;padding:4px 8px}",
    " .vs-home-copy h2{font-size:19px}}",
    "@media(max-width:640px){.vs-pill{padding:7px 10px;font-size:11.5px;gap:5px;max-width:158px}.vs-pill .vs-pill-word{display:none}}",
    "@media(max-width:400px){.vs-pill{max-width:146px}}",
    ".vs-page a:focus-visible,.vs-modal a:focus-visible,.vs-page button:focus-visible{outline:2px solid #fff;outline-offset:2px}",

    /* Página */
    ".vs-page{max-width:1240px;margin:0 auto;padding:104px clamp(18px,4vw,44px) 40px;color:#f4f5f7;",
    " font-family:inherit;box-sizing:border-box}",
    ".vs-page *,.vs-modal *{box-sizing:border-box}",
    ".vs-hero{position:relative;border-radius:26px;overflow:hidden;isolation:isolate;",
    " background:radial-gradient(900px 480px at 85% -10%,rgba(229,9,20,.42),transparent 60%),",
    " radial-gradient(700px 420px at -10% 110%,rgba(139,61,255,.34),transparent 62%),",
    " linear-gradient(140deg,#1b0d12,#101016 55%,#0a0a10);",
    " border:1px solid rgba(255,255,255,.10);padding:clamp(34px,4.5vw,56px)}",
    ".vs-hero-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,380px);gap:clamp(26px,3.5vw,48px);align-items:stretch;position:relative}",
    ".vs-hero-main{min-width:0;display:flex;flex-direction:column;justify-content:center}",
    ".vs-hero-panel{background:rgba(8,8,12,.52);border:1px solid rgba(255,255,255,.16);border-radius:22px;padding:30px 28px;backdrop-filter:blur(12px);box-shadow:0 24px 60px rgba(0,0,0,.35);display:flex;flex-direction:column;justify-content:center}",
    ".vs-hero-panel .vs-panel-label{font-size:11px;font-weight:900;letter-spacing:.18em;text-transform:uppercase;color:#ff8a80}",
    ".vs-hero-panel .vs-panel-cd{margin:8px 0 2px;font-size:clamp(34px,4vw,48px);font-weight:900;line-height:1.05;letter-spacing:-.02em;font-variant-numeric:tabular-nums;white-space:nowrap}",
    ".vs-hero-panel .vs-panel-sub{color:rgba(244,245,247,.78);font-size:14px;line-height:1.5;margin:6px 0 0}",
    ".vs-panel-stats{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px}",
    ".vs-panel-stats div{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:11px 13px}",
    ".vs-panel-stats b{display:block;font-size:19px;font-variant-numeric:tabular-nums}",
    ".vs-panel-stats span{font-size:11.5px;color:#b9bfcc;font-weight:700;text-transform:uppercase;letter-spacing:.06em}",
    ".vs-panel-dates{display:grid;gap:9px;margin-top:18px;padding-top:16px;border-top:1px solid rgba(255,255,255,.1);font-size:13.5px}",
    ".vs-panel-dates div{display:flex;justify-content:space-between;gap:14px}",
    ".vs-panel-dates span{color:#9ba3b4}.vs-panel-dates b{font-weight:750;text-align:right}",
    "@media(max-width:860px){.vs-hero-grid{grid-template-columns:1fr}.vs-hero-panel{order:2}}",
    ".vs-hero-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-2}",
    ".vs-hero::after{content:'';position:absolute;inset:0;z-index:-1;",
    " background:linear-gradient(90deg,rgba(6,6,10,.88) 18%,rgba(6,6,10,.55) 58%,rgba(6,6,10,.25)),",
    " linear-gradient(0deg,rgba(6,6,10,.72),transparent 55%)}",
    ".vs-badges{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}",
    ".vs-badge{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;",
    " font-size:12px;font-weight:850;letter-spacing:.06em;text-transform:uppercase;",
    " background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.20);color:#fff;backdrop-filter:blur(8px)}",
    ".vs-badge.free{background:linear-gradient(100deg,#e50914,#ff5a1f);border-color:transparent;",
    " box-shadow:0 6px 20px rgba(229,9,20,.45)}",
    ".vs-badge.live{background:#e50914;border-color:transparent;animation:vsLiveBlink 1.6s ease-in-out infinite}",
    ".vs-badge.draft{background:rgba(255,196,0,.16);border-color:rgba(255,196,0,.55);color:#ffd60a}",
    "@keyframes vsLiveBlink{50%{box-shadow:0 0 0 6px rgba(229,9,20,.22)}}",
    ".vs-hero h1{margin:0;font-size:clamp(30px,3.4vw,44px);line-height:1.06;letter-spacing:-.028em;",
    " font-weight:900;text-wrap:balance;overflow-wrap:break-word}",
    ".vs-hero h1 .vs-title-a,.vs-hero h1 .vs-title-b{display:block}",
    ".vs-hero h1 .vs-title-b{color:#ffb3ab}",
    ".vs-hero .vs-desc{margin:16px 0 0;color:rgba(244,245,247,.84);font-size:clamp(15px,1.6vw,17px);",
    " line-height:1.6;max-width:48ch;white-space:pre-line;text-wrap:pretty}",
    ".vs-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:22px;max-width:620px}",
    "@media(max-width:560px){.vs-meta{grid-template-columns:1fr}}",
    ".vs-chip{display:flex;align-items:center;gap:8px;padding:10px 14px;border-radius:14px;min-height:42px;line-height:1.3;",
    " background:rgba(10,10,14,.55);border:1px solid rgba(255,255,255,.16);font-size:13.5px;",
    " font-weight:700;color:#fff;backdrop-filter:blur(8px);font-variant-numeric:tabular-nums}",
    ".vs-chip b{color:#ffb3ab}",
    ".vs-cta-row{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-top:26px}",
    ".vs-btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;border:0;cursor:pointer;",
    " padding:15px 28px;border-radius:999px;font:inherit;font-size:16px;font-weight:850;",
    " text-decoration:none;color:#fff;background:linear-gradient(100deg,#e50914,#ff3d2e 55%,#ff5a1f);",
    " box-shadow:0 12px 32px rgba(229,9,20,.45);transition:transform .16s ease,filter .16s ease}",
    ".vs-btn:hover{transform:translateY(-1px);filter:brightness(1.08)}",
    ".vs-btn:focus-visible,.vs-btn-ghost:focus-visible{outline:2px solid #fff;outline-offset:2px}",
    ".vs-btn[disabled]{opacity:.55;cursor:default;transform:none;filter:none}",
    ".vs-btn-ghost{display:inline-flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;",
    " padding:14px 24px;border-radius:999px;font:inherit;font-size:15px;font-weight:750;color:#fff;",
    " text-decoration:none;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.20)}",
    ".vs-btn-ghost:hover{background:rgba(255,255,255,.13)}",
    ".vs-btn-ghost.danger{color:#ffb3ab;border-color:rgba(255,90,80,.4)}",
    ".vs-status{display:inline-flex;align-items:center;gap:10px;padding:12px 18px;border-radius:16px;width:fit-content;max-width:100%;line-height:1.35;text-align:left;",
    " font-weight:800;font-size:15px;background:rgba(46,204,113,.14);",
    " border:1px solid rgba(46,204,113,.45);color:#7be495}",
    ".vs-status.gold{background:rgba(255,196,0,.14);border-color:rgba(255,196,0,.5);color:#ffd60a}",
    ".vs-status.neutral{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.2);color:#e8e9ee}",
    ".vs-status small{display:block;font-size:13px;font-weight:650;opacity:.82;margin-top:1px}",
    ".vs-status .vs-ico{flex:none}",
    ".vs-progress{margin-top:20px;max-width:520px}",
    ".vs-progress-track{height:9px;border-radius:99px;background:rgba(255,255,255,.13);overflow:hidden}",
    ".vs-progress-fill{height:100%;border-radius:99px;width:0;",
    " background:linear-gradient(90deg,#e50914,#ff5a1f,#ff2e63);transition:width .6s ease}",
    ".vs-progress p{margin:8px 2px 0;font-size:13px;color:rgba(244,245,247,.75);font-weight:650}",
    ".vs-msg{margin-top:16px;padding:13px 17px;border-radius:14px;font-size:14.5px;line-height:1.5;",
    " max-width:640px;display:none}",
    ".vs-msg.show{display:block}",
    ".vs-msg.err{background:rgba(229,9,20,.14);border:1px solid rgba(255,90,80,.45);color:#ffc9c2}",
    ".vs-msg.ok{background:rgba(46,204,113,.13);border:1px solid rgba(46,204,113,.4);color:#a9ecc0}",

    ".vs-sec{margin-top:38px}",
    ".vs-sec>h2{margin:0 0 6px;font-size:clamp(22px,3vw,30px);letter-spacing:-.02em;font-weight:850}",
    ".vs-sec>.vs-sub{margin:0 0 20px;color:#9ba3b4;font-size:15px;line-height:1.55;max-width:720px}",
    ".vs-prizes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;align-items:stretch}",
    "@media(max-width:960px){.vs-prizes{grid-template-columns:repeat(auto-fit,minmax(240px,1fr))}}",
    "@media(max-width:560px){.vs-prizes{grid-template-columns:1fr}}",
    ".vs-prize{position:relative;border-radius:20px;overflow:hidden;background:#141419;",
    " border:1px solid rgba(255,255,255,.09);display:flex;flex-direction:column}",
    ".vs-prize-img{width:100%;aspect-ratio:16/9;object-fit:cover;object-position:center;display:block;background:#1a1a20}",
    ".vs-prize-body{padding:22px 24px 24px;display:flex;flex-direction:column;gap:8px;flex:1}",
    ".vs-tier{display:inline-flex;align-self:flex-start;align-items:center;gap:6px;padding:5px 11px;",
    " border-radius:999px;font-size:11.5px;font-weight:900;letter-spacing:.07em;text-transform:uppercase}",
    ".vs-tier.plus{background:rgba(229,9,20,.18);color:#ff8a80;border:1px solid rgba(229,9,20,.5)}",
    ".vs-tier.fan{background:rgba(37,99,235,.18);color:#93c5fd;border:1px solid rgba(37,99,235,.55)}",
    ".vs-tier.pro{background:linear-gradient(100deg,#8a5a00,#ffd60a,#8a5a00);background-size:200% 100%;",
    " color:#2a1c00;animation:vsRgb 3s linear infinite}",
    ".vs-prize h3{margin:2px 0 0;font-size:20px;line-height:1.25;letter-spacing:-.01em}",
    ".vs-prize .vs-prize-meta{color:#ffb3ab;font-weight:800;font-size:14px}",
    ".vs-prize .vs-prize-desc{color:#c7cbd6;font-size:14px;line-height:1.55;margin:0;min-height:1.55em}",
    ".vs-benefits{list-style:none;margin:8px 0 0;padding:12px 0 0;",
    " border-top:1px solid rgba(255,255,255,.08);display:grid;gap:7px;align-content:start;flex:1}",
    ".vs-benefits li{display:flex;gap:8px;align-items:flex-start;font-size:13.5px;color:#dfe3ec;line-height:1.4}",
    ".vs-benefits .vs-ico{color:#ff5a4d;margin-top:1px}",

    ".vs-cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}",
    "@media(max-width:820px){.vs-cols{grid-template-columns:1fr}}",
    ".vs-card{background:#141419;border:1px solid rgba(255,255,255,.09);border-radius:20px;padding:26px 28px}",
    ".vs-card h3{margin:0 0 12px;font-size:17px;display:flex;align-items:center;gap:9px}",
    ".vs-card h3 .vs-ico{color:#ff5a4d}",
    ".vs-rules{color:#c7cbd6;font-size:14.5px;line-height:1.65;white-space:pre-line}",
    ".vs-rules ul{margin:0;padding-left:19px;display:grid;gap:7px;white-space:normal}",
    ".vs-facts{display:grid;gap:11px;font-size:14.5px}",
    ".vs-facts div{display:flex;justify-content:space-between;gap:16px;",
    " padding-bottom:11px;border-bottom:1px solid rgba(255,255,255,.07)}",
    ".vs-facts div:last-child{border-bottom:0;padding-bottom:0}",
    ".vs-facts span{color:#9ba3b4;flex:none}.vs-facts b{text-align:right;font-weight:750;overflow-wrap:anywhere}",

    /* Escenario en vivo / cuenta regresiva */
    ".vs-stage{position:relative;margin-top:22px;border-radius:26px;overflow:hidden;text-align:center;",
    " padding:clamp(28px,5vw,54px) clamp(18px,4vw,48px);isolation:isolate;",
    " background:radial-gradient(760px 380px at 50% -12%,rgba(229,9,20,.4),transparent 62%),",
    " radial-gradient(560px 320px at 88% 115%,rgba(139,61,255,.3),transparent 62%),#0d0d13;",
    " border:1px solid rgba(255,90,80,.28)}",
    ".vs-stage .vs-stage-label{font-size:13px;font-weight:900;letter-spacing:.22em;",
    " text-transform:uppercase;color:#ff8a80}",
    ".vs-big-cd{margin:10px 0 4px;font-size:clamp(52px,11vw,104px);font-weight:900;line-height:1;",
    " letter-spacing:-.02em;font-variant-numeric:tabular-nums;",
    " background:linear-gradient(100deg,#fff,#ffc9c2 45%,#ff5a4d);",
    " -webkit-background-clip:text;background-clip:text;color:transparent;",
    " filter:drop-shadow(0 10px 34px rgba(229,9,20,.35))}",
    ".vs-stage p.vs-stage-sub{margin:8px auto 0;color:#c7cbd6;font-size:15.5px;line-height:1.55;max-width:600px}",
    ".vs-roulette{margin:26px auto 6px;max-width:620px;padding:26px 20px;border-radius:20px;",
    " background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.13);position:relative;overflow:hidden}",
    ".vs-roulette::before,.vs-roulette::after{content:'';position:absolute;left:50%;transform:translateX(-50%);",
    " border-left:9px solid transparent;border-right:9px solid transparent;z-index:2}",
    ".vs-roulette::before{top:0;border-top:11px solid #ff5a4d}",
    ".vs-roulette::after{bottom:0;border-bottom:11px solid #ff5a4d}",
    ".vs-roulette-name{font-size:clamp(20px,4.6vw,34px);font-weight:900;letter-spacing:-.01em;",
    " font-variant-numeric:tabular-nums;min-height:1.25em;word-break:break-all}",
    ".vs-roulette-name.tick{animation:vsTick .13s ease}",
    "@keyframes vsTick{from{transform:translateY(7px);opacity:.35}to{transform:none;opacity:1}}",
    ".vs-marquee{margin:20px -8px 0;overflow:hidden;",
    " -webkit-mask-image:linear-gradient(90deg,transparent,#000 12%,#000 88%,transparent);",
    " mask-image:linear-gradient(90deg,transparent,#000 12%,#000 88%,transparent)}",
    ".vs-marquee-track{display:flex;gap:10px;width:max-content;animation:vsMarquee 26s linear infinite}",
    "@keyframes vsMarquee{to{transform:translateX(-50%)}}",
    ".vs-finalists{display:flex;flex-wrap:wrap;gap:9px;justify-content:center;margin-top:22px}",
    ".vs-fin{display:inline-flex;align-items:center;gap:7px;padding:8px 14px;border-radius:999px;max-width:100%;overflow-wrap:anywhere;text-align:left;line-height:1.35;",
    " background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);",
    " font-size:13.5px;font-weight:700;color:#e8e9ee;font-variant-numeric:tabular-nums}",
    ".vs-fin .vs-rank{color:#ff8a80;font-weight:900;font-size:12px}",
    ".vs-fin.won{background:rgba(255,196,0,.15);border-color:rgba(255,196,0,.6);color:#ffe98a}",
    ".vs-fin.out{opacity:.42;text-decoration:line-through}",
    ".vs-winners{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;margin-top:24px;text-align:left;align-items:stretch}",
    ".vs-winner{position:relative;border-radius:20px;padding:22px;overflow:hidden;",
    " background:linear-gradient(160deg,rgba(255,196,0,.14),rgba(20,20,25,.4) 55%),#15151c;",
    " border:1px solid rgba(255,196,0,.42);animation:vsReveal .7s cubic-bezier(.2,1.4,.4,1) both}",
    "@keyframes vsReveal{from{opacity:0;transform:translateY(22px) scale(.96)}to{opacity:1;transform:none}}",
    ".vs-winner .vs-w-rank{font-size:12px;font-weight:900;letter-spacing:.14em;color:#ffd60a;text-transform:uppercase}",
    ".vs-winner .vs-w-email{margin:8px 0 4px;font-size:clamp(19px,3vw,24px);font-weight:900;word-break:break-all}",
    ".vs-winner .vs-w-prize{color:#ffb3ab;font-weight:800;font-size:15px}",
    ".vs-winner .vs-benefits{margin-top:12px}",
    ".vs-winner.pending{display:grid;place-items:center;min-height:150px;text-align:center;",
    " background:rgba(255,255,255,.04);border:1px dashed rgba(255,255,255,.22);color:#9ba3b4;animation:none}",
    ".vs-winner.pending .vs-ico{color:#ff8a80;animation:vsSpin 2.4s linear infinite}",
    "@keyframes vsSpin{to{transform:rotate(360deg)}}",
    ".vs-mine{margin:22px auto 0;max-width:680px;padding:20px 24px;border-radius:20px;",
    " background:rgba(46,204,113,.1);border:1px solid rgba(46,204,113,.4);font-size:15.5px;line-height:1.6}",
    ".vs-mine.gold{background:rgba(255,196,0,.12);border-color:rgba(255,196,0,.55)}",
    ".vs-mine b{font-size:18px}",
    ".vs-confetti{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:3}",
    ".vs-confetti i{position:absolute;top:-14px;width:9px;height:14px;border-radius:2px;opacity:0;",
    " animation:vsFall var(--vs-d,3.4s) cubic-bezier(.2,.7,.4,1) var(--vs-delay,0s) forwards}",
    "@keyframes vsFall{0%{opacity:0;transform:translate(0,-10px) rotate(0)}",
    " 12%{opacity:1}100%{opacity:0;transform:translate(var(--vs-x,0),560px) rotate(var(--vs-r,540deg))}}",

    /* Historial / vacío */
    ".vs-history{display:grid;gap:14px}",
    ".vs-hist{background:#141419;border:1px solid rgba(255,255,255,.09);border-radius:18px;padding:23px 26px}",
    ".vs-hist-head{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:baseline;justify-content:space-between}",
    ".vs-hist-head b{font-size:16.5px}.vs-hist-head span{color:#9ba3b4;font-size:13px;font-weight:650}",
    ".vs-hist-winners{display:flex;flex-wrap:wrap;gap:8px;margin-top:13px}",
    ".vs-empty{text-align:center;padding:clamp(38px,7vw,72px) 24px;border-radius:26px;",
    " background:radial-gradient(640px 320px at 50% -10%,rgba(229,9,20,.3),transparent 62%),#101016;",
    " border:1px solid rgba(255,255,255,.09)}",
    ".vs-empty .vs-empty-ico{display:inline-grid;place-items:center;width:84px;height:84px;",
    " border-radius:50%;color:#ff8a80;background:rgba(229,9,20,.13);",
    " border:1px solid rgba(229,9,20,.4);margin-bottom:18px}",
    ".vs-empty h1{margin:0;font-size:clamp(28px,4.6vw,42px);letter-spacing:-.025em}",
    ".vs-empty p{margin:13px auto 0;color:#b9bfcc;font-size:16px;line-height:1.6;max-width:540px}",
    ".vs-loading{text-align:center;padding:90px 20px;color:#9ba3b4;font-size:16px;font-weight:700}",
    ".vs-loading .vs-ico{color:#ff5a4d;animation:vsSpin 1.6s linear infinite}",
    ".vs-foot{margin-top:34px;text-align:center;color:#7d8494;font-size:13.5px;line-height:1.6}",
    ".vs-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}",

    /* Modal de invitación */
    ".vs-modal-wrap{display:none!important;pointer-events:none!important;",
    " padding:22px;background:rgba(4,4,7,.72);backdrop-filter:blur(10px);",
    " animation:vsFade .25s ease both}",
    "@keyframes vsFade{from{opacity:0}to{opacity:1}}",
    ".vs-modal{position:relative;width:min(520px,100%);max-height:calc(100dvh - 36px);overflow:auto;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.25) transparent;",
    " border-radius:26px;color:#f4f5f7;background:#121218;",
    " border:1px solid rgba(255,255,255,.13);box-shadow:0 34px 90px rgba(0,0,0,.65);",
    " animation:vsPop .38s cubic-bezier(.2,1.35,.4,1) both}",
    "@keyframes vsPop{from{opacity:0;transform:translateY(26px) scale(.96)}to{opacity:1;transform:none}}",
    ".vs-modal-hero{position:relative;min-height:168px;padding:28px 30px;display:flex;",
    " flex-direction:column;justify-content:flex-end;isolation:isolate;overflow:hidden;",
    " background:radial-gradient(520px 260px at 88% -20%,rgba(255,90,31,.55),transparent 62%),",
    " radial-gradient(460px 260px at -10% 120%,rgba(139,61,255,.45),transparent 62%),",
    " linear-gradient(140deg,#2a0a10,#14101c)}",
    ".vs-modal-hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-2}",
    ".vs-modal-hero::after{content:'';position:absolute;inset:0;z-index:-1;",
    " background:linear-gradient(0deg,rgba(10,10,14,.9),rgba(10,10,14,.25) 65%)}",
    ".vs-modal-hero h2{margin:10px 0 0;font-size:clamp(24px,5vw,32px);line-height:1.12;letter-spacing:-.025em;text-wrap:balance}",
    ".vs-modal-body{padding:26px 30px 30px}",
    ".vs-modal-body>p{margin:0;color:#c7cbd6;font-size:15px;line-height:1.6}",
    ".vs-modal-prizes{display:grid;gap:9px;margin:18px 0 4px}",
    ".vs-modal-prize{display:flex;align-items:center;gap:11px;padding:12px 15px;border-radius:14px;",
    " background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);font-size:14.5px}",
    ".vs-modal-prize .vs-ico{color:#ffd60a}",
    ".vs-modal-prize>span{flex:1 1 128px;line-height:1.35}",
    ".vs-modal-prize b{margin-left:auto;color:#ffb3ab;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}",
    ".vs-modal-hero .vs-badge{align-self:flex-start}",
    ".vs-modal-meta{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}",
    ".vs-modal-actions{display:grid;gap:10px;margin-top:22px}",
    ".vs-modal-actions .vs-btn,.vs-modal-actions .vs-btn-ghost{width:100%}",
    ".vs-modal-alt{text-align:center;margin-top:14px;font-size:14px;color:#9ba3b4}",
    ".vs-modal-alt a{color:#fff;font-weight:750}",
    ".vs-modal-x{position:absolute;top:14px;right:14px;z-index:3;width:38px;height:38px;",
    " display:grid;place-items:center;border-radius:50%;border:1px solid rgba(255,255,255,.2);",
    " background:rgba(8,8,11,.55);color:#fff;cursor:pointer;backdrop-filter:blur(8px)}",
    ".vs-modal-x:hover{background:rgba(8,8,11,.85)}",
    ".vs-modal-x:focus-visible{outline:2px solid #fff;outline-offset:2px}",

    "@media(max-width:700px){.vs-page{padding:86px 16px 34px}",
    " .vs-hero{border-radius:22px}.vs-cta-row .vs-btn{flex:1 1 100%}",
    " .vs-cta-row .vs-btn-ghost{flex:1 1 auto}.vs-status{width:100%}",
    " .vs-modal-body{padding:22px 22px 24px}.vs-modal-hero{padding:24px 22px;min-height:150px}",
    " .vs-hero{padding:26px 22px}.vs-hero-panel{padding:24px 22px}.vs-card{padding:22px}}",
    "@media(prefers-reduced-motion:reduce){",
    " .vs-pill,.vs-pill::after,.vs-pill .vs-dot,.vs-home-card::before,.vs-badge.live,.vs-tier.pro,",
    " .vs-marquee-track,.vs-winner,.vs-winner.pending .vs-ico,.vs-loading .vs-ico,",
    " .vs-modal-wrap,.vs-modal,.vs-confetti i,.vs-roulette-name.tick{animation:none!important}",
    " .vs-confetti{display:none}.vs-btn,.vs-pill{transition:none}}"
  ].join("\n");

  function injectCSS() {
    if (document.getElementById("vrek-sorteos-css")) return;
    var st = document.createElement("style");
    st.id = "vrek-sorteos-css";
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  /* Región aria-live persistente (sobrevive a los rerenders de la página) */
  function liveRegion() {
    var el = document.getElementById("vs-live");
    if (!el) {
      el = document.createElement("div");
      el.id = "vs-live";
      el.className = "vs-sr";
      el.setAttribute("aria-live", "polite");
      el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    return el;
  }
  function announce(msg) {
    var el = liveRegion();
    el.textContent = "";
    setTimeout(function () { el.textContent = msg; }, 40);
  }

  /* ------------------------------------------------------------------ */
  /* Pastilla superior                                                   */
  /* ------------------------------------------------------------------ */
  function pillText() {
    var r = raffle(), ph = phase();
    if (ph === "live") return { key: "live", txt: "", html: '<span class="vs-dot" aria-hidden="true"></span>' +
      '<span class="vs-pill-txt">SORTEO EN VIVO</span>', label: "Sorteo en vivo ahora. Ver el sorteo" };
    var t = countdownTarget();
    var left = t ? compactLeft(t.at - serverNow()) : "";
    var verb = t ? t.pill : "";
    var txt = left ? (verb + " " + left) : "ver sorteo";
    return {
      key: "normal", txt: txt,
      html: icon("ticket", 16) +
        '<span class="vs-pill-txt"><span class="vs-pill-word">Sorteo · </span>' +
        '<span data-vs-pill-time>' + esc(txt) + "</span></span>",
      label: "Sorteo gratis en VREK" + (left ? ", " + verb + " " + left : "") + ". Ver el sorteo"
    };
  }
  function ensurePill() {
    var show = isPublicActive() && !isKids();
    var pills = document.querySelectorAll(".vs-pill");
    if (!show) {
      pills.forEach(function (p) { p.remove(); });
      return;
    }
    var top = document.querySelector(".app-top");
    if (!top) return; /* fuera de la app (landing/login) no hay barra superior */
    var right = top.querySelector(".app-right") || top;
    var pill = top.querySelector(".vs-pill");
    pills.forEach(function (p) { if (p !== pill) p.remove(); });
    if (!pill) {
      pill = document.createElement("a");
      pill.className = "vs-pill";
      pill.href = "/app/sorteos";
      pill.setAttribute("data-vs-pill", "1");
      right.insertBefore(pill, right.firstChild);
    } else if (pill.parentNode !== right) {
      right.insertBefore(pill, right.firstChild);
    }
    pill.classList.toggle("vs-live", phase() === "live");
    var info = pillText();
    /* DOM estable: no reescribir la pastilla cada segundo, porque reemplazar
       el nodo bajo el dedo/ratón se comía el primer clic. Solo cambia el
       texto de la cuenta regresiva. */
    if (pill._vsKey !== info.key) {
      pill.innerHTML = info.html;
      pill._vsKey = info.key;
      pill._vsHtml = info.html;
    } else {
      var timeEl = pill.querySelector("[data-vs-pill-time]");
      if (timeEl && timeEl.textContent !== info.txt) timeEl.textContent = info.txt;
    }
    if (pill.getAttribute("aria-label") !== info.label) pill.setAttribute("aria-label", info.label);
    pill.title = info.label;
  }

  /* ------------------------------------------------------------------ */
  /* Tarjeta del sorteo en el hero de Inicio                             */
  /* ------------------------------------------------------------------ */
  function ensureHomeCard() {
    var r = raffle();
    var show = route() === "/app" && isPublicActive() && phase() === "open" && !isKids();
    var hero = show ? document.querySelector(".app-hero") : null;
    var cards = document.querySelectorAll(".vs-home-card");
    if (!show || !hero) {
      cards.forEach(function (c) { c.remove(); });
      return;
    }
    var card = hero.querySelector(".vs-home-card");
    cards.forEach(function (c) { if (c !== card) c.remove(); });
    var closes = parseTime(r.closes_at);
    if (card && card._vsRaffleId === String(r.id || "")) {
      var timeEl = card.querySelector("[data-vs-home-time]");
      if (timeEl && closes) {
        timeEl.setAttribute("data-vs-cd", String(closes));
        var txt = compactLeft(closes - serverNow());
        if (timeEl.textContent !== txt) timeEl.textContent = txt;
      }
      return;
    }
    if (card) card.remove();
    var img = "data:image/webp;base64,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";
    card = document.createElement("aside");
    card.className = "vs-home-card";
    card.setAttribute("aria-label", "Sorteo gratis oficial de VREK");
    card._vsRaffleId = String(r.id || "");
    card.innerHTML =
      (img
        ? '<img class="vs-home-cover" src="' + esc(img) + '" alt="Portada del sorteo VREK" decoding="async">'
        : '<div class="vs-home-cover vs-home-cover-fallback" aria-hidden="true">' + icon("gift", 46) + "</div>") +
      '<div class="vs-home-copy">' +
        '<span class="vs-home-badge">' + icon("gift", 14) + " SORTEO EN MARCHA <i></i></span>" +
        "<h2><span class=\"vs-home-line\">Sorteo gratis</span><span class=\"vs-home-line\">oficial de <span class=\"vs-home-brand\">VREK</span></span></h2>" +
        "<p>Gana 1 semana de <strong>Pro, Fan o Plus</strong></p>" +
        '<div class="vs-home-meta">' +
          "<span>" + icon("users", 16) + "3 ganadores</span><span class=\"vs-home-sep\">|</span>" +
          "<span>" + icon("clock", 16) + "Cierra en&nbsp;<b data-vs-home-time" +
            (closes ? ' data-vs-cd="' + closes + '"' : "") + ">" +
            esc(closes ? compactLeft(closes - serverNow()) : "") + "</b></span>" +
        "</div>" +
        '<a class="vs-home-cta" href="/app/sorteos" data-vs-home-cta="1">Apuntarme gratis <span aria-hidden="true">&rsaquo;</span></a>' +
      "</div>";
    var cover = card.querySelector("img.vs-home-cover");
    if (cover) {
      cover.addEventListener("error", function () {
        if (!cover._vsFallback) {
          cover._vsFallback = true;
          cover.src = img;
        }
      });
    }
    hero.appendChild(card);
  }

  /* ------------------------------------------------------------------ */
  /* Modal de invitación (1 vez por sorteo y día)                        */
  /* ------------------------------------------------------------------ */
  function modalSeenKey(id) {
    var d = new Date();
    var day = d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    return "vrek-sorteos-invite:" + id + ":" + day;
  }
  function modalEligible() {
    /* Overlay global retirado por orden de Frailin (29/12/2026): nunca
       debe aparecer encima de detalle/reproducción ni bloquear reproducir.
       Quedan sección Sorteos, pastilla RGB, banner y notificaciones. */
    return false;
    var r = raffle();
    if (!r || !isPublicActive() || isKids() || document.hidden) return false;
    var ph = phase();
    if (ph === "finished" || ph === "cancelled") return false;
    if (ph === "open" && isFull(r) && !myStatus(r)) return false;
    var st = myStatus(r);
    if (st === "entered" || st === "finalist" || st === "winner") return false;
    var rt = route();
    if (rt === "/app/sorteos") return false;
    /* Global: también en detalle y encima del reproductor (overlay VREK,
       sin tocar el reproductor por dentro). Solo bloquean diálogos nativos. */
    if (document.querySelector("dialog[open]")) return false;
    if (document.getElementById("boot-splash")) return false;
    if (document.querySelector(".pick-wrap")) return false;
    try {
      var seenAt = parseInt(localStorage.getItem(modalSeenKey(r.id)) || "0", 10);
      if (seenAt > 1000000000000 && Date.now() - seenAt < 6 * 3600 * 1000) return false;
    } catch (e) { /* sin storage: se muestra igual, una vez por sesión */ }
    return true;
  }
  function maybeShowModal() {
    if (S.modalFor || document.querySelector(".vs-modal-wrap")) closeModal();
    return; /* overlay global retirado: no mostrar nunca */
    if (S.modalFor || !modalEligible()) return;
    var now = Date.now();
    if (now - S.lastModalTry < 4000) return;
    S.lastModalTry = now;
    setTimeout(function () {
      if (S.modalFor || !modalEligible()) return;
      showModal();
    }, 1400);
  }
  function prizesSummaryHTML(r) {
    return arr(r.prizes).map(function (p) {
      var d = durationText(p.duration_days);
      var count = num(p.winners_count);
      return '<div class="vs-modal-prize">' + icon("trophy", 18) +
        "<span>" + esc(prizeTitle(p)) + "</span>" +
        "<b>" + (count > 1 ? count + " ganadores" : "1 ganador") +
        (d ? " · " + esc(d) : "") + "</b></div>";
    }).join("");
  }
  function showModal() {
    var r = raffle();
    if (!r) return;
    var ph = phase();
    var user = sessionUser();
    var img = safeImg(r.image_url);
    var t = countdownTarget();
    var closes = parseTime(r.closes_at), starts = parseTime(r.starts_at);
    var meta = "";
    if (ph === "live") meta = '<span class="vs-chip">' + icon("live", 16) + " En vivo ahora</span>";
    else if (t) meta = '<span class="vs-chip">' + icon("clock", 16) + " " + esc(t.label) +
      ' <b data-vs-cd="' + t.at + '">' + esc(compactLeft(t.at - serverNow())) + "</b></span>";
    if (closes && ph === "open") meta += '<span class="vs-chip">' + icon("calendar", 16) +
      " Cierra el " + esc(fmtDateShort(closes)) + "</span>";
    if (starts && ph !== "live") meta += '<span class="vs-chip">' + icon("sparkles", 16) +
      " Sorteo el " + esc(fmtDateShort(starts)) + "</span>";
    if (r.entry_count) meta += '<span class="vs-chip">' + icon("users", 16) +
      ' <b data-vs-entry-count>' + r.entry_count + "</b> apuntados</span>";

    var actions = "", alt = "";
    if (!user) {
      actions =
        '<a class="vs-btn" href="/cuenta/registro" data-vs-action="modal-nav">' +
          icon("gift", 19) + "Crear cuenta gratis</a>" +
        '<a class="vs-btn-ghost" href="/app/sorteos" data-vs-action="modal-nav">Ver el sorteo</a>' +
        '<button type="button" class="vs-btn-ghost" data-vs-action="modal-close">Ahora no</button>';
      alt = '<p class="vs-modal-alt">¿Ya tienes cuenta? ' +
        '<a href="/cuenta" data-vs-action="modal-nav">Iniciar sesión</a></p>';
    } else if (ph === "open") {
      actions =
        '<button type="button" class="vs-btn" data-vs-action="modal-enter">' +
          icon("ticket", 19) + "Apuntarme gratis</button>" +
        '<a class="vs-btn-ghost" href="/app/sorteos" data-vs-action="modal-nav">Ver el sorteo</a>' +
        '<button type="button" class="vs-btn-ghost" data-vs-action="modal-close">Ahora no</button>';
    } else {
      actions =
        '<a class="vs-btn" href="/app/sorteos" data-vs-action="modal-nav">' +
          icon(ph === "live" ? "live" : "ticket", 19) +
          (ph === "live" ? "Ver en vivo" : "Ver el sorteo") + "</a>" +
        '<button type="button" class="vs-btn-ghost" data-vs-action="modal-close">Ahora no</button>';
    }

    var wrap = document.createElement("div");
    wrap.className = "vs-modal-wrap";
    wrap.innerHTML =
      '<div class="vs-modal" role="dialog" aria-modal="true" aria-labelledby="vs-modal-title">' +
        '<button type="button" class="vs-modal-x" data-vs-action="modal-close" aria-label="Cerrar invitación">' +
          icon("x", 18) + "</button>" +
        '<div class="vs-modal-hero">' +
          (img ? '<img src="' + esc(img) + '" alt="" decoding="async">' : "") +
          '<span class="vs-badge free">' + icon("gift", 14) + " No es un anuncio · Sorteo gratis oficial</span>" +
          '<h2 id="vs-modal-title">' + esc(r.title || "Sorteo VREK") + "</h2>" +
        "</div>" +
        '<div class="vs-modal-body">' +
          "<p><b>No es un anuncio: es un sorteo gratis oficial de VREK.</b> " +
            "Sin pagar nada. " + esc(r.description ||
            "Participa gratis y gana una membresía VREK. Sin membresía previa: solo tu cuenta.") + "</p>" +
          '<div class="vs-modal-prizes">' + prizesSummaryHTML(r) + "</div>" +
          (meta ? '<div class="vs-modal-meta">' + meta + "</div>" : "") +
          '<div class="vs-msg err" data-vs-modal-error role="alert"></div>' +
          '<div class="vs-msg ok" data-vs-modal-ok role="status"></div>' +
          '<div class="vs-modal-actions">' + actions + "</div>" + alt +
        "</div>" +
      "</div>";
    document.body.appendChild(wrap);
    S.modalFor = String(r.id);
    S._modalReturnFocus = document.activeElement;
    try { localStorage.setItem(modalSeenKey(r.id), String(Date.now())); } catch (e) { /* ok */ }
    var primary = wrap.querySelector(".vs-btn");
    if (primary) primary.focus({ preventScroll: true });
    announce("Invitación al sorteo gratis: " + (r.title || "Sorteo VREK"));
  }
  function closeModal() {
    var wrap = document.querySelector(".vs-modal-wrap");
    if (wrap) wrap.remove();
    S.modalFor = "";
    if (S._modalReturnFocus && S._modalReturnFocus.focus) {
      try { S._modalReturnFocus.focus({ preventScroll: true }); } catch (e) { /* ok */ }
    }
    S._modalReturnFocus = null;
  }

  /* ------------------------------------------------------------------ */
  /* Página /app/sorteos                                                 */
  /* ------------------------------------------------------------------ */
  function phaseBadge(ph) {
    var map = {
      upcoming: ["Próximamente", ""], open: ["Cupos abiertos", ""],
      closed: ["Cupos cerrados", ""], countdown: ["A punto de empezar", "live"],
      live: ["En vivo", "live"], finished: ["Sorteo terminado", ""],
      cancelled: ["Sorteo cancelado", ""]
    };
    var m = map[ph] || ["Sorteo", ""];
    return '<span class="vs-badge ' + m[1] + '">' +
      icon(ph === "live" || ph === "countdown" ? "live" : "ticket", 14) + " " + m[0] + "</span>";
  }
  function benefitsHTML(tier) {
    var list = BENEFITS[tierKey(tier)] || [];
    if (!list.length) return "";
    return '<ul class="vs-benefits">' + list.map(function (b) {
      return "<li>" + icon("check", 15) + "<span>" + esc(b) + "</span></li>";
    }).join("") + "</ul>";
  }
  function prizesHTML(r) {
    if (!arr(r.prizes).length) return "";
    return '<section class="vs-sec"><h2>Premios</h2>' +
      '<p class="vs-sub">Membresías VREK para los ganadores, con todos sus beneficios incluidos.</p>' +
      '<div class="vs-prizes">' + arr(r.prizes).map(function (p) {
        var k = tierKey(p.tier), meta = TIER_META[k];
        var d = durationText(p.duration_days);
        var count = num(p.winners_count);
        return '<article class="vs-prize">' +
          (meta ? '<img class="vs-prize-img" src="' + meta.img + '" alt="" loading="lazy" decoding="async">' : "") +
          '<div class="vs-prize-body">' +
            '<span class="vs-tier ' + (meta ? meta.cls : "plus") + '">' +
              icon(k === "pro" ? "crown" : "sparkles", 13) + " " + esc(tierName(p.tier)) + "</span>" +
            "<h3>" + esc(prizeTitle(p)) + "</h3>" +
            '<div class="vs-prize-meta">' + (count > 1 ? count + " ganadores" : "1 ganador") +
              (d ? " · " + esc(d) : "") + "</div>" +
            (p.description ? '<p class="vs-prize-desc">' + esc(p.description) + "</p>" : "") +
            benefitsHTML(p.tier) +
          "</div></article>";
      }).join("") + "</div></section>";
  }
  function defaultRules() {
    return "<ul>" +
      "<li>Participar es gratis: solo necesitas tu cuenta VREK, sin membresía previa.</li>" +
      "<li>Una participación por cuenta.</li>" +
      "<li>Las cuentas de administración no participan.</li>" +
      "<li>Si ganaste en alguno de los últimos 3 sorteos, esta vez dejas paso a otros.</li>" +
      "<li>El perfil Niños no participa en sorteos.</li>" +
      "<li>Los ganadores se revelan en vivo en esta página, con su correo medio censurado.</li>" +
      "</ul>";
  }
  function factsHTML(r, ph) {
    var rows = [];
    var opens = parseTime(r.opens_at), closes = parseTime(r.closes_at),
        starts = parseTime(r.starts_at), drawn = parseTime(r.drawn_at);
    if (opens) rows.push(["Cupos abren", fmtDate(opens)]);
    if (closes) rows.push(["Cupos cierran", fmtDate(closes)]);
    if (starts) rows.push(["Sorteo en vivo", fmtDate(starts)]);
    if (drawn && ph === "finished") rows.push(["Sorteado el", fmtDate(drawn)]);
    rows.push(["Apuntados", '<span data-vs-entry-count>' + r.entry_count + "</span>" +
      (r.max_entries ? " de " + r.max_entries : "")]);
    if (r.max_entries) rows.push(["Cupos", r.max_entries + " en total"]);
    var exp = expectedWinners(r);
    if (exp) rows.push(["Ganadores", exp === 1 ? "1 ganador" : exp + " ganadores"]);
    rows.push(["Costo", "Gratis"]);
    return '<div class="vs-facts">' + rows.map(function (row) {
      return "<div><span>" + esc(row[0]) + "</span><b>" + row[1] + "</b></div>";
    }).join("") + "</div>";
  }
  function ctaHTML(r, ph) {
    var user = sessionUser();
    var st = myStatus(r);
    var draft = isDraft(r);
    var out = "";
    if (ph === "cancelled") {
      out = '<span class="vs-status neutral">' + icon("x", 18) + "Este sorteo fue cancelado</span>";
    } else if (st === "winner") {
      out = '<span class="vs-status gold">' + icon("trophy", 18) + "¡Ganaste este sorteo!</span>";
    } else if (st === "finalist" && (ph === "live" || ph === "countdown" || ph === "closed")) {
      out = '<span class="vs-status gold">' + icon("sparkles", 18) + "¡Estás entre los finalistas!</span>";
    } else if (st === "entered" || st === "finalist") {
      out = '<span class="vs-status">' + icon("check", 18) + "Ya estás apuntado. ¡Suerte!</span>";
      if ((ph === "open" || ph === "closed") && !draft) {
        out += '<button type="button" class="vs-btn-ghost danger" data-vs-action="leave">Desapuntarme</button>';
      }
    } else if (draft) {
      out = '<span class="vs-status neutral">' + icon("shield", 18) +
        "<span><b>Vista previa privada</b> · aún no se puede participar</span></span>";
    } else if (ph === "open") {
      if (isFull(r)) {
        out = '<span class="vs-status neutral">' + icon("users", 18) +
          "Cupos llenos. Vuelve para verlo en vivo</span>";
      } else if (!user) {
        out = '<a class="vs-btn" href="/cuenta/registro">' + icon("gift", 19) + "Crear cuenta gratis</a>" +
              '<a class="vs-btn-ghost" href="/cuenta">Iniciar sesión</a>';
      } else {
        out = '<button type="button" class="vs-btn" data-vs-action="enter">' +
          icon("ticket", 19) + "Apuntarme gratis</button>";
      }
    } else if (ph === "upcoming") {
      if (!user) {
        out = '<a class="vs-btn" href="/cuenta/registro">' + icon("gift", 19) + "Crear cuenta gratis</a>" +
              '<a class="vs-btn-ghost" href="/cuenta">Iniciar sesión</a>';
      } else {
        out = '<span class="vs-status neutral">' + icon("clock", 18) +
          "Los cupos aún no abren. Vuelve cuando abran</span>";
      }
    } else if (ph === "closed" || ph === "countdown") {
      out = '<span class="vs-status neutral">' + icon("clock", 18) +
        (st === "left" ? "Te desapuntaste de este sorteo" : "Cupos cerrados: quédate a verlo en vivo") + "</span>";
    } else if (ph === "live") {
      out = '<span class="vs-status neutral">' + icon("live", 18) + "Sorteando en vivo ahora</span>";
    } else if (ph === "finished") {
      out = st
        ? '<span class="vs-status neutral">' + icon("heart" in ICONS ? "heart" : "sparkles", 18) +
          "Esta vez no tocó. Gracias por participar</span>"
        : '<span class="vs-status neutral">' + icon("trophy", 18) + "Ya tenemos ganadores</span>";
    }
    return '<div class="vs-cta-row">' + out + "</div>" +
      '<div class="vs-msg err" data-vs-page-error role="alert"></div>' +
      '<div class="vs-msg ok" data-vs-page-ok role="status"></div>';
  }
  function progressHTML(r) {
    if (!r.max_entries) return "";
    var pct = Math.min(100, Math.round((r.entry_count / r.max_entries) * 100));
    var left = Math.max(0, r.max_entries - r.entry_count);
    return '<div class="vs-progress"><div class="vs-progress-track">' +
      '<div class="vs-progress-fill" data-vs-progress style="width:' + pct + '%"></div></div>' +
      "<p>" + (left > 0
        ? 'Quedan <b data-vs-remaining>' + left + "</b> cupos de " + r.max_entries
        : "Cupos llenos (" + r.max_entries + " de " + r.max_entries + ")") + "</p></div>";
  }
  function winnerCardHTML(r, w, i) {
    var tier = w.tier, d = durationText(w.duration_days);
    var title = w.prize_title || prizeTitle({ tier: tier, duration_days: w.duration_days, title: w.title });
    return '<article class="vs-winner">' +
      '<div class="vs-w-rank">' + icon("trophy", 14) + " Ganador" +
        (w.rank ? " · puesto " + esc(w.rank) : "") + "</div>" +
      '<div class="vs-w-email">' + esc(w.email_masked || "Ganador VREK") + "</div>" +
      '<div class="vs-w-prize">' + esc(title) + (d && title.indexOf(d) < 0 ? " · " + esc(d) : "") + "</div>" +
      benefitsHTML(tier) +
      "</article>";
  }
  function myWinHTML(r) {
    var me = r.my_entry || {};
    var tier = me.tier || me.prize_tier || "";
    var d = durationText(me.duration_days);
    var title = me.prize_title || (tier ? prizeTitle({ tier: tier, duration_days: me.duration_days }) : "");
    var added = me.duration_days
      ? "Se te agregaron <b>" + esc(me.duration_days) + " días</b> a tu membresía" +
        (me.previous_tier ? " (tenías " + esc(tierName(me.previous_tier)) + ")" : "") +
        (me.resulting_tier ? ". Ahora tienes <b>" + esc(tierName(me.resulting_tier)) + "</b>" : "") +
        (me.activated_until
          ? " hasta el <b>" + esc(new Date(me.activated_until).toLocaleDateString("es-DO", { day: "numeric", month: "long", year: "numeric" })) + "</b>."
          : " sin fecha de vencimiento.")
      : "";
    return '<div class="vs-mine gold" role="status"><b>¡Ganaste, felicidades!</b><br>' +
      (title
        ? "Tu premio: <b>" + esc(title) + "</b>" + (d && title.indexOf(d) < 0 ? " por " + esc(d) : "") + ". "
        : "") +
      (added || "Tu premio queda activado en tu cuenta VREK.") +
      (tier ? benefitsHTML(me.resulting_tier || tier) : "") + "</div>";
  }
  function stageHTML(r, ph) {
    if (ph === "countdown") {
      var t = countdownTarget();
      return '<section class="vs-stage" aria-label="Cuenta regresiva del sorteo">' +
        '<div class="vs-stage-label">El sorteo empieza en</div>' +
        '<div class="vs-big-cd" data-vs-cd="' + (t ? t.at : "") + '" data-vs-cd-format="full">' +
          esc(t ? fullLeft(t.at - serverNow()) : "") + "</div>" +
        '<p class="vs-stage-sub">Cupos cerrados con <b data-vs-entry-count>' + r.entry_count +
          "</b> participantes. Quédate aquí: la ruleta gira en vivo en cuanto llegue a cero.</p>" +
        finalistsHTML(r, ph) + "</section>";
    }
    if (ph === "live" || ph === "finished") {
      var rev = revealedWinners(r);
      var exp = expectedWinners(r) || Math.max(rev.length, arr(r.winners).length);
      var pending = Math.max(0, exp - rev.length);
      var st = myStatus(r);
      var head = ph === "live"
        ? '<div class="vs-stage-label">' + icon("live", 15) + " En vivo · girando la ruleta</div>"
        : '<div class="vs-stage-label">' + icon("trophy", 15) + " Ganadores del sorteo</div>";
      var roulette = "";
      if (ph === "live") {
        var names = arr(r.finalists).map(function (f) { return f.email_masked; }).filter(Boolean);
        roulette = '<div class="vs-roulette" aria-hidden="true">' +
          '<div class="vs-roulette-name" data-vs-roulette>' +
            esc(names.length ? names[0] : "Sorteando entre " + r.entry_count + " participantes…") +
          "</div></div>" +
          (names.length > 2
            ? '<div class="vs-marquee" aria-hidden="true"><div class="vs-marquee-track">' +
              names.concat(names).map(function (n) {
                return '<span class="vs-fin">' + esc(n) + "</span>";
              }).join("") + "</div></div>"
            : "");
      }
      var winners = "";
      if (rev.length || pending) {
        var shownPending = Math.min(pending, 3);
        var extraPending = pending - shownPending;
        winners = '<div class="vs-winners">' +
          rev.map(function (w, i) { return winnerCardHTML(r, w, i); }).join("") +
          Array.from({ length: shownPending }).map(function () {
            var nt = countdownTarget();
            return '<article class="vs-winner pending"><div>' + icon("sparkles", 30) +
              "<p><b>Premio por revelar…</b>" +
              (nt && ph === "live"
                ? '<br>En <span data-vs-cd="' + nt.at + '">' +
                  esc(compactLeft(nt.at - serverNow())) + "</span>"
                : "") + "</p></div></article>";
          }).join("") +
          (extraPending > 0
            ? '<article class="vs-winner pending"><div>' + icon("gift", 30) +
              "<p><b>+" + extraPending + " premios más</b><br>por revelar en vivo</p></div></article>"
            : "") +
          "</div>";
      }
      var mine = "";
      if (st === "winner") mine = myWinHTML(r);
      else if (ph === "finished" && (st === "entered" || st === "finalist" || st === "left")) {
        mine = '<div class="vs-mine" role="status"><b>Esta vez no tocó.</b><br>' +
          "Gracias por participar. En el próximo sorteo la suerte puede girar para ti.</div>";
      } else if (ph === "live" && st === "finalist") {
        mine = '<div class="vs-mine gold" role="status"><b>¡Estás entre los finalistas!</b><br>' +
          "La ruleta está girando. Si sales ganador, tu premio se activa en tu cuenta.</div>";
      } else if (ph === "live" && st === "entered") {
        mine = '<div class="vs-mine" role="status"><b>Estás participando.</b><br>' +
          "Mira la revelación en vivo: los ganadores aparecen aquí en cuanto salgan.</div>";
      }
      return '<section class="vs-stage" aria-label="' +
        (ph === "live" ? "Sorteo en vivo" : "Ganadores del sorteo") + '">' + head + roulette +
        (ph === "live" && !rev.length
          ? '<p class="vs-stage-sub">Revelando ganadores uno a uno, con su correo medio censurado.</p>' : "") +
        winners + mine + finalistsHTML(r, ph) + "</section>";
    }
    return "";
  }
  function finalistsHTML(r, ph) {
    var fins = arr(r.finalists);
    if (!fins.length) return "";
    var wonMasked = {};
    revealedWinners(r).forEach(function (w) { if (w.email_masked) wonMasked[w.email_masked] = true; });
    return '<div class="vs-finalists" aria-label="Finalistas">' + fins.map(function (f) {
      var won = !!wonMasked[f.email_masked];
      var cls = won ? " won" : (ph === "finished" ? " out" : "");
      return '<span class="vs-fin' + cls + '">' +
        (f.rank ? '<span class="vs-rank">#' + esc(f.rank) + "</span>" : "") +
        esc(f.email_masked || "Finalista") + (won ? " " + icon("trophy", 14) : "") + "</span>";
    }).join("") + "</div>";
  }
  function historyHTML(excludeId) {
    var items = history().filter(function (h) {
      return h && String(h.id || "") !== String(excludeId || "");
    });
    if (!items.length) return "";
    return '<section class="vs-sec"><h2>Sorteos anteriores</h2>' +
      '<p class="vs-sub">Ganadores de sorteos pasados, con su correo medio censurado.</p>' +
      '<div class="vs-history">' + items.map(function (h) {
        var date = parseTime(h.drawn_at) || parseTime(h.finished_at) ||
                   parseTime(h.starts_at) || parseTime(h.closes_at);
        var winners = arr(h.winners);
        if (!winners.length && h.email_masked) winners = [h];
        return '<article class="vs-hist"><div class="vs-hist-head"><b>' +
          esc(h.title || h.raffle_title || "Sorteo VREK") + "</b>" +
          (date ? "<span>" + esc(fmtDateShort(date)) + "</span>" : "") + "</div>" +
          (winners.length
            ? '<div class="vs-hist-winners">' + winners.map(function (w) {
                var d = durationText(w.duration_days);
                var title = w.prize_title ||
                  prizeTitle({ tier: w.tier, duration_days: w.duration_days, title: w.title });
                return '<span class="vs-fin won">' + icon("trophy", 14) + " " +
                  esc(w.email_masked || "Ganador VREK") + " · " + esc(title) +
                  (d && title.indexOf(d) < 0 ? " (" + esc(d) + ")" : "") + "</span>";
              }).join("") + "</div>"
            : '<p class="vs-rules" style="margin:10px 0 0">Sin ganadores registrados.</p>') +
          "</article>";
      }).join("") + "</div></section>";
  }
  function emptyHTML() {
    var preview = previewId();
    return '<div class="vs-page"><div class="vs-empty">' +
      '<span class="vs-empty-ico">' + icon("ticket", 40) + "</span>" +
      "<h1>" + (preview ? "Vista previa no disponible" : "No hay sorteos por ahora") + "</h1>" +
      "<p>" + (preview
        ? "Este enlace de vista previa no está disponible para tu cuenta."
        : "Cuando haya un sorteo gratis en VREK, aparecerá aquí y verás la pastilla " +
          "brillando arriba. Participar siempre es gratis, solo con tu cuenta.") + "</p>" +
      '<div class="vs-cta-row" style="justify-content:center">' +
        '<a class="vs-btn" href="/app">Volver a Inicio</a></div>' +
      "</div>" + historyHTML(null) +
      '<p class="vs-foot">Sorteos VREK · Gratis, sin membresía previa.</p></div>';
  }
  function titleHTML(title) {
    var parts = String(title || "").split(/\s+[—–-]\s+/);
    if (parts.length === 2 && parts[0] && parts[1]) {
      return '<span class="vs-title-a">' + esc(parts[0]) + '</span>' +
        '<span class="vs-title-b">' + esc(parts[1]) + "</span>";
    }
    return esc(title);
  }
  function pageHTML() {
    if (isKids()) {
      return '<div class="vs-page"><div class="vs-empty">' +
        '<span class="vs-empty-ico">' + icon("shield", 40) + "</span>" +
        "<h1>Esto es solo para adultos</h1>" +
        "<p>En el perfil Niños no hay sorteos. Aquí solo están las películas y series para niños.</p>" +
        '<div class="vs-cta-row" style="justify-content:center">' +
        '<a class="vs-btn" href="/app">Volver a Inicio</a></div></div></div>';
    }
    if (!S.data && !S.error) {
      return '<div class="vs-page"><div class="vs-loading" role="status">' +
        icon("ticket", 34) + "<p>Cargando el sorteo…</p></div></div>";
    }
    if (!S.data && S.error) {
      return '<div class="vs-page"><div class="vs-empty">' +
        '<span class="vs-empty-ico">' + icon("ticket", 40) + "</span>" +
        "<h1>No pudimos cargar el sorteo</h1>" +
        "<p>Algo falló al conectar. Revisa tu internet y prueba otra vez.</p>" +
        '<div class="vs-cta-row" style="justify-content:center">' +
        '<button type="button" class="vs-btn" data-vs-action="retry">Reintentar</button>' +
        '<a class="vs-btn-ghost" href="/app">Volver a Inicio</a></div></div></div>';
    }
    var r = raffle();
    if (!r) return emptyHTML();
    var ph = phase();
    var img = safeImg(r.image_url);
    var t = countdownTarget();
    var closes = parseTime(r.closes_at), starts = parseTime(r.starts_at);
    var meta = "";
    if (ph === "live") {
      meta += '<span class="vs-chip">' + icon("live", 16) + " Sorteando ahora</span>";
    } else if (t) {
      meta += '<span class="vs-chip">' + icon("clock", 16) + " " + esc(t.label) +
        ' <b data-vs-cd="' + t.at + '">' + esc(compactLeft(t.at - serverNow())) + "</b></span>";
    }
    meta += '<span class="vs-chip">' + icon("users", 16) +
      ' <b data-vs-entry-count>' + r.entry_count + "</b> apuntados" +
      (r.max_entries ? " de " + r.max_entries : "") + "</span>";
    if (closes && (ph === "open" || ph === "upcoming")) {
      meta += '<span class="vs-chip">' + icon("calendar", 16) + " Cierra el " +
        esc(fmtDateShort(closes)) + "</span>";
    }
    if (starts && ph !== "live" && ph !== "finished") {
      meta += '<span class="vs-chip">' + icon("sparkles", 16) + " En vivo el " +
        esc(fmtDateShort(starts)) + "</span>";
    }

    var winnersTotal = expectedWinners(r) || 0;
    var panelCd = ph === "live"
      ? '<div class="vs-panel-cd">EN VIVO</div>'
      : (t ? '<div class="vs-panel-cd" data-vs-cd="' + t.at + '" data-vs-cd-format="full">' +
          esc(fullLeft(t.at - serverNow())) + "</div>"
        : '<div class="vs-panel-cd">' + esc(ph === "finished" ? "Finalizado" : "Pronto") + "</div>");
    var panelDates = "";
    if (closes && (ph === "open" || ph === "upcoming")) {
      panelDates += "<div><span>Cupos cierran</span><b>" + esc(fmtDateShort(closes)) + "</b></div>";
    }
    if (starts && ph !== "finished") {
      panelDates += "<div><span>Sorteo en vivo</span><b>" + esc(fmtDateShort(starts)) + "</b></div>";
    }
    var panel = '<aside class="vs-hero-panel" aria-label="Resumen del sorteo">' +
      '<div class="vs-panel-label">' + esc(ph === "live" ? "Sorteando ahora" :
        t ? t.label : "Sorteo VREK") + "</div>" + panelCd +
      '<div class="vs-panel-stats">' +
        '<div><b data-vs-entry-count>' + r.entry_count + "</b><span>Apuntados</span></div>" +
        "<div><b>" + winnersTotal + "</b><span>" + (winnersTotal === 1 ? "Ganador" : "Ganadores") + "</span></div>" +
      "</div>" +
      (panelDates ? '<div class="vs-panel-dates">' + panelDates + "</div>" : "") +
      "</aside>";
    return '<div class="vs-page">' +
      '<section class="vs-hero">' +
        (img ? '<img class="vs-hero-img" src="' + esc(img) + '" alt="" decoding="async">' : "") +
        '<div class="vs-hero-grid"><div class="vs-hero-main">' +
        '<div class="vs-badges">' + phaseBadge(ph) +
          '<span class="vs-badge free">' + icon("gift", 14) + " Gratis</span>" +
          (previewId() ? '<span class="vs-badge draft">' + icon("shield", 14) +
            " Borrador / Privado</span>" : "") +
        "</div>" +
        "<h1>" + titleHTML(r.title || "Sorteo VREK") + "</h1>" +
        (r.description ? '<p class="vs-desc">' + esc(r.description) + "</p>" : "") +
        ctaHTML(r, ph) + ((ph === "open" || ph === "upcoming") && !isDraft(r) ? progressHTML(r) : "") +
        "</div>" + panel + "</div>" +
      "</section>" +
      stageHTML(r, ph) +
      prizesHTML(r) +
      '<section class="vs-sec"><div class="vs-cols">' +
        '<div class="vs-card"><h3>' + icon("calendar", 19) + "Fechas y cupos</h3>" +
          factsHTML(r, ph) + "</div>" +
        '<div class="vs-card"><h3>' + icon("shield", 19) + "Reglas del sorteo</h3>" +
          '<div class="vs-rules">' + (r.rules ? esc(r.rules) : defaultRules()) + "</div></div>" +
      "</div></section>" +
      historyHTML(ph === "finished" ? r.id : null) +
      '<p class="vs-foot">Participar es gratis, sin membresía previa. ' +
      "Los ganadores se revelan en vivo en esta página.</p>" +
      "</div>";
  }
  function pageSignature() {
    var r = raffle();
    var slim = null;
    if (r) {
      slim = {};
      Object.keys(r).forEach(function (k) { if (k !== "entry_count") slim[k] = r[k]; });
    }
    return JSON.stringify({
      r: slim, h: history(), ph: phase(), rev: r ? revealedWinners(r).length : 0,
      u: S.userId, kids: isKids(), pv: previewId(),
      err: !S.data && !!S.error, loading: !S.data && !S.error
    });
  }
  function renderPage(el) {
    if (!el) return;
    injectCSS();
    var sig = pageSignature();
    if (el.getAttribute("data-vs-sig") === sig && el.querySelector(".vs-page")) {
      updateDynamicText();
      return;
    }
    var active = document.activeElement;
    var focusAction = active && el.contains(active)
      ? active.getAttribute("data-vs-action") : null;
    el.innerHTML = pageHTML();
    el.setAttribute("data-vs-sig", sig);
    el.setAttribute("data-vs-page-root", "1");
    if (focusAction) {
      var again = el.querySelector('[data-vs-action="' + focusAction + '"]');
      if (again && !again.disabled) again.focus({ preventScroll: true });
    }
    if (!S.data) fetchState();
  }
  function ensurePage() {
    if (!isSorteosRoute()) return;
    var root = document.getElementById("app-root");
    if (!root) return;
    var main = root.querySelector(".app-main");
    if (main) { renderPage(main); return; }
    /* El monolito aún no pintó el shell (o está en selector de perfiles):
       si ya hay una página nuestra, no pelear; si el root está vacío de
       shell tras un rato, pintar directo sobre #app-root. */
    if (root.querySelector("[data-vs-page-root]")) {
      renderPage(root.querySelector("[data-vs-page-root]"));
      return;
    }
    if (!S._pageWaitSince) S._pageWaitSince = Date.now();
    if (Date.now() - S._pageWaitSince > 2500 && !root.querySelector(".pick-wrap")) {
      renderPage(root);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Confeti sobrio                                                      */
  /* ------------------------------------------------------------------ */
  function confettiBurst() {
    if (REDUCED || document.hidden) return;
    var stage = document.querySelector(".vs-stage") || document.querySelector(".vs-hero");
    if (!stage) return;
    var colors = ["#e50914", "#ff5a1f", "#ff2e63", "#8b3dff", "#ffd60a", "#ffffff"];
    var box = document.createElement("div");
    box.className = "vs-confetti";
    box.setAttribute("aria-hidden", "true");
    var html = "";
    for (var i = 0; i < 56; i++) {
      html += '<i style="left:' + (Math.random() * 100) + "%;background:" +
        colors[i % colors.length] +
        ";--vs-x:" + Math.round((Math.random() - 0.5) * 260) + "px" +
        ";--vs-r:" + Math.round(360 + Math.random() * 540) + "deg" +
        ";--vs-d:" + (2.6 + Math.random() * 1.6).toFixed(2) + "s" +
        ";--vs-delay:" + (Math.random() * 0.45).toFixed(2) + 's"></i>';
    }
    box.innerHTML = html;
    stage.appendChild(box);
    setTimeout(function () { box.remove(); }, 5200);
  }

  /* ------------------------------------------------------------------ */
  /* Acciones: apuntarse / desapuntarse                                  */
  /* ------------------------------------------------------------------ */
  function friendlyError(e) {
    var m = String((e && e.message) || e || "");
    var s = m.toLowerCase();
    if (/admin|administrador|staff|equipo/.test(s)) {
      return "Las cuentas de administración no pueden participar en los sorteos. " +
        "Este sorteo es para la comunidad VREK.";
    }
    if (/recent|últimos|ultimos|cooldown|previous winner|ganaste|ya gan/.test(s)) {
      return "Ganaste en uno de los últimos 3 sorteos, así que esta vez toca dejarle " +
        "la suerte a otros. Podrás volver a participar en el próximo.";
    }
    if (/full|max|lleno|cupo/.test(s)) return "Ya se llenaron los cupos de este sorteo.";
    if (/closed|cerrad|ended|finished|termin/.test(s)) return "Los cupos de este sorteo ya cerraron.";
    if (/not open|upcoming|aún no|aun no|todavía no|todavia no|starts/.test(s)) {
      return "Los cupos todavía no abren. Vuelve cuando abran para apuntarte gratis.";
    }
    if (/already|ya estás|ya estas|duplicate/.test(s)) return "Ya estás apuntado en este sorteo. ¡Suerte!";
    if (/auth|login|session|sesión|sesion|jwt|token|permission|unauthorized/.test(s)) {
      return "Tu sesión venció. Inicia sesión otra vez para apuntarte.";
    }
    if (/kids|niños|ninos|child/.test(s)) return "El perfil Niños no puede participar en sorteos.";
    if (/not found|no existe|pgrst202|404/.test(s)) {
      return "Este sorteo ya no está disponible.";
    }
    if (/failed to fetch|network|abort|load failed/.test(s)) {
      return "No se pudo conectar. Revisa tu internet y prueba otra vez.";
    }
    return m && m.length < 220 ? m : "Algo salió mal. Prueba otra vez en un momento.";
  }
  function setMsg(scope, kind, text) {
    var sel = scope === "modal"
      ? (kind === "err" ? "[data-vs-modal-error]" : "[data-vs-modal-ok]")
      : (kind === "err" ? "[data-vs-page-error]" : "[data-vs-page-ok]");
    var el = document.querySelector(sel);
    if (el) {
      el.textContent = text || "";
      el.classList.toggle("show", !!text);
    }
    if (text) announce(text);
  }
  function setBusy(busy) {
    document.querySelectorAll('[data-vs-action="enter"],[data-vs-action="modal-enter"],[data-vs-action="leave"]')
      .forEach(function (b) {
        b.disabled = busy;
        if (busy) { b._vsLabel = b.innerHTML; b.textContent = "Un momento…"; }
        else if (b._vsLabel) { b.innerHTML = b._vsLabel; b._vsLabel = null; }
      });
  }
  function enter(scope) {
    var r = raffle();
    if (!r) return;
    if (!sessionUser()) { closeModal(); go("/cuenta/registro"); return; }
    if (isKids()) { setMsg(scope, "err", "El perfil Niños no puede participar en sorteos."); return; }
    setBusy(true);
    setMsg(scope, "err", "");
    rpc("raffle_enter", { p_id: r.id }).then(function () {
      setBusy(false);
      if (scope === "modal") {
        S.modalSuccess = String(r.id);
        setMsg("modal", "ok", "¡Ya estás apuntado! Mucha suerte. " +
          "El día del sorteo podrás verlo en vivo en la página del sorteo.");
        var wrap = document.querySelector(".vs-modal-wrap");
        var actions = wrap && wrap.querySelector(".vs-modal-actions");
        if (actions) {
          actions.innerHTML =
            '<a class="vs-btn" href="/app/sorteos" data-vs-action="modal-nav">' +
              icon("ticket", 19) + "Ver el sorteo</a>" +
            '<button type="button" class="vs-btn-ghost" data-vs-action="modal-close">Cerrar</button>';
        }
      } else {
        setMsg("page", "ok", "¡Ya estás apuntado! Mucha suerte.");
      }
      return fetchState();
    }).catch(function (e) {
      setBusy(false);
      setMsg(scope, "err", friendlyError(e));
      fetchState(); /* por si el estado cambió (cupos llenos, ya apuntado…) */
    });
  }
  function leave(btn) {
    var r = raffle();
    if (!r) return;
    if (Date.now() > S.leaveArmUntil) {
      S.leaveArmUntil = Date.now() + 4500;
      if (btn) {
        btn._vsLabel = btn.innerHTML;
        btn.textContent = "¿Seguro? Toca otra vez para desapuntarte";
        setTimeout(function () {
          if (btn.isConnected && btn._vsLabel) { btn.innerHTML = btn._vsLabel; btn._vsLabel = null; }
          S.leaveArmUntil = 0;
        }, 4600);
      }
      return;
    }
    S.leaveArmUntil = 0;
    setBusy(true);
    setMsg("page", "err", "");
    rpc("raffle_leave", { p_id: r.id }).then(function () {
      setBusy(false);
      setMsg("page", "ok", "Listo, ya no estás apuntado en este sorteo.");
      return fetchState();
    }).catch(function (e) {
      setBusy(false);
      setMsg("page", "err", friendlyError(e));
    });
  }

  /* ------------------------------------------------------------------ */
  /* Sincronización de UI + polling + reloj                              */
  /* ------------------------------------------------------------------ */
  function ensureBanner() {
    /* Banner de Inicio retirado por orden de Frailin (29/12/2026):
       nunca se crea; si quedó uno de caché, se quita. */
    document.querySelectorAll(".vs-banner").forEach(function (b) { b.remove(); });
  }
  function applyUI() {
    injectCSS();
    if (S.modalFor || document.querySelector(".vs-modal-wrap")) closeModal();
    ensurePill();
    ensureBanner();
    ensureHomeCard();
    ensurePage();
    updateDynamicText();
    var r = raffle(), ph = phase();
    if (r && ph && ph !== S.lastPhase) {
      var first = !S.lastPhase;
      S.lastPhase = ph;
      if (!first && ph === "countdown") announce("El sorteo está a punto de empezar.");
      if (!first && ph === "live") announce("¡El sorteo empezó en vivo!");
      if (!first && ph === "finished") announce("El sorteo terminó. Ya están los ganadores.");
    }
    if (r) {
      var rev = revealedWinners(r).length;
      if (S.lastRevealed >= 0 && rev > S.lastRevealed && isSorteosRoute()) {
        var w = revealedWinners(r)[rev - 1];
        if (w) announce("Ganador revelado: " + (w.email_masked || "") + ". " +
          (w.prize_title || tierName(w.tier)));
        var key = r.id + ":" + rev;
        if (S.burstKey !== key) { S.burstKey = key; confettiBurst(); }
      }
      S.lastRevealed = rev;
    } else {
      S.lastPhase = "";
      S.lastRevealed = -1;
    }
  }
  function updateDynamicText() {
    var now = serverNow();
    document.querySelectorAll("[data-vs-cd]").forEach(function (el) {
      var at = num(el.getAttribute("data-vs-cd"));
      if (!at) return;
      var txt = el.getAttribute("data-vs-cd-format") === "full"
        ? fullLeft(at - now) : compactLeft(at - now);
      if (el.textContent !== txt) el.textContent = txt;
    });
    var r = raffle();
    if (r) {
      document.querySelectorAll("[data-vs-entry-count]").forEach(function (el) {
        if (el.textContent !== String(r.entry_count)) el.textContent = r.entry_count;
      });
      var fill = document.querySelector("[data-vs-progress]");
      if (fill && r.max_entries) {
        fill.style.width = Math.min(100, Math.round((r.entry_count / r.max_entries) * 100)) + "%";
      }
      var rem = document.querySelector("[data-vs-remaining]");
      if (rem && r.max_entries) rem.textContent = Math.max(0, r.max_entries - r.entry_count);
    }
    ensurePill();
    ensureHomeCard();
  }
  function pollDelay() {
    var ph = phase();
    if (S.error && !S.data) return Math.min(60000, 15000 * Math.pow(2, Math.min(S.fails, 2)));
    if (ph === "countdown" || ph === "live" || isSorteosRoute()) return 5000;
    return 30000;
  }
  function schedulePoll() {
    clearTimeout(S.pollTimer);
    if (document.hidden) return; /* pestaña oculta: pausa total */
    S.pollTimer = setTimeout(function () {
      if (document.hidden) return;
      if (isKids() && !isSorteosRoute()) { schedulePoll(); return; }
      fetchState();
    }, pollDelay());
  }
  function tick() {
    if (document.hidden) return;
    /* Cambio de sesión en la misma pestaña (login/logout del monolito) */
    var u = sessionUser();
    var uid = u ? String(u.id || "") : "";
    if (uid !== S.userId && S.data) { S.userId = uid; fetchState(); return; }
    var ph = phase();
    if (raffle() && ph !== S.lastPhase) {
      /* Transición por reloj (cierre, countdown, en vivo): refrescar ya */
      var key = raffle().id + ":" + ph;
      applyUI();
      if (S.transitionRefreshed !== key) {
        S.transitionRefreshed = key;
        fetchState();
      }
      return;
    }
    var r = raffle();
    if (r && revealedWinners(r).length !== S.lastRevealed && S.lastRevealed >= 0) {
      applyUI(); /* revelación escalonada según reveal_at, sin esperar al poll */
      return;
    }
    updateDynamicText();
    if (isSorteosRoute()) ensurePage();
  }
  /* Ruleta: nombres de finalistas girando en el escenario en vivo */
  function rouletteTick() {
    if (REDUCED || document.hidden || !isSorteosRoute() || phase() !== "live") return;
    var el = document.querySelector("[data-vs-roulette]");
    var r = raffle();
    if (!el || !r) return;
    var names = arr(r.finalists).map(function (f) { return f.email_masked; }).filter(Boolean);
    if (names.length < 2) return;
    var next = names[Math.floor(Math.random() * names.length)];
    if (next === el.textContent) next = names[(names.indexOf(next) + 1) % names.length];
    el.textContent = next;
    el.classList.remove("tick");
    void el.offsetWidth;
    el.classList.add("tick");
  }

  /* ------------------------------------------------------------------ */
  /* Eventos globales                                                    */
  /* ------------------------------------------------------------------ */
  document.addEventListener("click", function (e) {
    var pill = e.target.closest && e.target.closest(".vs-pill,.vs-home-cta");
    if (pill) {
      e.preventDefault();
      e.stopPropagation();
      go("/app/sorteos");
      return;
    }
    var el = e.target.closest && e.target.closest("[data-vs-action]");
    if (el) {
      var action = el.getAttribute("data-vs-action");
      if (action === "modal-close") { e.preventDefault(); closeModal(); return; }
      if (action === "modal-nav") { closeModal(); return; } /* el monolito navega el <a> */
      if (action === "modal-enter") { e.preventDefault(); enter("modal"); return; }
      if (action === "enter") { e.preventDefault(); enter("page"); return; }
      if (action === "leave") { e.preventDefault(); leave(el); return; }
      if (action === "retry") { e.preventDefault(); S.error = null; applyUI(); fetchState(); return; }
    }
    if (e.target.classList && e.target.classList.contains("vs-modal-wrap")) closeModal();
  }, true);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && S.modalFor) closeModal();
    if (e.key === "Tab" && S.modalFor) {
      var wrap = document.querySelector(".vs-modal-wrap");
      if (!wrap) return;
      var focusables = wrap.querySelectorAll("a[href],button:not([disabled])");
      if (!focusables.length) return;
      var first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      clearTimeout(S.pollTimer);
    } else {
      fetchState(); /* al volver: estado fresco y se reprograma el poll */
    }
  });
  window.addEventListener("popstate", function () {
    S._pageWaitSince = 0;
    if (S.modalFor && !modalEligible()) closeModal();
    applyUI();
    fetchState(); /* preview/ruta pudo cambiar; también acelera el poll en /app/sorteos */
    maybeShowModal();
  });
  window.addEventListener("storage", function (e) {
    if (e.key === AUTH_STORAGE_KEY) fetchState();
  });

  var observerQueued = false;
  function onDomChange() {
    if (observerQueued) return;
    observerQueued = true;
    requestAnimationFrame(function () {
      observerQueued = false;
      if (isKids()) {
        if (S.modalFor) closeModal();
        document.querySelectorAll(".vs-pill,.vs-home-card").forEach(function (p) { p.remove(); });
      }
      if (S.modalFor || document.querySelector(".vs-modal-wrap")) closeModal();
      ensurePill();
      ensureHomeCard();
      ensurePage();
    });
  }

  function init() {
    injectCSS();
    liveRegion();
    new MutationObserver(onDomChange).observe(document.body, {
      childList: true, subtree: true,
      attributes: true, attributeFilter: ["class"]
    });
    setInterval(tick, 1000);
    setInterval(rouletteTick, 140);
    fetchState();
    applyUI();
  }

  window.VrekSorteos = {
    __loaded: true,
    renderPage: renderPage,
    refresh: function () { return fetchState(); }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
