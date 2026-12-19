/* TravelOS: camada de acesso do site (excursões e, depois, montador).
 * As telas falam só com estas funções, nunca com tabelas, portais ou IA.
 * Modos (definidos em /js/travelos-config.js, gerado pelo build, sem segredos):
 *   "whatsapp" (padrão): sem servidor. Monta o pedido e entrega pelo WhatsApp da Tavi.
 *   "api": usa a API da agência, capacidade por capacidade (config.capabilities).
 *   "demo": só para prévia local. O build impede publicar neste modo.
 * Contrato proposto pelo Codex (LEIA-PRIMEIRO.md, seção 3): /v1/catalog, /v1/departures,
 * /v1/quotes/preview, /v1/requests, /v1/proposals/{id}. Dinheiro em inteiro na menor
 * unidade + moeda ISO; datas locais YYYY-MM-DD; valor desconhecido = null.
 */
(function (w) {
  'use strict';
  var C = w.TRAVELOS_CONFIG || { mode: 'whatsapp', capabilities: {} };
  var CAP = C.capabilities || {};
  var TIMEOUT_MS = 15000;

  function can(cap) { return C.mode === 'api' && !!C.apiBase && CAP[cap] === true; }

  function uuid() {
    if (w.crypto && w.crypto.randomUUID) return w.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  // Erros normalizados para as telas: 409 conflito/nova tarifa, 410 expirado,
  // 422 dados inválidos por campo, 429 limite, 503 indisponível, timeout = resultado desconhecido.
  function http(method, path, body, headers) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;
    var h = { 'Accept': 'application/json' };
    if (body) h['Content-Type'] = 'application/json';
    for (var k in (headers || {})) h[k] = headers[k];
    return fetch(C.apiBase.replace(/\/$/, '') + path, {
      method: method, headers: h, body: body ? JSON.stringify(body) : undefined,
      signal: ctrl ? ctrl.signal : undefined, credentials: 'omit'
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.text().then(function (t) {
        var data = null; try { data = t ? JSON.parse(t) : null; } catch (e) { data = null; }
        if (r.ok) return { ok: true, status: r.status, data: data };
        return { ok: false, status: r.status, error: errorKind(r.status), data: data };
      });
    }, function () {
      if (timer) clearTimeout(timer);
      return { ok: false, status: 0, error: 'unknown' };
    });
  }

  function errorKind(s) {
    return ({ 409: 'conflict', 410: 'expired', 422: 'invalid', 429: 'rate_limited', 503: 'unavailable' })[s] || (s >= 500 ? 'unavailable' : 'error');
  }

  function waLink(text) {
    return 'https://wa.me/' + C.waNumber + '?text=' + encodeURIComponent(text);
  }

  var api = {
    config: C,
    can: can,
    newIdempotencyKey: uuid,
    waLink: waLink,

    /* Envia um pedido explícito (interesse em excursão, pedido de cotação).
     * Mesmo envio lógico = mesma idempotencyKey (duplo clique ou nova tentativa não duplica).
     * Em timeout (resultado desconhecido) consulta o mesmo pedido antes de repetir. */
    submitRequest: function (payload, idempotencyKey) {
      if (C.mode === 'demo') {
        return Promise.resolve({ ok: true, demo: true, data: { public_reference: 'DEMO-' + idempotencyKey.slice(0, 6).toUpperCase(), status: 'received', booked: false, payment_required: false, test_only: true } });
      }
      if (!can('requests')) return Promise.resolve({ ok: false, error: 'no_api' });
      return http('POST', '/v1/requests', payload, { 'Idempotency-Key': idempotencyKey }).then(function (res) {
        if (res.ok || res.error !== 'unknown') return res;
        return http('GET', '/v1/requests/by-key/' + encodeURIComponent(idempotencyKey)).then(function (chk) {
          return chk.ok ? chk : res;
        });
      });
    },

    /* Montador (próxima etapa): prévia de cotação sem contato. O navegador nunca manda preço. */
    previewQuote: function (choices) {
      if (!can('quotes')) return Promise.resolve({ ok: false, error: 'no_api' });
      return http('POST', '/v1/quotes/preview', choices);
    },

    getDepartures: function (productId) {
      if (!can('departures')) return Promise.resolve({ ok: false, error: 'no_api' });
      return http('GET', '/v1/departures?product=' + encodeURIComponent(productId));
    },

    /* Métrica só após confirmação do servidor (clique no WhatsApp já é medido pelo site como whatsapp_click). */
    track: function (name, params) {
      try { if (w.gtag) w.gtag('event', name, params || {}); } catch (e) {}
    }
  };

  /* Preferências não pessoais na sessão, com expiração e opção de limpar. */
  api.session = {
    TTL_MS: 2 * 60 * 60 * 1000,
    load: function (key) {
      try {
        var raw = w.sessionStorage.getItem(key); if (!raw) return null;
        var o = JSON.parse(raw);
        if (!o || !o.savedAt || Date.now() - o.savedAt > api.session.TTL_MS) { w.sessionStorage.removeItem(key); return null; }
        return o.data;
      } catch (e) { return null; }
    },
    save: function (key, data) {
      try { w.sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data: data })); } catch (e) {}
    },
    clear: function (key) { try { w.sessionStorage.removeItem(key); } catch (e) {} }
  };

  w.TravelOS = api;
})(window);
