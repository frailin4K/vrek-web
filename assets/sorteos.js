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
    transitionRefreshed: "",
    lastFetchAt: 0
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
    S.lastFetchAt = t0;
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
  function winnersText(r) {
    var n = expectedWinners(r);
    return n ? n + (n === 1 ? " ganador" : " ganadores") : "Premios para ganar";
  }
  function prizeSummary(r) {
    var parts = arr(r.prizes).map(function (p) {
      var tier = String(p.tier || "").toLowerCase();
      var name = tier === "pro" ? "Pro" : tier === "fan" ? "Fan" : "Plus";
      var d = durationText(p.duration_days);
      return (d ? d + " de " : "") + name;
    }).filter(Boolean);
    return parts.length ? parts.join(" o ") : "una membresía VREK+";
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
  /* Persona pública: @user grande y aparte; correo medio censurado debajo. */
  function personAt(p) {
    if (!p) return "";
    var u = String(p.username || "").replace(/^@+/, "").trim();
    return u ? "@" + u : String(p.email_masked || "Ganador VREK");
  }
  function personKey(p) {
    return String((p && (p.username || p.email_masked)) || "");
  }
  function wheelEntries(r) {
    var people = arr(r.finalists).slice();
    arr(r.winners).forEach(function (w) {
      if (!people.some(function (f) { return personKey(f) === personKey(w); })) people.push(w);
    });
    return people.map(function (f) {
      return { id: personKey(f), label: personAt(f), sub: f.email_masked || "" };
    });
  }
  function prizeSlots(r) {
    var slots = [];
    arr(r.prizes).forEach(function (p) {
      for (var i = 0; i < Math.max(1, num(p.winners_count, 1)); i++) slots.push(p);
    });
    return slots;
  }
  function slotPrizeTitle(r, idx) {
    var slots = prizeSlots(r);
    var p = slots[Math.min(idx, slots.length - 1)];
    return p ? prizeTitle(p) : "Premio VREK";
  }
  /* Presentación de la ruleta: el ganador viene decidido del servidor;
     aquí solo se gira y se aterriza exacto en él, uno a uno. */
  var P = { key: "", ctrl: null, entriesKey: "", shown: 0, queue: [],
            busy: false, suspenseFor: -1, init: false };
  function visibleWinners(r) {
    var rev = revealedWinners(r);
    if (!P.init || P.key !== String(r.id)) return rev;
    return rev.slice(0, Math.min(P.shown, rev.length));
  }
  function syncPresentation(r, ph) {
    if (!r) return;
    var rev = revealedWinners(r);
    if (P.key !== String(r.id) || !P.init) {
      P.key = String(r.id); P.init = true; P.queue = []; P.busy = false;
      P.suspenseFor = -1;
      var now = serverNow();
      if (ph === "live" || ph === "finished") {
        P.shown = rev.filter(function (w, i) {
          var t = revealAtOf(r, w, i);
          return t && t < now - 25000;
        }).length;
        P.queue = rev.slice(P.shown);
      } else {
        P.shown = 0;
      }
      return;
    }
    var accounted = P.shown + P.queue.length + (P.busy ? 1 : 0);
    if (rev.length > accounted) P.queue = P.queue.concat(rev.slice(accounted));
  }
  function nextRevealEstimate(r) {
    var exp = expectedWinners(r) || 0;
    var rev = revealedWinners(r).length;
    var drawn = parseTime(r.drawn_at);
    if (!drawn || !exp || rev >= exp) return null;
    var step = exp > 1 ? (num(r.reveal_seconds) * 1000) / exp : 0;
    return drawn + rev * step;
  }
  function processPresentation() {
    var r = raffle();
    if (!r || !P.ctrl || P.busy || isKids()) return;
    var ph = phase();
    if (P.queue.length) {
      var w = P.queue.shift();
      var slot = P.shown;
      P.busy = true; P.suspenseFor = -1;
      P.ctrl.setEntries(wheelEntries(r));
      P.ctrl.setPrize(slotPrizeTitle(r, slot));
      P.ctrl.setStatus("La ruleta está girando<span class=\"vs-dots\"><i></i><i></i><i></i></span>");
      P.ctrl.spinTo(personKey(w)).then(function () {
        P.busy = false;
        P.shown = Math.min(P.shown + 1, revealedWinners(r).length);
        P.ctrl.setStatus("¡Ganador revelado!");
        announce("Ganador revelado: " + personAt(w) + ". " +
          (w.prize_title || tierName(w.tier)));
        confettiBurst();
        applyUI();
      });
      return;
    }
    if (ph === "live") {
      var exp = expectedWinners(r) || 0;
      var rev = revealedWinners(r).length;
      if (exp && rev < exp) {
        var est = nextRevealEstimate(r);
        if ((est == null || est - serverNow() <= 14000) && P.suspenseFor !== rev) {
          P.suspenseFor = rev;
          P.ctrl.setEntries(wheelEntries(r));
          P.ctrl.setPrize(slotPrizeTitle(r, rev));
          P.ctrl.setStatus("Girando por este premio<span class=\"vs-dots\"><i></i><i></i><i></i></span>");
          P.ctrl.suspense();
        }
        return;
      }
    }
    if (ph === "finished" && P.shown >= revealedWinners(r).length && rev > 0) {
      var last = revealedWinners(r)[rev - 1];
      P.ctrl.setEntries(wheelEntries(r));
      P.ctrl.setPrize(slotPrizeTitle(r, rev - 1));
      P.ctrl.setStatus("¡Ganadores revelados!");
      P.ctrl.landStatic(personKey(last));
    }
  }
  function ensureWheel() {
    var slot = document.querySelector("[data-vs-wheel-slot]");
    var r = raffle();
    if (!slot || !r || !window.VrekRuleta) return;
    var ph = phase();
    var entries = wheelEntries(r);
    var eKey = JSON.stringify(entries);
    if (!P.ctrl || !slot.querySelector(".vrk")) {
      if (P.ctrl) P.ctrl.destroy();
      P.ctrl = window.VrekRuleta.mount(slot, {
        entries: entries,
        prizeLabel: slotPrizeTitle(r, Math.min(P.shown, Math.max(0, (expectedWinners(r) || 1) - 1))),
        statusText: ph === "countdown" ? "Los finalistas entran en cuanto empiece el sorteo."
          : ph === "closed" ? "Lista sellada. La ruleta gira en vivo a la hora del sorteo."
          : ph === "finished" ? "¡Ganadores revelados!" : "La ruleta está lista."
      });
      P.entriesKey = eKey;
      if (ph === "finished" && !P.queue.length && !P.busy) processPresentation();
    } else if (P.entriesKey !== eKey && !P.busy) {
      P.ctrl.setEntries(entries);
      P.entriesKey = eKey;
    }
    processPresentation();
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
    ".vs-home-card{position:absolute;z-index:4;right:clamp(24px,4.5vw,84px);bottom:clamp(14px,2.2vh,28px);",
    " width:min(500px,38vw);display:grid;grid-template-columns:168px minmax(0,1fr);gap:20px;align-items:center;",
    " padding:18px;border-radius:20px;color:#fff;border:1px solid rgba(255,255,255,.14);",
    " background:radial-gradient(420px 240px at 78% 0%,rgba(229,9,20,.28),transparent 62%),",
    " rgba(10,10,16,.82);",
    " box-shadow:0 28px 70px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.10);backdrop-filter:blur(16px) saturate(1.15);isolation:isolate;box-sizing:border-box}",
    "body.kids-mode .vs-home-card{display:none!important}",
    ".vs-home-card *{box-sizing:border-box}",
    ".vs-home-cover{width:168px;height:168px;border-radius:14px;object-fit:cover;display:block;background:#100914;box-shadow:0 16px 38px rgba(0,0,0,.42)}",
    ".vs-home-cover-fallback{display:grid;place-items:center;color:#ff8a80;",
    " background:linear-gradient(145deg,rgba(229,9,20,.35),rgba(20,20,26,.95))}",
    ".vs-home-copy{min-width:0}",
    ".vs-home-badge{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;",
    " background:rgba(92,5,16,.72);border:1px solid rgba(255,45,65,.72);color:#fff;",
    " box-shadow:0 0 18px rgba(229,9,20,.28),inset 0 1px 0 rgba(255,255,255,.12);",
    " font-size:10.5px;font-weight:900;letter-spacing:.07em;text-transform:uppercase}",
    ".vs-home-badge i{width:7px;height:7px;border-radius:50%;background:#ff2635;box-shadow:0 0 10px #ff2635;flex:none}",
    ".vs-home-copy h2{margin:11px 0 6px;font-size:27px;line-height:1.12;letter-spacing:-.028em;font-weight:900}",
    ".vs-home-copy h2 .vs-home-line{display:block}",
    ".vs-home-copy h2 .vs-home-brand{color:#ff2635}",
    ".vs-home-copy p{margin:0;color:rgba(255,255,255,.88);font-size:14.5px;line-height:1.4}",
    ".vs-home-copy p strong{color:#fff;font-weight:900}",
    ".vs-home-meta{display:flex;flex-wrap:wrap;align-items:center;gap:5px 9px;margin-top:9px;color:#f2f3f7;",
    " font-size:13px;font-weight:650;font-variant-numeric:tabular-nums}",
    ".vs-home-meta .vs-home-sep{color:rgba(255,255,255,.48);font-weight:400}",
    ".vs-home-meta b{font-weight:900}",
    ".vs-home-meta span{display:inline-flex;align-items:center;gap:6px}",
    ".vs-home-meta .vs-ico{color:#fff}",
    ".vs-home-cta{display:inline-flex;align-items:center;justify-content:center;gap:14px;margin-top:13px;padding:10px 19px;",
    " border-radius:999px;background:linear-gradient(100deg,#f10d1d,#e50914);color:#fff;text-decoration:none;font-size:14.5px;font-weight:850;",
    " box-shadow:0 10px 26px rgba(229,9,20,.38);transition:transform .16s ease,filter .16s ease}",
    ".vs-home-cta:hover{transform:translateY(-1px);filter:brightness(1.08)}",
    ".vs-home-cta:focus-visible{outline:2px solid #fff;outline-offset:2px}",
    "@media(max-width:1280px){.vs-home-card{width:min(460px,42vw);grid-template-columns:150px minmax(0,1fr);gap:17px;padding:16px}",
    " .vs-home-cover{width:150px;height:150px}.vs-home-copy h2{font-size:24px}.vs-home-copy p{font-size:13.5px}}",
    "@media(max-width:900px){.vs-home-card{top:92px;right:16px;left:16px;bottom:auto;width:auto;max-width:440px;margin-left:auto;",
    " grid-template-columns:84px minmax(0,1fr);gap:12px;padding:12px;border-radius:17px;align-items:start}",
    " .vs-home-cover{width:84px;height:84px;border-radius:12px}.vs-home-copy h2{font-size:19px;margin-top:7px}",
    " .vs-home-copy p{font-size:12.5px}.vs-home-meta{font-size:11.5px;margin-top:6px}",
    " .vs-home-cta{margin-top:8px;padding:8px 14px;font-size:13px}}",
    "@media(max-width:420px){.vs-home-card{grid-template-columns:72px minmax(0,1fr)}",
    " .vs-home-cover{width:72px;height:72px}.vs-home-badge{font-size:9.5px;padding:4px 8px}",
    " .vs-home-copy h2{font-size:17px}}",
    "@media(max-width:640px){.vs-pill{padding:7px 10px;font-size:11.5px;gap:5px;max-width:158px}.vs-pill .vs-pill-word{display:none}}",
    "@media(max-width:400px){.vs-pill{max-width:146px}}",
    ".vs-page a:focus-visible,.vs-modal a:focus-visible,.vs-page button:focus-visible{outline:2px solid #fff;outline-offset:2px}",

    /* Página */
    ".vs-page{max-width:1520px;margin:0 auto;padding:104px clamp(18px,4vw,44px) 40px;color:#f4f5f7;",
    " font-family:inherit;box-sizing:border-box}",
    ".vs-page *,.vs-modal *{box-sizing:border-box}",
    /* #view-app section{padding:0} de la app ganaba por especificidad: el hero va con selector fuerte */
    "#view-app .vs-page .vs-hero,.vs-page .vs-hero{position:relative;border-radius:26px;overflow:hidden;isolation:isolate;",
    " background:#0b0b0f;border:1px solid #23232b;padding:0}",
    ".vs-hero-bg{position:absolute;inset:0;z-index:-2}",
    ".vs-hero-bg img{width:100%;height:100%;object-fit:cover;object-position:82% 30%;display:block;filter:brightness(.4) saturate(.95)}",
    ".vs-hero-shade{position:absolute;inset:0;z-index:-1;background:",
    " linear-gradient(90deg,rgba(7,7,10,.97) 0%,rgba(7,7,10,.94) 42%,rgba(7,7,10,.86) 72%,rgba(7,7,10,.8) 100%),",
    " linear-gradient(0deg,rgba(7,7,10,.94) 0%,rgba(7,7,10,.45) 48%,rgba(7,7,10,.55) 100%)}",
    ".vs-hero-grid{display:grid;grid-template-columns:minmax(0,1.12fr) minmax(320px,.88fr);",
    " gap:clamp(30px,3.4vw,54px);align-items:center;position:relative;",
    " padding:clamp(46px,4vw,62px) clamp(38px,4vw,60px) clamp(40px,3.4vw,52px);min-height:500px}",
    ".vs-hero-main{min-width:0;display:flex;flex-direction:column;justify-content:center}",
    ".vs-hero-side{min-width:0;display:flex;flex-direction:column;justify-content:center}",
    ".vs-hero-panel{background:rgba(10,10,15,.78);border:1px solid rgba(255,255,255,.14);",
    " border-radius:24px;padding:28px 30px 26px;display:flex;flex-direction:column;",
    " box-shadow:0 24px 60px rgba(0,0,0,.45)}",
    ".vs-hero-panel .vs-panel-label{font-size:12px;font-weight:900;letter-spacing:.2em;",
    " text-transform:uppercase;color:#ff8a80;text-shadow:0 2px 14px rgba(0,0,0,.8)}",
    ".vs-hero-panel .vs-panel-cd{margin:6px 0 4px;font-size:clamp(44px,4.6vw,64px);font-weight:900;",
    " line-height:1.02;letter-spacing:-.02em;font-variant-numeric:tabular-nums;white-space:nowrap;",
    " text-shadow:0 4px 26px rgba(0,0,0,.85),0 0 34px rgba(229,9,20,.35)}",
    ".vs-hero-panel .vs-panel-sub{color:rgba(244,245,247,.85);font-size:14px;line-height:1.5;margin:6px 0 0}",
    ".vs-panel-stats{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:20px}",
    ".vs-panel-stats div{background:#15151c;border:1px solid rgba(255,255,255,.12);",
    " border-radius:16px;padding:14px 18px}",
    ".vs-panel-stats b{display:block;font-size:22px;font-variant-numeric:tabular-nums}",
    ".vs-panel-stats span{font-size:11.5px;color:#c7cbd6;font-weight:700;text-transform:uppercase;letter-spacing:.07em}",
    ".vs-panel-dates{display:grid;gap:10px;margin-top:20px;padding-top:18px;",
    " border-top:1px solid rgba(255,255,255,.1);font-size:14px}",
    ".vs-panel-dates div{display:flex;justify-content:space-between;gap:14px}",
    ".vs-panel-dates span{color:#d7dae2}.vs-panel-dates b{font-weight:800;text-align:right}",
    ".vs-hero-note{display:flex;flex-wrap:wrap;gap:16px;align-items:center;margin-top:34px}",
    ".vs-hero-note .vs-cta-row{margin-top:0;align-items:center}",
    ".vs-hero-note-txt{font-size:13.5px;line-height:1.5;color:#c7cbd6;max-width:26ch}",
    ".vs-hero-note-txt b{color:#fff}",
    ".vs-prizes-strip{position:relative;border-top:1px solid rgba(255,255,255,.1);",
    " background:rgba(8,8,11,.88);padding:20px clamp(36px,4vw,58px) 26px}",
    ".vs-prizes-strip-label{display:flex;align-items:center;gap:7px;font-size:11.5px;font-weight:900;",
    " letter-spacing:.2em;text-transform:uppercase;color:#ff8a80;margin-bottom:14px}",
    ".vs-prizes-strip-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}",
    ".vs-prize-chip{display:flex;align-items:center;gap:15px;border:1px solid rgba(255,255,255,.13);",
    " border-radius:18px;padding:16px 20px;background:rgba(255,255,255,.03)}",
    ".vs-prize-chip.plus{border-color:rgba(229,9,20,.45);background:linear-gradient(100deg,rgba(229,9,20,.16),rgba(255,90,31,.05))}",
    ".vs-prize-chip.fan{border-color:rgba(37,99,235,.4)}",
    ".vs-prize-chip.pro{border-color:rgba(255,196,0,.5)}",
    ".vs-prize-ico{width:52px;height:52px;border-radius:50%;flex:none;display:grid;place-items:center;",
    " color:#fff;background:#26262e;border:1px solid rgba(255,255,255,.2)}",
    ".vs-prize-chip.plus .vs-prize-ico{background:linear-gradient(140deg,#e50914,#ff5a1f);border-color:transparent}",
    ".vs-prize-chip.fan .vs-prize-ico{background:linear-gradient(140deg,#1d4ed8,#38bdf8);border-color:transparent}",
    ".vs-prize-chip.pro .vs-prize-ico{background:linear-gradient(140deg,#8a5a00,#ffd60a);color:#2a1c00;border-color:transparent}",
    ".vs-prize-chip h3{margin:0;font-size:18px;letter-spacing:-.01em;white-space:nowrap}",
    ".vs-prize-chip p{margin:3px 0 0;color:#b9bfcc;font-size:13.5px}",
    ".vs-prize-chip .vs-prize-count{margin-left:auto;flex:none;font-size:11px;font-weight:900;",
    " letter-spacing:.07em;text-transform:uppercase;border:1px solid rgba(255,255,255,.22);",
    " padding:6px 11px;border-radius:999px;color:#e8e9ee}",
    "@media(max-width:1080px){.vs-hero-grid{grid-template-columns:1fr;min-height:0}",
    " .vs-hero-side{justify-content:flex-start}.vs-hero-bg img{object-position:70% 20%}",
    " .vs-hero-shade{background:linear-gradient(180deg,rgba(8,8,11,.82),rgba(8,8,11,.94) 62%),",
    " linear-gradient(90deg,rgba(8,8,11,.9),rgba(8,8,11,.45))}}",
    "@media(max-width:640px){.vs-hero-grid{padding:38px 26px 32px;gap:30px}",
    " .vs-hero-panel{padding:24px 22px 22px}",
    " .vs-prizes-strip{padding:18px 24px 22px}.vs-hero-note{flex-direction:column;gap:16px}",
    " .vs-hero-note-txt{border-left:0;padding-left:0}.vs-hero-panel .vs-panel-cd{font-size:42px}",
    " .vs-prize-chip{padding:14px 16px;gap:12px}.vs-prize-ico{width:44px;height:44px}.vs-prize-chip h3{font-size:16px}}",
    ".vs-badges{display:flex;flex-wrap:wrap;align-items:center;gap:9px;margin-bottom:26px}",
    ".vs-badge{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;",
    " font-size:12px;font-weight:850;letter-spacing:.06em;text-transform:uppercase;",
    " background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.20);color:#fff;backdrop-filter:blur(8px)}",
    ".vs-hero .vs-badge{background:#1c1c22;border-color:#2c2c35;backdrop-filter:none}",
    ".vs-badge.free{background:linear-gradient(100deg,#e50914,#ff5a1f);border-color:transparent;",
    " box-shadow:0 6px 20px rgba(229,9,20,.45)}",
    ".vs-badge.live{background:#e50914;border-color:transparent;animation:vsLiveBlink 1.6s ease-in-out infinite}",
    ".vs-badge.draft{background:rgba(255,196,0,.16);border-color:rgba(255,196,0,.55);color:#ffd60a}",
    "@keyframes vsLiveBlink{50%{box-shadow:0 0 0 6px rgba(229,9,20,.22)}}",
    ".vs-hero h1{margin:0;font-size:clamp(40px,4.2vw,58px);line-height:1.04;letter-spacing:-.03em;",
    " font-weight:900;text-wrap:balance;overflow-wrap:break-word;max-width:12ch}",
    ".vs-hero h1 .vs-title-a,.vs-hero h1 .vs-title-b{display:block}",
    ".vs-hero h1 .vs-title-b{color:#ffb3ab}",
    ".vs-hero .vs-desc{margin:20px 0 0;color:rgba(244,245,247,.9);font-size:clamp(15.5px,1.6vw,17.5px);",
    " line-height:1.62;max-width:44ch;text-wrap:pretty}",
    ".vs-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:22px;max-width:620px}",
    "@media(max-width:560px){.vs-meta{grid-template-columns:1fr}}",
    ".vs-chip{display:flex;align-items:center;gap:8px;padding:10px 14px;border-radius:14px;min-height:42px;line-height:1.3;",
    " background:rgba(10,10,14,.55);border:1px solid rgba(255,255,255,.16);font-size:13.5px;",
    " font-weight:700;color:#fff;backdrop-filter:blur(8px);font-variant-numeric:tabular-nums}",
    ".vs-hero .vs-chip{background:#141419;border-color:#26262e;backdrop-filter:none}",
    ".vs-chip b{color:#ffb3ab}",
    ".vs-cta-row{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-top:36px}",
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
    ".vs-wheel-slot{margin:30px auto 4px;max-width:560px}",
    ".vs-frozen{display:flex;flex-wrap:wrap;gap:10px 22px;align-items:center;justify-content:center;",
    " margin:24px auto 0;max-width:760px;padding:16px 22px;border-radius:18px;text-align:left;",
    " background:rgba(8,8,12,.72);border:1px solid rgba(255,255,255,.14)}",
    ".vs-frozen .vs-frozen-ico{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;flex:none;",
    " color:#ffd60a;background:rgba(255,196,0,.12);border:1px solid rgba(255,196,0,.45)}",
    ".vs-frozen b{display:block;font-size:15.5px}",
    ".vs-frozen span{color:#b9bfcc;font-size:13.5px;line-height:1.5}",
    ".vs-frozen code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px;color:#ffe98a;",
    " background:rgba(255,196,0,.1);border:1px solid rgba(255,196,0,.3);padding:3px 9px;border-radius:8px;",
    " overflow-wrap:anywhere}",
    ".vs-fin{animation:vsFinIn .55s cubic-bezier(.2,1.3,.4,1) both}",
    "@keyframes vsFinIn{from{opacity:0;transform:translateY(14px) scale(.92)}to{opacity:1;transform:none}}",
    ".vs-fin .vs-fin-at{font-weight:900;color:#fff}",
    ".vs-fin .vs-fin-mail{color:#9ba3b4;font-size:12.5px}",
    ".vs-winner .vs-w-at{margin:8px 0 2px;font-size:clamp(26px,4.4vw,36px);font-weight:950;",
    " letter-spacing:-.02em;line-height:1.08;overflow-wrap:anywhere;",
    " background:linear-gradient(100deg,#fff7cc,#ffd60a 48%,#ff9d00);",
    " -webkit-background-clip:text;background-clip:text;color:transparent}",
    ".vs-winner .vs-w-email{margin:2px 0 4px;font-size:15px;font-weight:750;color:#c7cbd6;word-break:break-all}",
    ".vs-winners{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;margin-top:24px;text-align:left;align-items:stretch}",
    ".vs-winner{position:relative;border-radius:20px;padding:22px;overflow:hidden;",
    " background:linear-gradient(160deg,rgba(255,196,0,.14),rgba(20,20,25,.4) 55%),#15151c;",
    " border:1px solid rgba(255,196,0,.42);animation:vsReveal .7s cubic-bezier(.2,1.4,.4,1) both}",
    "@keyframes vsReveal{from{opacity:0;transform:translateY(22px) scale(.96)}to{opacity:1;transform:none}}",
    ".vs-winner .vs-w-rank{font-size:12px;font-weight:900;letter-spacing:.14em;color:#ffd60a;text-transform:uppercase}",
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


    /* Layout página + chat en vivo a la derecha */
    ".vs-layout{display:grid;grid-template-columns:minmax(0,1fr) 348px;",
    " grid-template-areas:'main chat' 'rest chat';gap:22px;align-items:start}",
    ".vs-maincol{grid-area:main;min-width:0}.vs-restcol{grid-area:rest;min-width:0}",
    ".vs-restcol .vs-sec:first-child{margin-top:38px}",
    "@media(max-width:1240px){.vs-layout{grid-template-columns:minmax(0,1fr) 332px}}",
    "@media(max-width:940px){.vs-layout{grid-template-columns:minmax(0,1fr);",
    " grid-template-areas:'main' 'chat' 'rest'}}",
    ".vs-chat{grid-area:chat;position:sticky;top:92px;height:min(900px,calc(100dvh - 116px));",
    " min-height:640px;display:flex;flex-direction:column;background:#0b0b0f;",
    " border:1px solid #23232b;border-radius:26px;overflow:hidden;color:#f4f5f7}",
    "@media(max-width:940px){.vs-chat{position:static;height:540px;min-height:440px}}",
    ".vs-chat.collapsed{height:auto;min-height:0}",
    ".vs-chat.collapsed .vs-chat-body{display:none}",
    ".vs-chat-head{display:flex;align-items:center;gap:10px;padding:18px 20px;",
    " background:#111116;border-bottom:1px solid #23232b;flex:none}",
    ".vs-chat-head .vs-chat-dot{width:9px;height:9px;border-radius:50%;background:#2ecc71;",
    " box-shadow:0 0 10px rgba(46,204,113,.8);flex:none}",
    ".vs-chat-head .vs-chat-dot.off{background:#ff5a4d;box-shadow:0 0 10px rgba(255,90,77,.7)}",
    ".vs-chat-head h2{margin:0;font-size:17px;font-weight:900;letter-spacing:-.01em;display:flex;align-items:center;gap:9px}",
    ".vs-chat-live{font-size:10px;font-weight:900;letter-spacing:.09em;color:#ff8a80;",
    " border:1px solid rgba(229,9,20,.55);background:rgba(229,9,20,.14);padding:3px 8px;border-radius:999px}",
    ".vs-chat-head .vs-chat-sub{margin:2px 0 0;font-size:12.5px;color:#9ba3b4;font-weight:650}",
    ".vs-chat-toggle{margin-left:auto;width:36px;height:36px;display:grid;place-items:center;",
    " border-radius:50%;border:1px solid #2c2c35;background:#1c1c22;color:#fff;cursor:pointer;flex:none}",
    ".vs-chat-toggle:hover{background:#26262e}",
    ".vs-chat-body{display:flex;flex-direction:column;flex:1;min-height:0;position:relative}",
    ".vs-chat-list{flex:1;min-height:0;overflow-y:auto;padding:14px 10px;display:flex;",
    " flex-direction:column;gap:1px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.22) transparent}",
    ".vs-chat-empty{margin:auto;text-align:center;color:#9ba3b4;padding:24px 14px;max-width:270px}",
    ".vs-chat-empty .vs-ico{color:#ff8a80}",
    ".vs-chat-empty b{display:block;color:#fff;font-size:16px;margin:12px 0 6px}",
    ".vs-chat-empty p{margin:0;font-size:14px;line-height:1.55}",
    /* Mensajes planos estilo Twitch: sin fondo ni burbuja, @user de color */
    ".vs-chat-msg{display:block;padding:5px 10px;",
    " border-radius:6px;line-height:1.45}",
    ".vs-chat-msg:hover{background:rgba(255,255,255,.045)}",
    ".vs-chat-av{width:22px;height:22px;border-radius:50%;overflow:hidden;display:grid;",
    " place-items:center;font-weight:900;font-size:11px;color:#fff;background:#26262b;",
    " flex:none;margin-top:1px}",
    ".vs-chat-av img{width:100%;height:100%;object-fit:cover;display:block}",
    ".vs-chat-line{min-width:0;font-size:14px;line-height:1.45;color:#efeff1;",
    " overflow-wrap:anywhere;white-space:pre-wrap}",
    ".vs-chat-time{font-size:11px;color:#7d8494;font-weight:600;margin-right:6px;",
    " font-variant-numeric:tabular-nums;white-space:nowrap}",
    ".vs-chat-admin{display:inline-block;vertical-align:1px;font-size:9.5px;font-weight:900;",
    " letter-spacing:.07em;text-transform:uppercase;color:#2a1c00;margin-right:6px;",
    " background:linear-gradient(100deg,#ffd60a,#ffb300);padding:1.5px 6px;border-radius:4px}",
    ".vs-chat-user{font-weight:800;overflow-wrap:anywhere;cursor:default}",
    ".vs-chat-colon{color:#efeff1;font-weight:700;margin-right:5px}",
    ".vs-chat-del{border:0;background:transparent;color:#7d8494;cursor:pointer;",
    " font:inherit;font-size:11.5px;font-weight:700;padding:1px 5px;border-radius:5px;",
    " margin-left:7px;opacity:0;transition:opacity .15s ease}",
    ".vs-chat-msg:hover .vs-chat-del,.vs-chat-msg:focus-within .vs-chat-del{opacity:1}",
    ".vs-chat-del:hover{color:#ffb3ab;background:rgba(229,9,20,.16)}",
    "@media(hover:none){.vs-chat-del{opacity:.55}}",
    ".vs-chat-newbtn{position:absolute;left:50%;transform:translateX(-50%);bottom:96px;z-index:3;",
    " border:1px solid rgba(255,90,80,.55);background:#1c0d10;color:#ffb3ab;cursor:pointer;",
    " font:inherit;font-size:13px;font-weight:850;padding:8px 15px;border-radius:999px;",
    " box-shadow:0 10px 26px rgba(0,0,0,.5)}",
    ".vs-chat-foot{flex:none;border-top:1px solid #23232b;background:#111116;padding:14px}",
    ".vs-chat-form{display:flex;gap:9px;align-items:flex-end}",
    ".vs-chat-input{flex:1;min-width:0;background:#141419;border:1px solid #2c2c35;",
    " border-radius:16px;color:#fff;font:inherit;font-size:14.5px;padding:12px 14px;outline:none}",
    ".vs-chat-input:focus{border-color:rgba(255,90,80,.65)}",
    ".vs-chat-send{flex:none;border:0;cursor:pointer;font:inherit;font-size:14px;font-weight:850;",
    " color:#fff;background:linear-gradient(100deg,#e50914,#ff5a1f);",
    " padding:12px 18px;border-radius:999px;box-shadow:0 8px 22px rgba(229,9,20,.35)}",
    ".vs-chat-send[disabled]{opacity:.55;cursor:default}",
    ".vs-chat-note{font-size:13.5px;line-height:1.55;color:#b9bfcc}",
    ".vs-chat-note b{color:#fff}",
    ".vs-chat-note .vs-btn,.vs-chat-note .vs-btn-ghost{margin-top:11px;padding:11px 19px;font-size:14px}",
    ".vs-chat-note .vs-btn-ghost{margin-left:8px}",
    ".vs-chat-err{display:none;margin-top:10px;font-size:13px;line-height:1.45;color:#ffc9c2}",
    ".vs-chat-err.show{display:block}",
    ".vs-chat-count{margin-top:7px;text-align:right;font-size:11.5px;color:#7d8494;",
    " font-variant-numeric:tabular-nums}",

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
    " .vs-card{padding:22px}}",
    "@media(prefers-reduced-motion:reduce){",
    " .vs-pill,.vs-pill::after,.vs-pill .vs-dot,.vs-home-card::before,.vs-badge.live,.vs-tier.pro,",
    " .vs-marquee-track,.vs-winner,.vs-winner.pending .vs-ico,.vs-loading .vs-ico,",
    " .vs-modal-wrap,.vs-modal,.vs-confetti i,.vs-fin{animation:none!important}",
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
    var prizesKey = JSON.stringify(arr(r.prizes).map(function (p) { return [p.tier, p.winners_count, p.duration_days]; }));
    if (card && card._vsRaffleId === String(r.id || "") && card._vsPrizesKey === prizesKey) {
      var timeEl = card.querySelector("[data-vs-home-time]");
      if (timeEl && closes) {
        timeEl.setAttribute("data-vs-cd", String(closes));
        var txt = compactLeft(closes - serverNow());
        if (timeEl.textContent !== txt) timeEl.textContent = txt;
      }
      return;
    }
    if (card) card.remove();
    var img = safeImg(r.image_url);
    card = document.createElement("aside");
    card.className = "vs-home-card";
    card.setAttribute("aria-label", "Sorteo gratis oficial de VREK");
    card._vsRaffleId = String(r.id || "");
    card._vsPrizesKey = prizesKey;
    card.innerHTML =
      (img
        ? '<img class="vs-home-cover" src="' + esc(img) + '" alt="Portada del sorteo VREK" decoding="async">'
        : '<div class="vs-home-cover vs-home-cover-fallback" aria-hidden="true">' + icon("gift", 46) + "</div>") +
      '<div class="vs-home-copy">' +
        '<span class="vs-home-badge">' + icon("gift", 14) + " SORTEO EN MARCHA <i></i></span>" +
        "<h2><span class=\"vs-home-line\">Sorteo gratis</span><span class=\"vs-home-line\">oficial de <span class=\"vs-home-brand\">VREK</span></span></h2>" +
        "<p>Gana " + esc(prizeSummary(r)) + "</p>" +
        '<div class="vs-home-meta">' +
          "<span>" + icon("users", 16) + esc(winnersText(r)) + "</span><span class=\"vs-home-sep\">|</span>" +
          "<span>" + icon("clock", 16) + "Cierra en&nbsp;<b data-vs-home-time" +
            (closes ? ' data-vs-cd="' + closes + '"' : "") + ">" +
            esc(closes ? compactLeft(closes - serverNow()) : "") + "</b></span>" +
        "</div>" +
        '<a class="vs-home-cta" href="/app/sorteos" data-vs-home-cta="1">Apuntarme gratis <span aria-hidden="true">&rsaquo;</span></a>' +
      "</div>";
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
  /* Chat en vivo del sorteo (panel derecho)                             */
  /* Solo escribe el propietario en su perfil principal; invitados leen. */
  /* Polling ligero con after_id: solo llegan mensajes nuevos.           */
  /* ------------------------------------------------------------------ */
  var CHAT = {
    raffleId: "", msgs: [], lastId: 0, loaded: false, loading: false,
    error: "", sending: false, draft: "", online: null, meAdmin: false,
    me: null, collapsed: false, pollTimer: null, beatTimer: null,
    composerKey: "", newBelow: false
  };
  function chatSessionKey() {
    try {
      var k = localStorage.getItem("vrek-raffle-chat-session");
      if (!k || !/^[A-Za-z0-9_-]{8,80}$/.test(k)) {
        k = "s" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
        localStorage.setItem("vrek-raffle-chat-session", k);
      }
      return k;
    } catch (e) { return "sesion-temporal"; }
  }
  function activeProfileId() {
    try { return localStorage.getItem("vrek-web-profile") || null; }
    catch (e) { return null; }
  }
  function chatAvatarHTML(m) {
    var av = String(m.avatar || "");
    var foto = av.match(/^foto:([a-z0-9-]+)$/i);
    if (foto) {
      return '<span class="vs-chat-av"><img src="/assets/avatars/' + esc(foto[1]) +
        '.jpg" alt="" loading="lazy" decoding="async"></span>';
    }
    var colors = { red: "#e50914", crimson: "#be0c18", ruby: "#ff2635",
      white: "#71717a", gray: "#52525b", carbon: "#3f3f46" };
    var name = String(m.username || m.display_name || "V");
    return '<span class="vs-chat-av" style="background:' +
      (colors[String(m.color || "").toLowerCase()] || "#26262b") + '">' +
      esc(name.charAt(0).toUpperCase()) + "</span>";
  }
  function chatTime(v) {
    var t = parseTime(v);
    if (!t) return "";
    try {
      return new Intl.DateTimeFormat("es-DO", { hour: "numeric", minute: "2-digit" })
        .format(new Date(t));
    } catch (e) { return ""; }
  }
  var CHAT_USER_COLORS = ["#ff7a59", "#ffd166", "#7cfc9b", "#4cc9f0",
    "#b388ff", "#ff6ec7", "#00e5a0", "#ffa726", "#64b5f6", "#ff8a80",
    "#ba68c8", "#4db6ac", "#aed581", "#f48fb1", "#90caf9", "#fff176"];
  function chatUserColor(m) {
    var key = String(m.username || m.display_name || "vrek").toLowerCase();
    var h = 0;
    for (var i = 0; i < key.length; i++) {
      h = ((h << 5) - h + key.charCodeAt(i)) | 0;
    }
    return CHAT_USER_COLORS[Math.abs(h) % CHAT_USER_COLORS.length];
  }
  function chatMsgHTML(m) {
    var user = m.username ? "@" + m.username : (m.display_name || "Usuario VREK");
    return '<div class="vs-chat-msg' + (m.is_mine ? " mine" : "") +
      '" data-vs-chat-id="' + esc(m.id) + '" title="' + esc(chatTime(m.created_at)) + '">' +
      '<span class="vs-chat-line">' +
      (m.is_admin ? '<span class="vs-chat-admin">Admin</span>' : "") +
      '<span class="vs-chat-user" style="color:' + chatUserColor(m) + '">' +
      esc(user) + '</span><span class="vs-chat-colon">:</span>' +
      esc(m.body) +
      ((m.is_mine || CHAT.meAdmin)
        ? '<button type="button" class="vs-chat-del" data-vs-action="chat-delete" data-id="' +
          esc(m.id) + '" aria-label="Borrar mensaje">Borrar</button>' : "") +
      "</span></div>";
  }
  function chatListHTML() {
    if (!CHAT.loaded && !CHAT.error) {
      return '<div class="vs-chat-empty">' + icon("live", 34) +
        "<b>Cargando el chat…</b><p>Un momento, conectando con el sorteo.</p></div>";
    }
    if (CHAT.error && !CHAT.msgs.length) {
      return '<div class="vs-chat-empty">' + icon("live", 34) +
        "<b>No pudimos cargar el chat</b><p>" + esc(CHAT.error) + "</p>" +
        '<p style="margin-top:12px"><button type="button" class="vs-btn" ' +
        'data-vs-action="chat-retry">Reintentar</button></p></div>';
    }
    if (!CHAT.msgs.length) {
      return '<div class="vs-chat-empty">' + icon("sparkles", 34) +
        "<b>Todavía nadie ha hablado</b>" +
        "<p>Sé la primera persona en saludar y desear suerte en el sorteo.</p></div>";
    }
    return CHAT.msgs.map(chatMsgHTML).join("");
  }
  function chatComposerHTML(ph) {
    var user = sessionUser();
    if (ph === "cancelled") {
      return '<div class="vs-chat-note"><b>Chat cerrado.</b> Este sorteo fue cancelado.</div>';
    }
    if (!user) {
      return '<div class="vs-chat-note"><b>Estás leyendo como invitado.</b><br>' +
        "Crea tu cuenta gratis o inicia sesión para hablar en el chat del sorteo." +
        '<br><a class="vs-btn" href="/cuenta/registro">Crear cuenta gratis</a>' +
        '<a class="vs-btn-ghost" href="/cuenta">Iniciar sesión</a></div>';
    }
    if (!CHAT.me) {
      return '<div class="vs-chat-note">Conectando tu cuenta con el chat…</div>';
    }
    if (!CHAT.me.can_write) {
      return '<div class="vs-chat-note"><b>Entra al perfil principal para hablar.</b><br>' +
        "El chat del sorteo es de tu cuenta" +
        (CHAT.me.username ? " (@" + esc(CHAT.me.username) + ")" : "") +
        " y solo se escribe desde el perfil principal." +
        '<br><button type="button" class="vs-btn" data-vs-action="chat-main"' +
        (CHAT.me.main_profile_id ? "" : " disabled") +
        ">Entrar al perfil principal</button></div>";
    }
    return '<form class="vs-chat-form" data-vs-chat-form>' +
      '<input class="vs-chat-input" data-vs-chat-input data-vs-action="chat-input" ' +
      'type="text" maxlength="280" autocomplete="off" ' +
      'placeholder="Habla como @' + esc(CHAT.me.username || "tu-user") + '…" ' +
      'aria-label="Mensaje del chat del sorteo" value="' + esc(CHAT.draft) + '">' +
      '<button type="submit" class="vs-chat-send" data-vs-action="chat-send"' +
      (CHAT.sending ? " disabled" : "") + ">" +
      (CHAT.sending ? "Enviando…" : "Enviar") + "</button></form>" +
      '<div class="vs-chat-err" data-vs-chat-err role="alert"></div>' +
      '<div class="vs-chat-count"><span data-vs-chat-count>' +
      CHAT.draft.length + "</span>/280</div>";
  }
  function chatHTML(r, ph) {
    var online = CHAT.online == null ? "" :
      CHAT.online + (CHAT.online === 1 ? " en línea" : " en línea");
    return '<aside class="vs-chat' + (CHAT.collapsed ? " collapsed" : "") +
      '" aria-label="Chat en vivo del sorteo">' +
      '<div class="vs-chat-head"><span class="vs-chat-dot' +
      (CHAT.error ? " off" : "") + '" data-vs-chat-dot aria-hidden="true"></span>' +
      "<div><h2>Chat en vivo <span class=\"vs-chat-live\">● EN VIVO</span></h2>" +
      '<p class="vs-chat-sub"><span data-vs-chat-online>' + esc(online) + "</span>" +
      '<span data-vs-chat-state>' + (CHAT.error ? " · Reconectando…" : "") + "</span></p></div>" +
      '<button type="button" class="vs-chat-toggle" data-vs-action="chat-toggle" ' +
      'aria-label="' + (CHAT.collapsed ? "Abrir chat" : "Plegar chat") + '">' +
      icon(CHAT.collapsed ? "sparkles" : "x", 17) + "</button></div>" +
      '<div class="vs-chat-body">' +
      '<div class="vs-chat-list" data-vs-chat-list aria-live="polite">' +
      chatListHTML() + "</div>" +
      '<button type="button" class="vs-chat-newbtn" data-vs-action="chat-bottom" ' +
      'data-vs-chat-newbtn hidden>Mensajes nuevos ↓</button>' +
      '<div class="vs-chat-foot" data-vs-chat-composer>' +
      chatComposerHTML(ph) + "</div></div></aside>";
  }
  function chatEl(sel) { return document.querySelector(sel); }
  function chatNearBottom(list) {
    return !list || (list.scrollHeight - list.scrollTop - list.clientHeight < 90);
  }
  function renderChatList(forceBottom) {
    var list = chatEl("[data-vs-chat-list]");
    if (!list) return;
    var near = chatNearBottom(list);
    list.innerHTML = chatListHTML();
    if (forceBottom || near) {
      list.scrollTop = list.scrollHeight;
      CHAT.newBelow = false;
    } else if (CHAT.msgs.length) {
      CHAT.newBelow = true;
    }
    var btn = chatEl("[data-vs-chat-newbtn]");
    if (btn) btn.hidden = !CHAT.newBelow;
  }
  function updateChatHead() {
    var on = chatEl("[data-vs-chat-online]");
    if (on) on.textContent = CHAT.online == null ? "" :
      CHAT.online + " en línea";
    var st = chatEl("[data-vs-chat-state]");
    if (st) st.textContent = CHAT.error ? " · Reconectando…" : "";
    var dot = chatEl("[data-vs-chat-dot]");
    if (dot) dot.classList.toggle("off", !!CHAT.error);
  }
  function updateChatComposer(force) {
    var box = chatEl("[data-vs-chat-composer]");
    if (!box) return;
    var user = sessionUser();
    var key = [phase(), user ? user.id : "guest",
      CHAT.me ? [CHAT.me.can_write, CHAT.me.username, CHAT.me.main_profile_id].join(":") : "loading",
      CHAT.sending].join("|");
    if (!force && key === CHAT.composerKey) return;
    CHAT.composerKey = key;
    var input = box.querySelector("[data-vs-chat-input]");
    var hadFocus = input && document.activeElement === input;
    box.innerHTML = chatComposerHTML(phase());
    if (hadFocus) {
      var next = box.querySelector("[data-vs-chat-input]");
      if (next) {
        next.focus({ preventScroll: true });
        try { next.setSelectionRange(next.value.length, next.value.length); } catch (e) {}
      }
    }
  }
  function chatFriendly(e) {
    var m = String((e && e.message) || e || "");
    if (/perfil_principal/.test(m)) return "Entra al perfil principal para hablar en el chat.";
    if (/sin_enlaces/.test(m)) return "En el chat del sorteo no se permiten enlaces.";
    if (/muy_rapido/.test(m)) return "Vas muy rápido. Espera unos segundos y prueba otra vez.";
    if (/mensaje_repetido/.test(m)) return "Ese mensaje ya lo enviaste hace un momento.";
    if (/mensaje_largo/.test(m)) return "El mensaje es muy largo: máximo 280 caracteres.";
    if (/mensaje_vacio/.test(m)) return "Escribe algo primero.";
    if (/sin_sesion|auth|jwt|token/.test(m)) return "Tu sesión venció. Inicia sesión otra vez.";
    if (/chat_cerrado/.test(m)) return "Este chat ya está cerrado.";
    if (/failed to fetch|network|abort|load failed/i.test(m)) {
      return "No se pudo conectar. Revisa tu internet y prueba otra vez.";
    }
    return "No se pudo enviar. Prueba otra vez en un momento.";
  }
  function pollChat(initial) {
    var r = raffle();
    if (!r || !isSorteosRoute() || isKids() || CHAT.loading) return;
    if (document.hidden && !initial) return;
    CHAT.loading = true;
    rpc("raffle_chat_list", {
      p_raffle_id: r.id,
      p_after_id: initial ? 0 : CHAT.lastId,
      p_limit: 50,
      p_profile_id: activeProfileId()
    }).then(function (j) {
      CHAT.loading = false;
      CHAT.error = "";
      CHAT.loaded = true;
      CHAT.online = j && j.online != null ? num(j.online) : CHAT.online;
      CHAT.meAdmin = !!(j && j.me_admin);
      CHAT.me = (j && j.me) || CHAT.me;
      var incoming = arr(j && j.messages);
      var deleted = {};
      arr(j && j.deleted_ids).forEach(function (id) { deleted[String(id)] = true; });
      var changed = false;
      if (initial) {
        CHAT.msgs = incoming.slice();
        changed = true;
      } else {
        var seen = {};
        CHAT.msgs.forEach(function (m) { seen[String(m.id)] = true; });
        incoming.forEach(function (m) {
          if (!seen[String(m.id)]) { CHAT.msgs.push(m); changed = true; }
        });
        if (CHAT.msgs.length > 160) CHAT.msgs = CHAT.msgs.slice(-160);
      }
      var before = CHAT.msgs.length;
      CHAT.msgs = CHAT.msgs.filter(function (m) { return !deleted[String(m.id)]; });
      if (CHAT.msgs.length !== before) changed = true;
      CHAT.msgs.forEach(function (m) {
        if (num(m.id) > CHAT.lastId) CHAT.lastId = num(m.id);
      });
      updateChatHead();
      updateChatComposer(false);
      if (changed) renderChatList(!!initial);
    }).catch(function (e) {
      CHAT.loading = false;
      CHAT.error = chatFriendly(e);
      updateChatHead();
      if (!CHAT.loaded) renderChatList(false);
    });
  }
  function beatChat() {
    var r = raffle();
    if (!r || !isSorteosRoute() || isKids() || document.hidden) return;
    rpc("raffle_chat_heartbeat", { p_raffle_id: r.id, p_session: chatSessionKey() })
      .then(function (j) {
        if (j && j.online != null) { CHAT.online = num(j.online); updateChatHead(); }
      }).catch(function () { /* el poll ya marca reconexión */ });
  }
  function stopChat() {
    clearInterval(CHAT.pollTimer);
    clearInterval(CHAT.beatTimer);
    CHAT.pollTimer = null;
    CHAT.beatTimer = null;
  }
  function ensureChat() {
    var r = raffle();
    if (!r || !isSorteosRoute() || isKids() || !chatEl(".vs-chat")) {
      stopChat();
      return;
    }
    if (CHAT.raffleId !== String(r.id)) {
      CHAT.raffleId = String(r.id);
      CHAT.msgs = [];
      CHAT.lastId = 0;
      CHAT.loaded = false;
      CHAT.error = "";
      CHAT.me = null;
      CHAT.composerKey = "";
      renderChatList(true);
      updateChatComposer(true);
      pollChat(true);
      beatChat();
    }
    if (!CHAT.pollTimer) {
      CHAT.pollTimer = setInterval(function () { pollChat(false); }, 3500);
    }
    if (!CHAT.beatTimer) {
      CHAT.beatTimer = setInterval(beatChat, 20000);
    }
  }
  function sendChat() {
    var r = raffle();
    var input = chatEl("[data-vs-chat-input]");
    var body = String((input && input.value) || CHAT.draft || "").trim();
    var err = chatEl("[data-vs-chat-err]");
    if (!r || CHAT.sending) return;
    if (!body) {
      if (err) { err.textContent = "Escribe algo primero."; err.classList.add("show"); }
      return;
    }
    CHAT.sending = true;
    updateChatComposer(true);
    rpc("raffle_chat_send", {
      p_raffle_id: r.id, p_body: body, p_profile_id: activeProfileId()
    }).then(function (m) {
      CHAT.sending = false;
      CHAT.draft = "";
      if (m && m.id && !CHAT.msgs.some(function (x) { return String(x.id) === String(m.id); })) {
        CHAT.msgs.push(m);
        if (num(m.id) > CHAT.lastId) CHAT.lastId = num(m.id);
      }
      updateChatComposer(true);
      renderChatList(true);
      var next = chatEl("[data-vs-chat-input]");
      if (next) next.focus({ preventScroll: true });
    }).catch(function (e) {
      CHAT.sending = false;
      updateChatComposer(true);
      var err2 = chatEl("[data-vs-chat-err]");
      if (err2) { err2.textContent = chatFriendly(e); err2.classList.add("show"); }
      if (/perfil_principal/.test(String(e && e.message))) pollChat(false);
    });
  }
  function deleteChat(id) {
    rpc("raffle_chat_delete", { p_id: num(id) }).then(function () {
      CHAT.msgs = CHAT.msgs.filter(function (m) { return String(m.id) !== String(id); });
      renderChatList(false);
    }).catch(function (e) {
      var err = chatEl("[data-vs-chat-err]");
      if (err) { err.textContent = chatFriendly(e); err.classList.add("show"); }
    });
  }
  function goMainProfile() {
    var mainId = CHAT.me && CHAT.me.main_profile_id;
    if (!mainId) return;
    if (typeof window.selectProfile === "function") {
      Promise.resolve(window.selectProfile(mainId)).then(function (ok) {
        if (ok !== false) {
          CHAT.me = null;
          CHAT.composerKey = "";
          setTimeout(function () { pollChat(false); }, 350);
        }
      }).catch(function () {});
    } else {
      try { localStorage.setItem("vrek-web-profile", mainId); } catch (e) {}
      location.reload();
    }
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
  function prizesStripHTML(r) {
    if (!arr(r.prizes).length) return "";
    return '<div class="vs-prizes-strip"><div class="vs-prizes-strip-label">' +
      icon("gift", 14) + " Premios</div>" +
      '<div class="vs-prizes-strip-grid">' + arr(r.prizes).map(function (p) {
        var k = tierKey(p.tier);
        var name = k === "plus" ? "VREK+ Plus" : tierName(p.tier);
        var days = Math.round(num(p.duration_days));
        var sub = days === 7 ? "1 semana de membresía"
          : (durationText(days) ? durationText(days) + " de membresía" : "Membresía VREK");
        var count = num(p.winners_count);
        return '<article class="vs-prize-chip ' + (k || "plus") + '">' +
          '<span class="vs-prize-ico">' + icon("crown", 24) + "</span>" +
          "<div><h3>" + esc(name) + "</h3><p>" + esc(sub) + "</p></div>" +
          '<span class="vs-prize-count">' +
          (count > 1 ? count + " ganadores" : "1 ganador") + "</span></article>";
      }).join("") + "</div></div>";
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
      '<div class="vs-w-at">' + esc(personAt(w)) + "</div>" +
      (w.email_masked ? '<div class="vs-w-email">' + esc(w.email_masked) + "</div>" : "") +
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
  function frozenHTML(r, ph) {
    var hash = String(r.frozen_hash || "");
    var sealed = !!hash || ph === "closed" || ph === "countdown" || ph === "live" || ph === "finished";
    if (!sealed) return "";
    return '<div class="vs-frozen">' +
      '<span class="vs-frozen-ico">' + icon("shield", 22) + "</span>" +
      "<div><b>Lista " + (hash ? "congelada y sellada" : "cerrada") + "</b>" +
      "<span>" + r.entry_count + " participantes dentro. Ya nadie entra ni sale: " +
      "los ganadores salen de esta lista.</span></div>" +
      (hash ? "<code title=\"Huella de la lista congelada\">#" +
        esc(hash.slice(0, 16)) + "…</code>" : "") +
      "</div>";
  }
  function stageHTML(r, ph) {
    if (ph === "closed" || ph === "countdown") {
      var t = countdownTarget();
      return '<section class="vs-stage" aria-label="Cuenta regresiva del sorteo">' +
        '<div class="vs-stage-label">' +
          (ph === "countdown" ? "El sorteo empieza en" : "Cupos cerrados · lista sellada") + "</div>" +
        '<div class="vs-big-cd" data-vs-cd="' + (t ? t.at : "") + '" data-vs-cd-format="full">' +
          esc(t ? fullLeft(t.at - serverNow()) : "") + "</div>" +
        '<p class="vs-stage-sub">Cupos cerrados con <b data-vs-entry-count>' + r.entry_count +
          "</b> participantes. Quédate aquí: los finalistas entran a la ruleta " +
          "y gira en vivo en cuanto llegue a cero.</p>" +
        frozenHTML(r, ph) +
        '<div class="vs-wheel-slot" data-vs-wheel-slot></div>' +
        finalistsHTML(r, ph) + "</section>";
    }
    if (ph === "live" || ph === "finished") {
      var revAll = revealedWinners(r);
      var rev = visibleWinners(r);
      var exp = expectedWinners(r) || Math.max(revAll.length, arr(r.winners).length);
      var pending = Math.max(0, exp - rev.length);
      var st = myStatus(r);
      var head = ph === "live"
        ? '<div class="vs-stage-label">' + icon("live", 15) + " En vivo · girando la ruleta</div>"
        : '<div class="vs-stage-label">' + icon("trophy", 15) + " Ganadores del sorteo</div>";
      var winners = "";
      if (rev.length || pending) {
        var shownPending = Math.min(pending, 3);
        var extraPending = pending - shownPending;
        winners = '<div class="vs-winners">' +
          rev.map(function (w, i) { return winnerCardHTML(r, w, i); }).join("") +
          Array.from({ length: shownPending }).map(function (_, i) {
            return '<article class="vs-winner pending"><div>' + icon("sparkles", 30) +
              "<p><b>" + (i === 0 && ph === "live" ? "La ruleta está girando…" : "Premio por revelar…") +
              "</b><br>" + esc(slotPrizeTitle(r, rev.length + i)) + "</p></div></article>";
          }).join("") +
          (extraPending > 0
            ? '<article class="vs-winner pending"><div>' + icon("gift", 30) +
              "<p><b>+" + extraPending + " premios más</b><br>por revelar en vivo</p></div></article>"
            : "") +
          "</div>";
      }
      var mine = "";
      if (st === "winner" && rev.length >= revAll.length) mine = myWinHTML(r);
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
        (ph === "live" ? "Sorteo en vivo" : "Ganadores del sorteo") + '">' + head +
        frozenHTML(r, ph) +
        '<div class="vs-wheel-slot" data-vs-wheel-slot></div>' +
        (ph === "live" && !rev.length
          ? '<p class="vs-stage-sub">Revelando ganadores uno a uno, con su @ y su correo medio censurado.</p>' : "") +
        winners + mine + finalistsHTML(r, ph) + "</section>";
    }
    return "";
  }
  function finalistsHTML(r, ph) {
    var fins = arr(r.finalists);
    if (!fins.length) return "";
    var wonKeys = {};
    visibleWinners(r).forEach(function (w) { wonKeys[personKey(w)] = true; });
    return '<div class="vs-finalists" aria-label="Finalistas">' + fins.map(function (f, i) {
      var won = !!wonKeys[personKey(f)];
      var cls = won ? " won" : (ph === "finished" ? " out" : "");
      return '<span class="vs-fin' + cls + '" style="animation-delay:' + (i * 90) + 'ms">' +
        (f.rank ? '<span class="vs-rank">#' + esc(f.rank) + "</span>" : "") +
        '<span class="vs-fin-at">' + esc(personAt(f)) + "</span>" +
        (f.email_masked && personAt(f) !== f.email_masked
          ? '<span class="vs-fin-mail">' + esc(f.email_masked) + "</span>" : "") +
        (won ? " " + icon("trophy", 14) : "") + "</span>";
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
                  esc(personAt(w)) + (w.email_masked && personAt(w) !== w.email_masked ? " · " + esc(w.email_masked) : "") + " · " + esc(title) +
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
  function shortDesc(text) {
    var clean = String(text || "").replace(/\s+/g, " ").trim();
    if (clean.length <= 190) return clean;
    var cut = clean.slice(0, 190);
    var end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    if (end > 90) return cut.slice(0, end + 1);
    return cut.slice(0, cut.lastIndexOf(" ")) + "…";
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
    var bg = img
      ? '<div class="vs-hero-bg" aria-hidden="true"><img src="' + esc(img) +
        '" alt="" decoding="async"></div><div class="vs-hero-shade" aria-hidden="true"></div>'
      : '<div class="vs-hero-shade" aria-hidden="true"></div>';
    var heroNote = '<div class="vs-hero-note-txt"><b>Sin pagar nada por entrar.</b> ' +
      "Si ya tienes VREK+, los días se suman a tu membresía.</div>";
    return '<div class="vs-page"><div class="vs-layout"><div class="vs-maincol">' +
      '<section class="vs-hero">' + bg +
        '<div class="vs-hero-grid"><div class="vs-hero-main">' +
        '<div class="vs-badges">' + phaseBadge(ph) +
          '<span class="vs-badge free">' + icon("gift", 14) + " Gratis</span>" +
          ((ph === "open" || ph === "countdown" || ph === "live")
            ? '<span class="vs-badge live">● En vivo</span>' : "") +
          (previewId() ? '<span class="vs-badge draft">' + icon("shield", 14) +
            " Borrador / Privado</span>" : "") +
        "</div>" +
        "<h1>" + titleHTML(r.title || "Sorteo VREK") + "</h1>" +
        (r.description ? '<p class="vs-desc">' + esc(shortDesc(r.description)) + "</p>" : "") +
        '<div class="vs-hero-note">' + ctaHTML(r, ph) + heroNote + "</div>" +
        ((ph === "open" || ph === "upcoming") && !isDraft(r) ? progressHTML(r) : "") +
        '</div><div class="vs-hero-side">' + panel + "</div></div>" +
        prizesStripHTML(r) +
      "</section>" +
      stageHTML(r, ph) +
      "</div>" + chatHTML(r, ph) + '<div class="vs-restcol">' +
      '<section class="vs-sec"><div class="vs-cols">' +
        '<div class="vs-card"><h3>' + icon("calendar", 19) + "Fechas y cupos</h3>" +
          factsHTML(r, ph) + "</div>" +
        '<div class="vs-card"><h3>' + icon("shield", 19) + "Reglas del sorteo</h3>" +
          '<div class="vs-rules">' + (r.rules ? esc(r.rules) : defaultRules()) + "</div></div>" +
      "</div></section>" +
      historyHTML(ph === "finished" ? r.id : null) +
      '<p class="vs-foot">Participar es gratis, sin membresía previa. ' +
      "Los ganadores se revelan en vivo en esta página.</p>" +
      "</div></div></div>";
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
      u: S.userId, kids: isKids(), pv: previewId(), shown: P.shown, busy: P.busy,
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
    var oldList = el.querySelector("[data-vs-chat-list]");
    var chatScroll = oldList ? oldList.scrollTop : null;
    var chatWasNear = chatNearBottom(oldList);
    var oldSlot = el.querySelector("[data-vs-wheel-slot]");
    if (oldSlot) oldSlot.remove();
    el.innerHTML = pageHTML();
    var newSlot = el.querySelector("[data-vs-wheel-slot]");
    if (oldSlot && newSlot) newSlot.replaceWith(oldSlot);
    var newList = el.querySelector("[data-vs-chat-list]");
    if (newList) {
      newList.scrollTop = chatWasNear || chatScroll == null
        ? newList.scrollHeight : chatScroll;
    }
    CHAT.composerKey = "";
    ensureChat();
    ensureWheel();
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
    if (raffle()) syncPresentation(raffle(), phase());
    ensurePage();
    ensureWheel();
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
      S.lastRevealed = revealedWinners(r).length;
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
    /* En la ruta del sorteo se mira en vivo; fuera, anti-egress: el reloj
       local ya dispara el refresco al cambiar de fase, así que basta
       60s con sorteo activo y 120s sin sorteo. */
    if (isSorteosRoute()) return ph === "live" ? 2000 : 5000;
    if (!raffle() || ph === "finished" || ph === "cancelled" || !ph) return 120000;
    return 60000;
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
    if (!isSorteosRoute()) { stopChat(); if (P.ctrl) P.ctrl.stop(); }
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
    if (isSorteosRoute()) { ensurePage(); ensureWheel(); }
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
      if (action === "chat-send") { e.preventDefault(); sendChat(); return; }
      if (action === "chat-delete") { e.preventDefault(); deleteChat(el.getAttribute("data-id")); return; }
      if (action === "chat-main") { e.preventDefault(); goMainProfile(); return; }
      if (action === "chat-retry") { e.preventDefault(); CHAT.error = ""; pollChat(!CHAT.loaded); return; }
      if (action === "chat-bottom") {
        e.preventDefault();
        var list = chatEl("[data-vs-chat-list]");
        if (list) list.scrollTop = list.scrollHeight;
        CHAT.newBelow = false;
        el.hidden = true;
        return;
      }
      if (action === "chat-toggle") {
        e.preventDefault();
        CHAT.collapsed = !CHAT.collapsed;
        var panel = chatEl(".vs-chat");
        if (panel) panel.classList.toggle("collapsed", CHAT.collapsed);
        el.innerHTML = icon(CHAT.collapsed ? "sparkles" : "x", 17);
        el.setAttribute("aria-label", CHAT.collapsed ? "Abrir chat" : "Plegar chat");
        if (!CHAT.collapsed) renderChatList(true);
        return;
      }
    }
    if (e.target.classList && e.target.classList.contains("vs-modal-wrap")) closeModal();
  }, true);
  document.addEventListener("submit", function (e) {
    if (e.target && e.target.matches && e.target.matches("[data-vs-chat-form]")) {
      e.preventDefault();
      sendChat();
    }
  }, true);
  document.addEventListener("input", function (e) {
    if (e.target && e.target.matches && e.target.matches("[data-vs-chat-input]")) {
      CHAT.draft = e.target.value;
      var count = chatEl("[data-vs-chat-count]");
      if (count) count.textContent = CHAT.draft.length;
    }
  }, true);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && e.target && e.target.matches &&
        e.target.matches("[data-vs-chat-input]")) {
      e.preventDefault();
      sendChat();
      return;
    }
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
    } else if (Date.now() - S.lastFetchAt < (isSorteosRoute() ? 5000 : 60000)) {
      schedulePoll(); /* vuelta rápida: el estado sigue fresco, sin pedir */
    } else {
      fetchState(); /* al volver: estado fresco y se reprograma el poll */
    }
  });
  window.addEventListener("popstate", function () {
    S._pageWaitSince = 0;
    if (S.modalFor && !modalEligible()) closeModal();
    applyUI();
    /* Solo pedir al entrar a /app/sorteos o si el estado ya tiene >60s:
       navegar por el resto de la web no genera pedidos de sorteos. */
    if (isSorteosRoute() || Date.now() - S.lastFetchAt >= 60000) fetchState();
    else schedulePoll();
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
