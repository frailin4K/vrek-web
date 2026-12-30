/* ============================================================================
   VREK · Ruleta en vivo (componente compartido sorteo real + prueba)
   Presentación pura: el ganador ya viene decidido del servidor; spinTo()
   solo aterriza la rueda exactamente en ese ganador. Sin audio: el sonido
   se sugiere con luces, puntero que vibra y ecualizador visual.
   API: VrekRuleta.mount(el, {entries, prizeLabel, statusText}) -> controller
     entries: [{id, label (@user), sub (correo medio censurado)}]
     controller: setEntries, setPrize, setStatus, suspense(), spinTo(id),
                 landStatic(id), celebrate(winner), stop(), destroy()
   ============================================================================ */
(function () {
  "use strict";
  if (window.VrekRuleta && window.VrekRuleta.__loaded) return;
  var REDUCED = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var COLORS = ["#c40e1a", "#5b2ea6", "#1450b4", "#c7510a", "#0b7a6e", "#8a5a00",
                "#a4136e", "#2743c7", "#7a1fa2", "#00695c", "#b23a0a", "#334155"];

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  var CSS = [
    ".vrk{position:relative;width:min(540px,100%);margin:0 auto;text-align:center;color:#fff}",
    ".vrk-stage{position:relative;width:min(500px,88vw);aspect-ratio:1;margin:0 auto}",
    ".vrk-glow{position:absolute;inset:-7%;border-radius:50%;pointer-events:none;",
    " background:radial-gradient(circle,rgba(229,9,20,.38),rgba(139,61,255,.16) 48%,transparent 68%);",
    " filter:blur(6px);opacity:.75;transition:opacity .5s ease}",
    ".vrk.spinning .vrk-glow{opacity:1;animation:vrkPulse 1.15s ease-in-out infinite}",
    ".vrk.won .vrk-glow{background:radial-gradient(circle,rgba(255,196,0,.5),rgba(229,9,20,.22) 52%,transparent 70%);opacity:1}",
    "@keyframes vrkPulse{50%{transform:scale(1.045);opacity:.82}}",
    ".vrk-rim{position:absolute;inset:0;border-radius:50%;",
    " background:conic-gradient(from 210deg,#3a3a44,#14141a 18%,#4a4a56 34%,#101016 52%,#3d3d48 70%,#121218 86%,#3a3a44);",
    " box-shadow:0 34px 80px rgba(0,0,0,.62),0 0 0 1px rgba(255,255,255,.14),inset 0 2px 3px rgba(255,255,255,.35),inset 0 -14px 28px rgba(0,0,0,.65)}",
    ".vrk-bulbs{position:absolute;inset:0;pointer-events:none}",
    ".vrk-bulb{position:absolute;left:50%;top:50%;width:11px;height:11px;margin:-5.5px;border-radius:50%;",
    " background:#2a2a33;box-shadow:inset 0 1px 2px rgba(255,255,255,.35);transition:background .12s ease,box-shadow .12s ease}",
    ".vrk-bulb.on{background:#ffd60a;box-shadow:0 0 12px 3px rgba(255,196,0,.75),0 0 26px 6px rgba(255,90,31,.4)}",
    ".vrk-bulb.on.red{background:#ff3340;box-shadow:0 0 12px 3px rgba(229,9,20,.8),0 0 26px 6px rgba(229,9,20,.45)}",
    ".vrk-wheel{position:absolute;inset:4.6%;border-radius:50%;overflow:hidden;will-change:transform;",
    " box-shadow:inset 0 0 0 2px rgba(255,255,255,.16),inset 0 18px 34px rgba(255,255,255,.10),inset 0 -26px 44px rgba(0,0,0,.55)}",
    ".vrk-seg-label{position:absolute;inset:0;pointer-events:none}",
    ".vrk-seg-label span{position:absolute;left:50%;top:9%;transform:translateX(-50%) rotate(90deg);",
    " transform-origin:center;width:min(158px,40vw);text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;",
    " font-size:clamp(11px,2.6vw,15px);font-weight:900;letter-spacing:.01em;color:#fff;",
    " text-shadow:0 1px 3px rgba(0,0,0,.75),0 0 10px rgba(0,0,0,.45)}",
    ".vrk-wheel::after{content:'';position:absolute;inset:0;border-radius:50%;pointer-events:none;",
    " background:radial-gradient(circle at 50% 42%,transparent 52%,rgba(0,0,0,.38) 100%),",
    " linear-gradient(115deg,rgba(255,255,255,.14),transparent 34%)}",
    ".vrk-winarc{position:absolute;inset:0;border-radius:50%;opacity:0;transition:opacity .45s ease;pointer-events:none}",
    ".vrk.won .vrk-winarc{opacity:1}",
    ".vrk-hub{position:absolute;left:50%;top:50%;width:27%;aspect-ratio:1;transform:translate(-50%,-50%);",
    " border-radius:50%;display:grid;place-items:center;text-align:center;z-index:4;",
    " background:radial-gradient(circle at 38% 30%,#34343f,#14141a 62%,#0a0a0f);",
    " border:2px solid rgba(255,255,255,.2);",
    " box-shadow:0 14px 34px rgba(0,0,0,.6),inset 0 2px 3px rgba(255,255,255,.3),0 0 0 7px rgba(8,8,11,.55)}",
    ".vrk-hub b{display:block;font-size:clamp(24px,6vw,38px);font-weight:950;letter-spacing:.06em;line-height:1}",
    ".vrk-hub b i{font-style:normal;color:#e50914}",
    ".vrk-hub small{display:block;margin-top:5px;font-size:clamp(9px,2vw,11px);font-weight:900;",
    " letter-spacing:.16em;text-transform:uppercase;color:#ffb3ab;padding:0 12%}",
    ".vrk.won .vrk-hub{border-color:rgba(255,196,0,.75);box-shadow:0 14px 34px rgba(0,0,0,.6),0 0 34px rgba(255,196,0,.45),0 0 0 7px rgba(8,8,11,.55)}",
    ".vrk-pointer{position:absolute;left:50%;top:-1.5%;transform:translateX(-50%);z-index:6;",
    " width:0;height:0;border-left:17px solid transparent;border-right:17px solid transparent;",
    " border-top:30px solid #ffd60a;filter:drop-shadow(0 5px 8px rgba(0,0,0,.55));transform-origin:50% 0}",
    ".vrk-pointer::before{content:'';position:absolute;left:-8px;top:-38px;width:16px;height:16px;border-radius:50%;",
    " background:radial-gradient(circle at 35% 30%,#fff3b0,#ffd60a 55%,#b8860b);box-shadow:0 3px 8px rgba(0,0,0,.5)}",
    ".vrk-pointer.tick{animation:vrkTick .16s ease}",
    "@keyframes vrkTick{35%{transform:translateX(-50%) rotate(-13deg)}70%{transform:translateX(-50%) rotate(6deg)}}",
    ".vrk-caption{margin-top:22px;min-height:86px}",
    ".vrk-prize{display:inline-flex;align-items:center;gap:8px;padding:7px 15px;border-radius:999px;",
    " border:1px solid rgba(255,196,0,.5);background:rgba(255,196,0,.1);color:#ffd60a;",
    " font-size:12.5px;font-weight:900;letter-spacing:.1em;text-transform:uppercase}",
    ".vrk-status{margin:13px auto 0;color:#e8e9ee;font-size:clamp(16px,2.6vw,20px);font-weight:850;line-height:1.35;max-width:520px}",
    ".vrk-status .vrk-dots i{display:inline-block;width:6px;height:6px;margin-left:5px;border-radius:50%;background:#ff5a4d;animation:vrkDot 1s ease-in-out infinite}",
    ".vrk-status .vrk-dots i:nth-child(2){animation-delay:.18s}.vrk-status .vrk-dots i:nth-child(3){animation-delay:.36s}",
    "@keyframes vrkDot{50%{opacity:.25;transform:translateY(-3px)}}",
    ".vrk-winner-at{display:none;margin-top:6px;font-size:clamp(34px,7.5vw,56px);font-weight:950;",
    " letter-spacing:-.02em;line-height:1.05;overflow-wrap:anywhere;",
    " background:linear-gradient(100deg,#fff7cc,#ffd60a 45%,#ff9d00);",
    " -webkit-background-clip:text;background-clip:text;color:transparent;",
    " filter:drop-shadow(0 8px 26px rgba(255,170,0,.35))}",
    ".vrk.won .vrk-winner-at{display:block;animation:vrkPop .65s cubic-bezier(.2,1.45,.4,1) both}",
    "@keyframes vrkPop{from{opacity:0;transform:translateY(16px) scale(.92)}to{opacity:1;transform:none}}",
    ".vrk-winner-sub{display:none;margin-top:7px;color:#c7cbd6;font-size:15px;font-weight:700}",
    ".vrk.won .vrk-winner-sub{display:block}",
    ".vrk-eq{display:flex;gap:4px;align-items:flex-end;justify-content:center;height:22px;margin-top:14px;opacity:0;transition:opacity .3s ease}",
    ".vrk.spinning .vrk-eq{opacity:1}",
    ".vrk-eq i{width:5px;border-radius:3px;background:linear-gradient(180deg,#ffd60a,#e50914);height:20%;transition:height .09s linear}",
    ".vrk-confetti{position:absolute;inset:-4% -10%;overflow:hidden;pointer-events:none;z-index:7}",
    ".vrk-confetti i{position:absolute;top:-16px;width:9px;height:14px;border-radius:2px;opacity:0;",
    " animation:vrkFall var(--vrk-d,3.2s) cubic-bezier(.2,.7,.4,1) var(--vrk-delay,0s) forwards}",
    "@keyframes vrkFall{0%{opacity:0;transform:translate(0,-12px) rotate(0)}12%{opacity:1}",
    " 100%{opacity:0;transform:translate(var(--vrk-x,0),620px) rotate(var(--vrk-r,540deg))}}",
    "@media(max-width:560px){.vrk-caption{min-height:76px}.vrk-pointer{border-left-width:13px;border-right-width:13px;border-top-width:24px}}",
    "@media(prefers-reduced-motion:reduce){.vrk.spinning .vrk-glow,.vrk-status .vrk-dots i,",
    " .vrk.won .vrk-winner-at,.vrk-pointer.tick{animation:none!important}",
    " .vrk-confetti,.vrk-eq{display:none}}"
  ].join("\n");

  function injectCSS() {
    if (document.getElementById("vrek-ruleta-css")) return;
    var st = document.createElement("style");
    st.id = "vrek-ruleta-css";
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  function normEntries(list) {
    var out = (Array.isArray(list) ? list : []).filter(Boolean).map(function (e, i) {
      if (typeof e === "string") e = { label: e };
      return {
        id: String(e.id != null ? e.id : (e.label || i)),
        label: String(e.label || e.username || e.email_masked || "Finalista"),
        sub: String(e.sub || e.email_masked || "")
      };
    });
    if (!out.length) {
      out = ["?", "?", "?", "?", "?", "?"].map(function (q, i) {
        return { id: "vacio-" + i, label: "· · ·", sub: "" };
      });
    }
    if (out.length === 1) {
      out = [out[0], { id: "__suerte", label: "¡Suerte!", sub: "" },
             out[0], { id: "__vrek", label: "VREK", sub: "" }];
      out[2] = { id: out[0].id + "-bis", label: out[0].label, sub: out[0].sub };
    }
    return out;
  }

  function mount(el, opts) {
    injectCSS();
    opts = opts || {};
    var entries = normEntries(opts.entries);
    var rotation = 0, velocity = 0, raf = null, mode = "idle"; // idle|suspense|landing
    var bulbTimer = null, bulbPhase = 0, lastSeg = -1, destroyed = false;
    var landResolve = null;

    el.innerHTML =
      '<div class="vrk" role="img" aria-label="Ruleta del sorteo">' +
        '<div class="vrk-stage">' +
          '<div class="vrk-glow"></div><div class="vrk-rim"></div>' +
          '<div class="vrk-wheel" data-vrk-wheel></div>' +
          '<div class="vrk-bulbs" data-vrk-bulbs aria-hidden="true"></div>' +
          '<div class="vrk-pointer" data-vrk-pointer aria-hidden="true"></div>' +
          '<div class="vrk-hub"><div><b>VREK<i>.</i></b><small data-vrk-hub></small></div></div>' +
          '<div class="vrk-confetti" data-vrk-confetti aria-hidden="true"></div>' +
        "</div>" +
        '<div class="vrk-caption">' +
          '<span class="vrk-prize" data-vrk-prize></span>' +
          '<div class="vrk-winner-at" data-vrk-winner-at></div>' +
          '<div class="vrk-winner-sub" data-vrk-winner-sub></div>' +
          '<p class="vrk-status" data-vrk-status></p>' +
          '<div class="vrk-eq" aria-hidden="true">' +
            "<i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>" +
          "</div>" +
        "</div>" +
      "</div>";
    var root = el.querySelector(".vrk");
    var wheel = el.querySelector("[data-vrk-wheel]");
    var bulbsBox = el.querySelector("[data-vrk-bulbs]");
    var pointer = el.querySelector("[data-vrk-pointer]");
    var eqBars = Array.prototype.slice.call(el.querySelectorAll(".vrk-eq i"));

    var bulbs = [];
    for (var i = 0; i < 24; i++) {
      var b = document.createElement("i");
      b.className = "vrk-bulb" + (i % 2 ? " red" : "");
      b.style.transform = "rotate(" + (i * 15) + "deg) translateY(calc(min(500px,88vw) / -2 + 12px))";
      bulbsBox.appendChild(b);
      bulbs.push(b);
    }
    function paintBulbs() {
      bulbs.forEach(function (bulb, idx) {
        var on;
        if (mode === "idle" && !root.classList.contains("won")) on = idx % 4 === bulbPhase % 4;
        else on = (idx + bulbPhase) % 2 === 0;
        bulb.classList.toggle("on", on);
      });
    }
    function startBulbs(fast) {
      clearInterval(bulbTimer);
      bulbTimer = setInterval(function () { bulbPhase++; paintBulbs(); }, fast ? 130 : 420);
      paintBulbs();
    }

    function segAngle() { return 360 / entries.length; }
    function paintWheel() {
      var seg = segAngle(), stops = [], labels = "";
      entries.forEach(function (e, idx) {
        var a0 = idx * seg, a1 = a0 + seg;
        stops.push(COLORS[idx % COLORS.length] + " " + a0 + "deg " + (a1 - 0.7) + "deg");
        stops.push("rgba(5,5,8,.85) " + (a1 - 0.7) + "deg " + a1 + "deg");
        labels += '<div class="vrk-seg-label" style="transform:rotate(' + (a0 + seg / 2) + 'deg)">' +
          "<span>" + esc(e.label) + "</span></div>";
      });
      wheel.style.background = "conic-gradient(from 0deg," + stops.join(",") + ")";
      wheel.innerHTML = '<div class="vrk-winarc" data-vrk-winarc></div>' + labels;
      applyRotation();
    }
    function applyRotation() {
      wheel.style.transform = "rotate(" + rotation + "deg)";
    }
    function currentSeg() {
      var seg = segAngle();
      var atPointer = ((-(rotation % 360)) % 360 + 360) % 360;
      return Math.floor(atPointer / seg) % entries.length;
    }
    function tickFx(speed) {
      var seg = currentSeg();
      if (seg !== lastSeg) {
        lastSeg = seg;
        if (!REDUCED && speed > 25) {
          pointer.classList.remove("tick");
          void pointer.offsetWidth;
          pointer.classList.add("tick");
        }
      }
      var level = Math.min(1, Math.abs(speed) / 620);
      eqBars.forEach(function (bar, idx) {
        var wave = 0.25 + 0.75 * Math.abs(Math.sin(Date.now() / 130 + idx * 1.15));
        bar.style.height = Math.round(12 + level * wave * 88) + "%";
      });
    }

    function setPrize(text) {
      var p = el.querySelector("[data-vrk-prize]");
      p.textContent = text || "";
      p.style.display = text ? "" : "none";
      el.querySelector("[data-vrk-hub]").textContent = text || "Sorteo en vivo";
    }
    function setStatus(html) {
      el.querySelector("[data-vrk-status]").innerHTML = html || "";
    }
    function clearWinner() {
      root.classList.remove("won");
      el.querySelector("[data-vrk-winner-at]").textContent = "";
      el.querySelector("[data-vrk-winner-sub]").textContent = "";
    }
    function showWinner(entry) {
      root.classList.add("won");
      el.querySelector("[data-vrk-winner-at]").textContent = entry.label;
      el.querySelector("[data-vrk-winner-sub]").textContent =
        entry.sub && entry.sub !== entry.label ? entry.sub : "";
      var arc = wheel.querySelector("[data-vrk-winarc]");
      if (arc) {
        var idx = entries.indexOf(entry), seg = segAngle();
        arc.style.background = "conic-gradient(from 0deg,transparent 0deg " + (idx * seg) +
          "deg,rgba(255,214,10,.42) " + (idx * seg) + "deg " + ((idx + 1) * seg) +
          "deg,transparent " + ((idx + 1) * seg) + "deg 360deg)";
      }
      startBulbs(true);
      confetti();
    }
    function confetti() {
      if (REDUCED) return;
      var box = el.querySelector("[data-vrk-confetti]");
      var colors = ["#ffd60a", "#e50914", "#ff5a1f", "#ffffff", "#8b3dff"];
      var html = "";
      for (var i = 0; i < 44; i++) {
        html += '<i style="left:' + (Math.random() * 100) + "%;background:" +
          colors[i % colors.length] +
          ";--vrk-x:" + Math.round((Math.random() - 0.5) * 240) + "px" +
          ";--vrk-r:" + Math.round(360 + Math.random() * 540) + "deg" +
          ";--vrk-d:" + (2.4 + Math.random() * 1.5).toFixed(2) + "s" +
          ";--vrk-delay:" + (Math.random() * 0.4).toFixed(2) + 's"></i>';
      }
      box.innerHTML = html;
      setTimeout(function () { box.innerHTML = ""; }, 4600);
    }

    function stopRaf() { if (raf) cancelAnimationFrame(raf); raf = null; }

    function suspense() {
      if (destroyed || mode === "landing") return;
      clearWinner();
      mode = "suspense";
      root.classList.add("spinning");
      startBulbs(true);
      if (REDUCED) { setStatus("Girando la ruleta…"); return; }
      stopRaf();
      var last = performance.now();
      function frame(now) {
        if (destroyed || mode !== "suspense") return;
        var dt = Math.min(50, now - last) / 1000; last = now;
        velocity += (560 - velocity) * Math.min(1, dt * 1.6); // acelera suave
        rotation += velocity * dt;
        applyRotation(); tickFx(velocity);
        raf = requestAnimationFrame(frame);
      }
      raf = requestAnimationFrame(frame);
    }

    function findEntry(idOrLabel) {
      var key = String(idOrLabel && idOrLabel.id != null ? idOrLabel.id : idOrLabel);
      var found = entries.filter(function (e) { return e.id === key; })[0] ||
                  entries.filter(function (e) { return e.label === key; })[0] ||
                  entries.filter(function (e) { return e.sub === key; })[0];
      return found || entries[0];
    }

    /* Aterriza exactamente en el ganador decidido por el servidor. */
    function spinTo(idOrLabel, spinOpts) {
      spinOpts = spinOpts || {};
      var entry = findEntry(idOrLabel);
      clearWinner();
      mode = "landing";
      root.classList.add("spinning");
      startBulbs(true);
      var seg = segAngle(), idx = entries.indexOf(entry);
      var center = idx * seg + seg / 2;               // centro del segmento
      var targetMod = ((360 - center) % 360 + 360) % 360; // rotación que lo pone arriba
      var curMod = ((rotation % 360) + 360) % 360;
      var delta = ((targetMod - curMod) % 360 + 360) % 360;
      var turns = spinOpts.turns != null ? spinOpts.turns : 5;
      var from = rotation;
      var to = rotation + turns * 360 + delta;
      var duration = REDUCED ? 0 : (spinOpts.duration || 6800);
      stopRaf();
      return new Promise(function (resolve) {
        landResolve = resolve;
        var finished = false;
        function finishOnce() {
          if (finished) return;
          finished = true;
          rotation = to; velocity = 0; applyRotation();
          finish(entry);
        }
        /* Seguro: si el navegador frena rAF (pestaña oculta/webview),
           la revelación no se queda colgada: aterriza igual. */
        if (duration) setTimeout(finishOnce, duration + 700);
        if (!duration) {
          rotation = to; velocity = 0; applyRotation();
          finish(entry); return;
        }
        var t0 = performance.now();
        function frame(now) {
          if (destroyed) { resolve(entry); return; }
          var t = Math.min(1, (now - t0) / duration);
          // Desaceleración larga con pausa de suspenso al final.
          var eased = 1 - Math.pow(1 - t, 4.2);
          var prev = rotation;
          rotation = from + (to - from) * eased;
          velocity = (rotation - prev) * 60;
          applyRotation(); tickFx(velocity);
          if (t < 1) { raf = requestAnimationFrame(frame); return; }
          finishOnce();
        }
        raf = requestAnimationFrame(frame);
      });
      function finish(winner) {
        mode = "idle";
        root.classList.remove("spinning");
        showWinner(winner);
        if (landResolve) { var r = landResolve; landResolve = null; r(winner); }
      }
    }

    function landStatic(idOrLabel) {
      var entry = findEntry(idOrLabel);
      stopRaf(); mode = "idle"; velocity = 0;
      root.classList.remove("spinning");
      var seg = segAngle(), idx = entries.indexOf(entry);
      rotation = ((360 - (idx * seg + seg / 2)) % 360 + 360) % 360;
      applyRotation();
      showWinner(entry);
      return entry;
    }

    paintWheel();
    setPrize(opts.prizeLabel || "");
    setStatus(opts.statusText || "");
    startBulbs(false);

    return {
      setEntries: function (list) {
        var keep = rotation;
        entries = normEntries(list);
        paintWheel();
        rotation = keep; applyRotation();
      },
      setPrize: setPrize,
      setStatus: setStatus,
      suspense: suspense,
      spinTo: spinTo,
      landStatic: landStatic,
      celebrate: function (entry) { showWinner(findEntry(entry)); },
      clearWinner: clearWinner,
      stop: function () {
        stopRaf(); mode = "idle"; velocity = 0;
        root.classList.remove("spinning"); startBulbs(false);
      },
      isSpinning: function () { return mode !== "idle"; },
      destroy: function () {
        destroyed = true; stopRaf(); clearInterval(bulbTimer);
        if (landResolve) { landResolve(null); landResolve = null; }
      }
    };
  }

  window.VrekRuleta = { __loaded: true, mount: mount };
})();
