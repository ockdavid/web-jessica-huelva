(function () {
  "use strict";

  var M = window.MERCADO_HUELVA;
  if (!M) return;

  /* Zonas donde trabaja Jessica: el radar solo recomienda estas (datos en assets/mercado-huelva.js) */
  var ZONAS_TRABAJO = ["La Hispanidad - Verdeluz", "La Orden", "El Carmen - Cardeñas", "Fuentepiña", "Las Colonias",
    "Nuevo Parque - Los Rosales - Tráfico Pesado", "Isla Chica", "Tres Ventanas", "Las Torres - Guadalupe"];
  var enTrabajo = function (nombre) { return ZONAS_TRABAJO.indexOf(nombre) !== -1; };
  M.zonas = M.zonas.filter(function (z) { return enTrabajo(z.nombre); });
  M.anuncios = M.anuncios.filter(function (a) { return enTrabajo(a.zona); });

  /* ---------- Supuestos (editables). Datos de Jessica, noviembre 2026 ---------- */
  var ITP = 0.07;               // Andalucía
  var NOTARIA = 1300;           // notaría + registro + gestoría (€ por compra)
  var COMISIONES = 3500;        // comisiones de intermediarios (€ por compra)
  var MOBILIARIO = 4200;        // amueblar el piso para alquilar (€)
  var DESCUENTO = 0.02;         // descuento medio negociado sobre el precio anunciado
  var INTERES = 0.0325;         // hipoteca
  var PLAZO = 30;               // años
  var GASTOS_FIJOS = 200 + 150 + 360;      // IBI + seguro + comunidad (€/año)
  var GASTOS_VAR = 0.05 + 0.5 / 12 + 0.10; // mantenimiento + medio mes vacío al año + gestión del alquiler (% del alquiler)
  var GASTOS_HAB = 1500;        // por habitaciones: luz ≈875 + agua ≈425 + internet 180 (€/año); la limpieza no se incluye
  var UPLIFT_HAB = 1.25;        // por habitaciones, si la zona no tiene dato propio
  var MIN_BRUTA = { tradicional: 8, habitaciones: 11 }; // rentabilidad mínima que pide Jessica
  var CAPITAL_MIN = 30000;      // por debajo, Jessica recomienda pisos muy baratos o pueblos
  var TAM_MAX = 80;             // Jessica busca pisos de 60 a 80 m²
  var TAM_MIN = 55;             // por debajo, el capital no llega para un piso que ella compraría

  var sel = { fin: 0.9, obj: "rentabilidad", ref: 12000, mod: "tradicional" };
  var calculado = false;

  var $ = function (id) { return document.getElementById(id); };
  var miles = function (n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "."); };
  var eur = function (n) { return miles(n) + " €"; };
  var pct = function (n) { return n.toFixed(1).replace(".", ",") + " %"; };

  /* ---------- Cálculo ---------- */
  var porNombre = {};
  M.zonas.forEach(function (z) { porNombre[z.nombre] = z; });
  var factorTam = function (m2) { return m2 <= 50 ? 1.12 : m2 <= 70 ? 1.05 : m2 <= 100 ? 1 : m2 <= 130 ? 0.92 : 0.85; };

  /* Alquiler: el de un piso típico de la zona según Jessica, ajustado al tamaño */
  function rentaMensual(m2, zona) {
    var z = porNombre[zona] || {};
    var tip = z.m2Tipico || 70;
    var base = (z.alqMes || 700) / (tip * factorTam(tip));
    var r = m2 * base * factorTam(m2);
    if (sel.mod === "habitaciones" && m2 >= 55) {
      r *= z.habN && z.habPrecio && z.alqMes ? z.habN * z.habPrecio / z.alqMes : UPLIFT_HAB;
    }
    return r;
  }

  function evalua(precio, m2, zona) {
    var inversion = precio * (1 + ITP) + NOTARIA + COMISIONES + MOBILIARIO + sel.ref;
    var renta = rentaMensual(m2, zona) * 12;
    var gastos = GASTOS_FIJOS + renta * GASTOS_VAR + (sel.mod === "habitaciones" && m2 >= 55 ? GASTOS_HAB : 0);
    var hip = precio * sel.fin;
    var cuota = 0, intMedios = 0;
    if (hip > 0) {
      var i = INTERES / 12, n = PLAZO * 12;
      cuota = hip * i / (1 - Math.pow(1 + i, -n)) * 12;
      intMedios = (cuota * PLAZO - hip) / PLAZO;
    }
    return {
      inversion: inversion, rentaMes: renta / 12,
      bruta: renta / inversion * 100,
      neta: (renta - gastos - intMedios) / inversion * 100,
      cash: (renta - gastos - cuota) / 12
    };
  }

  function capitalNecesario(precio) {
    return precio * ((1 - sel.fin) + ITP) + NOTARIA + COMISIONES + MOBILIARIO + sel.ref;
  }

  function precioAlcanzable(capital) {
    // capital = (1 - fin)·P + ITP·P + notaría + comisiones + mobiliario + reforma
    var factor = (1 - sel.fin) + ITP;
    return (capital - sel.ref - NOTARIA - COMISIONES - MOBILIARIO) / factor;
  }

  function calcular(scroll) {
    var capital = +$("capital").value;
    var P = precioAlcanzable(capital);
    var cont = $("lista-barrios");
    var ofertas = $("lista-ofertas");
    cont.innerHTML = ""; ofertas.innerHTML = "";
    var aviso = capital < CAPITAL_MIN ? '<div class="sin-resultado">Con menos de ' + eur(CAPITAL_MIN) +
      ' de capital te recomendaría buscar pisos muy baratos o en pueblos de la provincia. Escríbeme y lo vemos juntos.</div>' : "";
    $("resultados").style.display = "block";
    $("multiple").hidden = true; $("multiple").innerHTML = "";
    calculado = true;

    if (P < 45000) {
      ["r-precio", "r-inv", "r-mejor", "r-cash"].forEach(function (id) { $(id).textContent = "—"; });
      $("bloque-ofertas").style.display = "none";
      cont.innerHTML = aviso || '<div class="sin-resultado">Con estos parámetros el capital se queda justo para comprar bien en Huelva. Hay opciones en zonas más asequibles y planes para llegar. Cuéntamelo por WhatsApp y lo vemos juntos.</div>';
      enlaceWhatsApp(capital, P, []);
      if (scroll) $("resultados").scrollIntoView({ behavior: "smooth" });
      return;
    }

    /* zonas */
    var zonas = M.zonas.map(function (z) {
      // el piso típico de la zona (máx. 80 m²) o el que permita el capital, si es menor
      var m2 = Math.min(P / z.precioM2, Math.min(z.m2Tipico || TAM_MAX, TAM_MAX));
      var precio = m2 * z.precioM2;
      var ev = evalua(precio, m2, z.nombre);
      return Object.assign({}, z, ev, { m2: m2, precio: precio, pisos: Math.floor(capital / capitalNecesario(precio)) });
    }).filter(function (z) { return z.m2 >= TAM_MIN; });

    var medianaPrecio = M.zonas.map(function (z) { return z.precioM2; }).sort(function (a, b) { return a - b; })[Math.floor(M.zonas.length / 2)];
    var porY = function (x, y) { return y.bruta - x.bruta; };
    if (sel.obj === "patrimonio") zonas.sort(function (x, y) { return y.precioM2 - x.precioM2; });
    else if (sel.obj === "equilibrio") {
      // zonas de precio medio-alto primero (mejor activo) y, dentro de ellas, las más rentables
      var altas = zonas.filter(function (z) { return z.precioM2 >= medianaPrecio; }).sort(porY);
      var bajas = zonas.filter(function (z) { return z.precioM2 < medianaPrecio; }).sort(porY);
      zonas = altas.concat(bajas);
    } else zonas.sort(porY);
    var top = zonas.slice(0, 3);

    if (!top.length) {
      cont.innerHTML = '<div class="sin-resultado">Con este capital no llegas a un piso de ' + TAM_MIN + ' m² o más en mis zonas. Prueba con una reforma más ligera o más financiación, o escríbeme y buscamos alternativas.</div>';
    }
    var maxY = Math.max.apply(null, top.map(function (z) { return z.bruta; }).concat([1]));
    top.forEach(function (z, i) {
      cont.insertAdjacentHTML("beforeend",
        '<div class="barrio"><div class="rank">' + (i + 1) + '</div>' +
        '<div class="info"><b>' + z.nombre + "</b><span>Piso de ~" + Math.round(z.m2) + " m² por ~" + eur(z.precio) + " · alquiler estimado " + eur(z.rentaMes) + "/mes</span>" +
        (z.pisos >= 2 ? '<span class="cumple">Tu capital da para ' + z.pisos + " pisos así</span>" : "") +
        '<span>Neta aprox. ' + pct(z.neta) + " · " + z.fuente + "</span>" +
        (z.bruta >= MIN_BRUTA[sel.mod] ? '<span class="cumple">Cumple mi mínimo del ' + MIN_BRUTA[sel.mod] + " % bruto</span>" : "") + "</div>" +
        '<div class="rent"><div class="pct">' + pct(z.bruta) + '</div><div class="lab">rent. bruta</div></div>' +
        '<div class="bar" aria-hidden="true"><i style="width:' + Math.max(8, z.bruta / maxY * 100) + '%"></i></div></div>');
    });

    if (aviso) cont.insertAdjacentHTML("afterbegin", aviso);

    /* resumen */
    var mejor = top[0];
    if (mejor) {
      var bestY = Math.max.apply(null, top.map(function (z) { return z.bruta; }));
      var ref = top.filter(function (z) { return z.bruta === bestY; })[0] || mejor;
      $("r-precio").textContent = eur(ref.precio);
      $("r-inv").textContent = eur(ref.inversion);
      $("r-mejor").textContent = pct(bestY);
      var c = ref.cash;
      $("r-cash").textContent = (c >= 0 ? "+" : "−") + eur(Math.abs(c)) + "/mes";
      $("r-cash").className = "n " + (c >= 0 ? "verde" : "neg");
    } else {
      ["r-precio", "r-inv", "r-mejor", "r-cash"].forEach(function (id) { $(id).textContent = "—"; });
      $("r-precio").textContent = eur(P);
    }

    compraMultiple(capital, top);

    /* ejemplos reales */
    var neg = function (a) { return a.precio * (1 - DESCUENTO); };
    var ex = M.anuncios.filter(function (a) { return !a.ocupada && neg(a) <= P && neg(a) >= P * 0.5 && a.tipo !== "Chalet adosado"; })
      .map(function (a) {
        var zona = porNombre[a.zona];
        var ev = evalua(neg(a), a.m2, a.zona);
        return Object.assign({}, a, ev, { zp: zona ? zona.precioM2 : 0 });
      });
    if (sel.obj === "patrimonio") ex.sort(function (a, b) { return b.zp - a.zp || b.bruta - a.bruta; });
    else if (sel.obj === "equilibrio") ex = ex.filter(function (a) { return a.zp >= medianaPrecio; }).sort(function (a, b) { return b.bruta - a.bruta; });
    else ex.sort(function (a, b) { return b.bruta - a.bruta; });
    ex = ex.slice(0, 4);

    $("bloque-ofertas").style.display = ex.length ? "block" : "none";
    ex.forEach(function (a) {
      var datos = [a.m2 + " m²", a.hab ? a.hab + " hab." : "Estudio"];
      if (a.asc === 1) datos.push("Con ascensor"); else if (a.asc === 0) datos.push("Sin ascensor");
      if (a.garaje) datos.push("Garaje");
      ofertas.insertAdjacentHTML("beforeend",
        '<article class="oferta"><span class="zona">' + a.zona + "</span>" +
        "<h4>" + (a.tipo === "Piso" ? "Piso" : a.tipo) + " de " + a.m2 + " m²</h4>" +
        '<div class="datos">' + datos.map(function (d) { return "<span>" + d + "</span>"; }).join("") + "</div>" +
        '<div class="linea"><div class="precio">' + eur(a.precio) + " <small>" + eur(a.precio / a.m2) + "/m²</small></div>" +
        '<div class="y">' + pct(a.bruta) + " bruta</div></div></article>");
    });

    enlaceWhatsApp(capital, P, top);
    if (scroll) $("resultados").scrollIntoView({ behavior: "smooth" });
  }

  /* Estrategia avanzada: repartir el capital en varios pisos de las mejores zonas */
  function compraMultiple(capital, top) {
    var box = $("multiple");
    if (!top.length || top[0].pisos < 2) return;
    var restante = capital, cartera = [];
    for (var i = 0; cartera.length < 10; i++) {
      var z = top[i % top.length];
      if (capitalNecesario(z.precio) > restante) {
        z = top.filter(function (t) { return capitalNecesario(t.precio) <= restante; })[0];
        if (!z) break;
      }
      cartera.push(z);
      restante -= capitalNecesario(z.precio);
    }
    if (cartera.length < 2) return;
    var suma = function (k) { return cartera.reduce(function (a, z) { return a + z[k]; }, 0); };
    var inv = suma("inversion"), alq = suma("rentaMes"), cash = suma("cash");
    var hip = cartera.reduce(function (a, z) { return a + z.precio * sel.fin; }, 0);
    var porZona = {};
    cartera.forEach(function (z) { porZona[z.nombre] = (porZona[z.nombre] || 0) + 1; });
    var reparto = Object.keys(porZona).map(function (n) {
      return "<li><b>" + porZona[n] + (porZona[n] > 1 ? " pisos" : " piso") + "</b> en " + n + "</li>";
    }).join("");
    var txt = "Hola Jessica, he usado el radar de inversión. Tengo " + eur(capital) + " de capital y me interesa la compra múltiple: " +
      cartera.length + " pisos (" + Object.keys(porZona).map(function (n) { return porZona[n] + " en " + n; }).join(", ") + "). ¿Lo estudiamos?";
    box.innerHTML =
      '<span class="multi-tag">Estrategia avanzada</span>' +
      "<h3>Con tu capital puedes comprar <em>" + cartera.length + " pisos</em>, no solo uno</h3>" +
      "<p>Repartir el capital en varios pisos de distintas zonas multiplica los ingresos y reparte el riesgo: si un piso se queda vacío, los demás siguen pagando.</p>" +
      '<div class="multi-cifras">' +
      "<div><small>Pisos</small><b>" + cartera.length + "</b></div>" +
      "<div><small>Alquiler total</small><b>" + eur(alq) + "/mes</b></div>" +
      "<div><small>Cash flow total</small><b>" + (cash >= 0 ? "+" : "−") + eur(Math.abs(cash)) + "/mes</b></div>" +
      "<div><small>Rentabilidad bruta media</small><b>" + pct(alq * 12 / inv * 100) + "</b></div></div>" +
      '<ul class="multi-reparto">' + reparto + "</ul>" +
      '<p class="multi-nota">Inversión total ≈ ' + eur(inv) + (hip > 0 ? ", con unas hipotecas que suman ≈ " + eur(hip) + ". Cada compra necesita su financiación: lo estudiamos según tu perfil." : ".") + "</p>" +
      '<a class="btn btn-light" target="_blank" rel="noopener" href="https://wa.me/34641178391?text=' + encodeURIComponent(txt) + '">Quiero estudiar una compra múltiple</a>';
    box.hidden = false;
  }

  function enlaceWhatsApp(capital, P, top) {
    var fin = sel.fin === 0 ? "al contado" : "con hipoteca del " + Math.round(sel.fin * 100) + " %";
    var obj = { rentabilidad: "máxima rentabilidad", equilibrio: "equilibrio", patrimonio: "buen activo / patrimonio" }[sel.obj];
    var txt = "Hola Jessica, he usado el radar de inversión de tu web. Tengo " + eur(capital) + " de capital, compraría " + fin + ", busco " + obj +
      " y alquilaría " + (sel.mod === "habitaciones" ? "por habitaciones" : "de forma tradicional") + ". Precio alcanzable: " + eur(Math.max(P, 0)) +
      (top.length ? ". Zonas sugeridas: " + top.map(function (z) { return z.nombre; }).join(", ") : "") + ". Me gustaría hablar contigo.";
    $("wa-perfil").href = "https://wa.me/34641178391?text=" + encodeURIComponent(txt);
  }

  /* ---------- Controles ---------- */
  function pintaCapital() { $("capital-val").textContent = eur(+$("capital").value); }
  $("capital").addEventListener("input", function () { pintaCapital(); if (calculado) calcular(false); });
  pintaCapital();

  function grupo(id, clave, parse) {
    var cont = $(id);
    cont.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      Array.prototype.forEach.call(cont.querySelectorAll("button"), function (x) { x.classList.remove("activo"); x.removeAttribute("aria-pressed"); });
      b.classList.add("activo"); b.setAttribute("aria-pressed", "true");
      sel[clave] = parse(b);
      if (calculado) calcular(false);
    });
  }
  grupo("financiacion", "fin", function (b) { return parseFloat(b.dataset.fin); });
  grupo("objetivo", "obj", function (b) { return b.dataset.obj; });
  grupo("reforma", "ref", function (b) { return parseFloat(b.dataset.ref); });
  grupo("modelo", "mod", function (b) { return b.dataset.mod; });

  $("btn-calcular").addEventListener("click", function () { calcular(true); });
})();
