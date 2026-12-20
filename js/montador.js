/* TravelOS: Monte sua viagem (pedido de cotação individual, em etapas).
 * Usa só window.TravelOS (travelos-api.js). Não calcula preço: o motor de cotações é do servidor.
 * Modo whatsapp: mostra valores de referência por adulto dos passeios (catálogo público) e
 * "A confirmar pela equipe" para o resto. Nunca soma total com item sem valor, moeda diferente ou referência. */
(function () {
  'use strict';
  var T = window.TravelOS, root = document.getElementById('mv-app'), cat = document.getElementById('mv-data');
  if (!T || !root || !cat) return;
  var C = JSON.parse(cat.textContent); // {tours:[...], regioes:[...]}
  var KEY = 'tvx-montador';
  var API = T.can('requests') || T.config.mode === 'demo';
  var TODAY = new Date(); TODAY.setHours(0, 0, 0, 0);
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var SERV = [['hotel', 'Hotel'], ['aereo', 'Aéreo'], ['transfer', 'Traslado'], ['passeios', 'Passeios'], ['seguro', 'Seguro viagem'], ['chip', 'Chip ou eSIM'], ['carro', 'Carro'], ['outros', 'Outro serviço']];
  var TOUR = {}; C.tours.forEach(function (t) { TOUR[t.slug] = t; });

  var blank = function () {
    return {
      step: 'viagem', dest: 'cancun', dest_txt: '', origem: '', datas: 'exatas', ida: '', volta: '', mes: '', ano: '', noites: 7, moeda: 'BRL',
      quartos: [{ ad: 2, cr: [] }],
      serv: { hotel: true, aereo: true, transfer: true, passeios: false, seguro: false, chip: false, carro: false, outros: false },
      tem_hotel: false, tem_voo: false,
      p: { regime: '', zona: '', categoria: '', cancel: '', camas: '', aero: '', bagagem: '', conexoes: '', trf: 'ida_volta', malas: '', carro_ret: '', carro_dev: '', carro_idade: '', chip_dados: '', chip_esim: '', outros_txt: '' },
      tours: {}, orc_valor: '', orc_base: 'pessoa', obs: ''
    };
  };
  var S = Object.assign(blank(), T.session.load(KEY) || {});
  var contato = { nome: '', meio: 'whatsapp', valor: '', autoriza: false, marketing: false };
  var envio = { key: null, sig: null, busy: false, result: null };
  var preview = { state: 'idle', data: null, sig: null }; // modo API: prévia do servidor, invalidada a cada mudança

  /* ---------- utilitários ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function n(v) { var x = parseInt(v, 10); return isNaN(x) ? 0 : x; }
  function save() { T.session.save(KEY, S); }
  function pd(v) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; }
  function fd(d) { return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear(); }
  function noites() { if (S.datas === 'exatas') { var a = pd(S.ida), b = pd(S.volta); return a && b ? Math.round((b - a) / 864e5) : 0; } return n(S.noites); }
  function adultos() { return S.quartos.reduce(function (s, q) { return s + n(q.ad); }, 0); }
  function criancas() { return S.quartos.reduce(function (s, q) { return s + q.cr.length; }, 0); }
  function idades() { return S.quartos.reduce(function (a, q) { return a.concat(q.cr); }, []); }
  function cancun() { return S.dest === 'cancun'; }
  function destNome() { if (cancun()) return 'Cancún e Riviera Maya'; var r = C.regioes.filter(function (x) { return x[0] === S.dest; })[0]; return (S.dest_txt ? S.dest_txt + ' (' : '') + (r ? r[1] : 'Outro destino') + (S.dest_txt ? ')' : ''); }
  function periodo() {
    if (S.datas === 'exatas') { var a = pd(S.ida), b = pd(S.volta); return a && b ? 'de ' + fd(a) + ' a ' + fd(b) + ' (' + noites() + ' noites)' : 'datas a definir'; }
    return (S.mes ? MESES[n(S.mes) - 1] + (S.ano ? ' de ' + S.ano : '') : 'mês a definir') + ', cerca de ' + n(S.noites) + ' noites (datas flexíveis)';
  }
  function pessoas() { var a = adultos(), c = criancas(); return a + (a === 1 ? ' adulto' : ' adultos') + (c ? ' e ' + c + (c === 1 ? ' criança' : ' crianças') : ''); }
  function servList() { return SERV.filter(function (s) { return S.serv[s[0]]; }); }
  function steps() {
    var l = ['viagem', 'pessoas', 'servicos', 'preferencias'];
    if (S.serv.passeios && cancun()) l.push('passeios');
    l.push('revisao'); return l;
  }
  var TIT = { viagem: 'Viagem', pessoas: 'Pessoas e quartos', servicos: 'Serviços', preferencias: 'Preferências', passeios: 'Passeios', revisao: 'Revisão' };
  function tourList() { return Object.keys(S.tours).filter(function (k) { return TOUR[k]; }); }

  /* ---------- validação por etapa ---------- */
  function validar(st) {
    var e = {};
    if (st === 'viagem') {
      if (!cancun() && !S.dest_txt.trim()) e.dest_txt = 'Conte para onde você quer ir.';
      if (S.datas === 'exatas') {
        var a = pd(S.ida), b = pd(S.volta);
        if (!a) e.ida = 'Informe a data de ida.'; else if (a < TODAY) e.ida = 'A ida precisa ser hoje ou depois.';
        if (!b) e.volta = 'Informe a data de volta.'; else if (a && b <= a) e.volta = 'A volta precisa ser depois da ida.';
        else if (a && (b - a) / 864e5 > 60) e.volta = 'Para mais de 60 noites, fale conosco.';
      } else {
        if (!S.mes) e.mes = 'Escolha o mês.';
        if (n(S.noites) < 1 || n(S.noites) > 60) e.noites = 'Informe de 1 a 60 noites.';
      }
    }
    if (st === 'pessoas') {
      S.quartos.forEach(function (q, i) {
        if (n(q.ad) < 1) e['ad' + i] = 'Cada quarto precisa de pelo menos 1 adulto.';
        q.cr.forEach(function (a, j) { if (a === '' || n(a) < 0 || n(a) > 17) e['cr' + i + '_' + j] = 'Informe a idade na data da viagem (0 a 17).'; });
      });
      if (adultos() + criancas() > 30) e.total = 'Para mais de 30 pessoas, veja as excursões em grupo ou fale conosco.';
    }
    if (st === 'servicos' && !servList().length) e.serv = 'Escolha pelo menos um serviço.';
    if (st === 'preferencias') {
      if (S.serv.aereo && !S.p.aero.trim() && !S.origem.trim()) e.aero = 'Informe a cidade ou o aeroporto de saída.';
      if (S.serv.carro) {
        if (!S.p.carro_ret.trim()) e.carro_ret = 'Informe onde quer retirar o carro.';
        if (n(S.p.carro_idade) < 18) e.carro_idade = 'Informe a idade do condutor principal (18 ou mais).';
      }
    }
    if (st === 'passeios') {
      tourList().forEach(function (k) {
        var t = S.tours[k];
        if (n(t.ad) + n(t.cr) < 1) e['t_' + k] = 'Escolha quem vai neste passeio.';
        if (n(t.ad) > adultos() || n(t.cr) > criancas()) e['t_' + k] = 'Mais participantes do que pessoas na viagem.';
        if (t.dia && S.datas === 'exatas') { var d = pd(t.dia), a = pd(S.ida), b = pd(S.volta); if (d && a && b && (d < a || d > b)) e['t_' + k] = 'O dia precisa estar dentro da viagem.'; }
      });
    }
    if (st === 'revisao' && API) {
      if (!contato.nome.trim()) e.nome = 'Informe seu primeiro nome.';
      if (!contato.valor.trim()) e.valor = contato.meio === 'email' ? 'Informe seu e-mail.' : 'Informe seu WhatsApp com DDD.';
      else if (contato.meio === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contato.valor.trim())) e.valor = 'Confira o e-mail.';
      else if (contato.meio === 'whatsapp' && contato.valor.replace(/\D/g, '').length < 10) e.valor = 'Confira o número, com DDD.';
      if (!contato.autoriza) e.autoriza = 'Precisamos da sua autorização para enviar a cotação.';
    }
    return e;
  }

  /* Avisos (não bloqueiam): conflito de dia, quarto cheio, passeios sem escolha. */
  function avisos() {
    var w = [];
    S.quartos.forEach(function (q, i) { if (n(q.ad) + q.cr.length > 4) w.push('Quarto ' + (i + 1) + ' com mais de 4 pessoas: a equipe confere se o hotel aceita.'); });
    var porDia = {};
    tourList().forEach(function (k) { var t = S.tours[k]; if (t.dia) (porDia[t.dia] = porDia[t.dia] || []).push(k); });
    Object.keys(porDia).forEach(function (d) {
      var l = porDia[d], dia = l.filter(function (k) { return TOUR[k].periodo === 'dia'; }), meio = l.filter(function (k) { return TOUR[k].periodo === 'meio'; });
      if (dia.length > 1 || (dia.length && meio.length) || meio.length > 2)
        w.push('No dia ' + fd(pd(d)) + ' os passeios ' + l.map(function (k) { return TOUR[k].nome; }).join(' e ') + ' podem não caber juntos.');
    });
    if (S.serv.transfer && tourList().some(function (k) { return TOUR[k].busca; }))
      w.push('Alguns passeios já incluem busca no hotel. O traslado do aeroporto é outra coisa; a equipe evita transporte em dobro.');
    if (S.serv.passeios && cancun() && !tourList().length) w.push('Você marcou passeios, mas ainda não escolheu nenhum. A equipe pode sugerir.');
    return w;
  }

  /* ---------- pedido estruturado (contrato do Codex: custom_package) ---------- */
  function payload(semContato) {
    var it = [];
    if (S.serv.hotel) it.push({ type: 'hotel', meal_plan: S.p.regime || null, zone: S.p.zona || null, category: S.p.categoria || null, refundable_preferred: S.p.cancel === 'sim' ? true : S.p.cancel === 'nao' ? false : null, beds: S.p.camas || null });
    if (S.serv.aereo) it.push({ type: 'flight', origin: S.p.aero || S.origem || null, checked_bags: S.p.bagagem || null, connections: S.p.conexoes || null });
    if (S.serv.transfer) it.push({ type: 'transfer', direction: S.p.trf, adults: adultos(), child_ages: idades().map(n), luggage: S.p.malas ? n(S.p.malas) : null });
    if (S.serv.passeios) tourList().forEach(function (k) { var t = S.tours[k]; it.push({ type: 'tour', variant_id: k, adults: n(t.ad), children: n(t.cr), date: t.dia || null }); });
    if (S.serv.passeios && !tourList().length) it.push({ type: 'tour', variant_id: null, suggest: true });
    if (S.serv.seguro) it.push({ type: 'insurance', ages: idades().map(n), adults: adultos() });
    if (S.serv.chip) it.push({ type: 'esim', data: S.p.chip_dados || null, esim_compatible: S.p.chip_esim || null });
    if (S.serv.carro) it.push({ type: 'car', pickup: S.p.carro_ret, dropoff: S.p.carro_dev || null, driver_age: n(S.p.carro_idade) });
    if (S.serv.outros) it.push({ type: 'other', description: S.p.outros_txt || null });
    var v = parseFloat(String(S.orc_valor).replace(/\./g, '').replace(',', '.'));
    var o = {
      schema_version: 1, kind: 'custom_package', destination: cancun() ? 'CUN' : null, destination_region: S.dest, destination_text: S.dest_txt || null,
      origin: S.origem || null, start_date: S.datas === 'exatas' ? S.ida || null : null, end_date: S.datas === 'exatas' ? S.volta || null : null,
      nights: noites() || null, flexible: S.datas !== 'exatas', month_preference: S.datas !== 'exatas' && S.mes ? n(S.mes) : null, year: S.ano ? n(S.ano) : null,
      rooms: S.quartos.map(function (q) { return { adults: n(q.ad), child_ages: q.cr.map(n) }; }),
      display_currency: S.moeda, locale: 'pt-BR', items: it,
      has_hotel: S.tem_hotel, has_flight: S.tem_voo,
      budget: S.orc_valor && !isNaN(v) ? { amount_minor: Math.round(v * 100), currency: S.moeda, basis: S.orc_base === 'pessoa' ? 'per_person' : 'per_group' } : null,
      notes: S.obs || null, channel: 'website'
    };
    if (!semContato && API) { o.contact = { first_name: contato.nome.trim(), channel: contato.meio, value: contato.valor.trim() }; o.consent = { contact_about_this_quote: !!contato.autoriza, marketing: !!contato.marketing }; }
    return o;
  }

  /* Mensagem do WhatsApp = resumo completo, pronto para enviar (sem contato e sem as observações livres).
   * A 1ª linha é fixa: a Tavi usa para reconhecer o pedido do montador. */
  function mensagem() { return 'Olá! Montei uma viagem no site da TravelOS e quero uma cotação.\n\n' + resumoTexto(true) + '\n\nPodem me enviar a cotação?'; }

  var LB = {
    regime: { so_hospedagem: 'só hospedagem', cafe: 'café da manhã', all_inclusive: 'all inclusive', tanto_faz: 'tanto faz' },
    zona: { zona_hoteleira: 'Zona Hoteleira de Cancún', centro: 'Centro de Cancún', playa: 'Playa del Carmen', tulum: 'Tulum', costa_mujeres: 'Costa Mujeres', tanto_faz: 'sem preferência' },
    categoria: { economica: 'econômica', conforto: 'conforto', luxo: 'luxo' },
    trf: { ida_volta: 'aeroporto, ida e volta', so_ida: 'só chegada', so_volta: 'só saída', entre_hoteis: 'ida, volta e troca de hotel' },
    bagagem: { nao: 'só item pessoal', mao: 'mala de mão', despachada: 'mala despachada' },
    conexoes: { direto: 'prefere voo direto', uma: 'até 1 conexão', tanto_faz: 'aceita conexões' }
  };

  function resumoTexto(paraWhats) {
    var L = (paraWhats ? [] : ['Cotação montada no site da TravelOS', '']).concat(['Destino: ' + destNome(), 'Período: ' + periodo()]);
    if (S.origem) L.push('Saindo de: ' + S.origem);
    S.quartos.forEach(function (q, i) { L.push('Quarto ' + (i + 1) + ': ' + q.ad + (n(q.ad) === 1 ? ' adulto' : ' adultos') + (q.cr.length ? ', crianças com ' + q.cr.join(', ') + ' anos' : '')); });
    if (S.tem_hotel) L.push('Já tem hotel.'); if (S.tem_voo) L.push('Já tem voo.');
    L.push('Serviços: ' + servList().map(function (x) { return x[1]; }).join(', '));
    if (S.serv.hotel) L.push('Hotel: ' + ([LB.regime[S.p.regime], LB.zona[S.p.zona], LB.categoria[S.p.categoria], S.p.cancel === 'sim' ? 'prefere cancelamento grátis' : '', S.p.camas].filter(Boolean).join(', ') || 'sem preferência definida'));
    if (S.serv.aereo) L.push('Aéreo: ' + [S.p.aero || S.origem, LB.bagagem[S.p.bagagem], LB.conexoes[S.p.conexoes]].filter(Boolean).join(', '));
    if (S.serv.transfer) L.push('Traslado: ' + LB.trf[S.p.trf] + (S.p.malas ? ', ' + S.p.malas + ' malas' : ''));
    tourList().forEach(function (k) { var t = S.tours[k]; L.push('Passeio: ' + TOUR[k].nome + ' (' + n(t.ad) + (n(t.ad) === 1 ? ' adulto' : ' adultos') + (n(t.cr) ? ', ' + n(t.cr) + (n(t.cr) === 1 ? ' criança' : ' crianças') : '') + (t.dia ? ', dia ' + fd(pd(t.dia)) : '') + ')'); });
    if (S.serv.seguro) L.push('Seguro viagem para ' + pessoas());
    if (S.serv.chip) L.push('Chip/eSIM: ' + [S.p.chip_dados, S.p.chip_esim === 'sim' ? 'celular aceita eSIM' : S.p.chip_esim === 'nao' ? 'celular não aceita eSIM' : ''].filter(Boolean).join(', '));
    if (S.serv.carro) L.push('Carro: retirada ' + S.p.carro_ret + (S.p.carro_dev ? ', devolução ' + S.p.carro_dev : '') + ', condutor com ' + S.p.carro_idade + ' anos');
    if (S.serv.outros && S.p.outros_txt) L.push('Outro: ' + S.p.outros_txt);
    if (S.orc_valor) L.push('Orçamento: ' + (S.moeda === 'BRL' ? 'R$ ' : 'US$ ') + S.orc_valor + (S.orc_base === 'pessoa' ? ' por pessoa' : ' para todos'));
    if (S.obs && !paraWhats) L.push('Observações: ' + S.obs);
    return L.join('\n');
  }

  /* ---------- render ---------- */
  function radio(name, val, label, cur) { var id = 'mv-' + name + '-' + val; return '<label class="xo" for="' + id + '"><input type="radio" id="' + id + '" name="' + name + '" value="' + esc(val) + '"' + (String(cur) === String(val) ? ' checked' : '') + '><span>' + label + '</span></label>'; }
  function check(name, label, on, extra) { var id = 'mv-' + name; return '<label class="xo" for="' + id + '"><input type="checkbox" id="' + id + '" name="' + name + '"' + (on ? ' checked' : '') + (extra || '') + '><span>' + label + '</span></label>'; }
  function sel(name, cur, opts, label, e) { return '<label>' + label + '<select name="' + name + '"' + inv(e, name) + '>' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(cur) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></label>' + err(e, name); }
  function inp(name, cur, label, e, attrs) { return '<label>' + label + '<input name="' + name + '" value="' + esc(cur) + '"' + (attrs || '') + inv(e, name) + '></label>' + err(e, name); }
  function err(e, k) { return e[k] ? '<p class="xerr" id="err-' + k + '">' + esc(e[k]) + '</p>' : ''; }
  function inv(e, k) { return e[k] ? ' aria-invalid="true" aria-describedby="err-' + k + '"' : ''; }
  function opts(o) { return [['', 'Escolha']].concat(Object.keys(o).map(function (k) { return [k, o[k].charAt(0).toUpperCase() + o[k].slice(1)]; })); }

  function stViagem(e) {
    var h = '<fieldset><legend>Para onde?</legend><div class="xopts">' + radio('dest', 'cancun', 'Cancún e Riviera Maya (nossa especialidade)', S.dest) + '</div>' +
      '<p class="xhint">Outros destinos: cotamos sob medida.</p><div class="xopts">' + C.regioes.map(function (r) { return radio('dest', r[0], r[1], S.dest); }).join('') + '</div>';
    if (!cancun()) h += inp('dest_txt', S.dest_txt, 'Cidade ou país', e, ' maxlength="60" placeholder="Ex.: Lisboa e Porto"');
    h += '<p class="xhint">Vai viajar em grupo com outras pessoas? <a href="/excursoes/">Veja as excursões em grupo</a>.</p></fieldset>';
    h += '<fieldset><legend>Saindo de onde?</legend>' + inp('origem', S.origem, 'Cidade ou aeroporto <small>(opcional se não precisar de aéreo)</small>', e, ' maxlength="60" autocomplete="address-level2" placeholder="Ex.: São Paulo (GRU)"') + '</fieldset>';
    h += '<fieldset><legend>Quando?</legend><div class="xopts">' + radio('datas', 'exatas', 'Tenho as datas', S.datas) + radio('datas', 'flex', 'Datas flexíveis', S.datas) + '</div>';
    if (S.datas === 'exatas') h += '<div class="xrow">' + inp('ida', S.ida, 'Ida', e, ' type="date"') + inp('volta', S.volta, 'Volta', e, ' type="date"') + '</div>' + (noites() > 0 ? '<p class="xhint">' + noites() + ' noites</p>' : '');
    else {
      var y = TODAY.getFullYear();
      h += '<div class="xrow">' + sel('mes', S.mes, [['', 'Escolha']].concat(MESES.map(function (m, i) { return [String(i + 1), m.charAt(0).toUpperCase() + m.slice(1)]; })), 'Mês', e) +
        sel('ano', S.ano, [['', 'Tanto faz'], [String(y), String(y)], [String(y + 1), String(y + 1)], [String(y + 2), String(y + 2)]], 'Ano <small>(opcional)</small>', e) + '</div>' +
        inp('noites', S.noites, 'Quantas noites, mais ou menos', e, ' type="number" inputmode="numeric" min="1" max="60"');
    }
    h += '</fieldset>';
    h += '<fieldset><legend>Moeda para o orçamento</legend><div class="xopts xopts-3">' + radio('moeda', 'BRL', 'Real (R$)', S.moeda) + radio('moeda', 'USD', 'Dólar (US$)', S.moeda) + '</div><p class="xhint">O atendimento é em português.</p></fieldset>';
    return h;
  }

  function stPessoas(e) {
    var h = '<p class="xhint">Organize por quarto. Idade das crianças na data da viagem.</p>';
    S.quartos.forEach(function (q, i) {
      h += '<fieldset class="xroom"><legend>Quarto ' + (i + 1) + (S.quartos.length > 1 ? ' <button type="button" class="xlink" data-act="rmq" data-i="' + i + '">Remover</button>' : '') + '</legend>' +
        '<div class="xcount"><span id="lad' + i + '">Adultos</span><button type="button" class="xstep" data-act="ad-" data-i="' + i + '" aria-label="Menos um adulto no quarto ' + (i + 1) + '">−</button><output aria-labelledby="lad' + i + '">' + n(q.ad) + '</output><button type="button" class="xstep" data-act="ad+" data-i="' + i + '" aria-label="Mais um adulto no quarto ' + (i + 1) + '">+</button></div>' + err(e, 'ad' + i) +
        '<div class="xcount"><span id="lcr' + i + '">Crianças <small>(até 17)</small></span><button type="button" class="xstep" data-act="cr-" data-i="' + i + '" aria-label="Menos uma criança no quarto ' + (i + 1) + '">−</button><output aria-labelledby="lcr' + i + '">' + q.cr.length + '</output><button type="button" class="xstep" data-act="cr+" data-i="' + i + '" aria-label="Mais uma criança no quarto ' + (i + 1) + '">+</button></div>' +
        q.cr.map(function (a, j) {
          return '<label class="xage">Idade da criança ' + (j + 1) + '<select name="crage" data-i="' + i + '" data-j="' + j + '"' + inv(e, 'cr' + i + '_' + j) + '><option value="">Escolha</option>' +
            Array.apply(null, Array(18)).map(function (_, k) { return '<option value="' + k + '"' + (String(a) === String(k) ? ' selected' : '') + '>' + (k === 0 ? 'Menos de 1 ano' : k + (k === 1 ? ' ano' : ' anos')) + '</option>'; }).join('') + '</select></label>' + err(e, 'cr' + i + '_' + j);
        }).join('') + '</fieldset>';
    });
    h += (S.quartos.length < 8 ? '<button type="button" class="btn btn-ghost btn-sm" data-act="addq">+ Adicionar quarto</button>' : '') + err(e, 'total');
    return h;
  }

  function stServicos(e) {
    return '<fieldset><legend>O que você quer cotar conosco?</legend><div class="xopts">' +
      SERV.map(function (s) { return check('serv_' + s[0], s[1], S.serv[s[0]]); }).join('') + '</div>' + err(e, 'serv') +
      '<div class="xopts" style="margin-top:12px">' + check('tem_hotel', 'Já tenho hotel', S.tem_hotel) + check('tem_voo', 'Já tenho voo', S.tem_voo) + '</div>' +
      '<p class="xhint">Pode pedir um serviço só, por exemplo apenas passeios ou apenas o traslado.</p></fieldset>';
  }

  function stPref(e) {
    var h = '';
    if (S.serv.hotel) h += '<fieldset><legend>Hotel</legend><div class="xrow">' + sel('p_regime', S.p.regime, opts(LB.regime), 'Alimentação', e) + sel('p_categoria', S.p.categoria, opts(LB.categoria), 'Categoria', e) + '</div>' +
      (cancun() ? sel('p_zona', S.p.zona, opts(LB.zona), 'Região', e) : '') +
      '<div class="xrow">' + sel('p_cancel', S.p.cancel, [['', 'Tanto faz'], ['sim', 'Prefiro cancelamento grátis'], ['nao', 'Pode ser tarifa sem reembolso']], 'Cancelamento', e) +
      inp('p_camas', S.p.camas, 'Camas <small>(opcional)</small>', e, ' maxlength="40" placeholder="Ex.: 1 cama king"') + '</div></fieldset>';
    if (S.serv.aereo) h += '<fieldset><legend>Aéreo</legend>' + inp('p_aero', S.p.aero || S.origem, 'Aeroporto ou cidade de saída', e, ' maxlength="60"') +
      '<div class="xrow">' + sel('p_bagagem', S.p.bagagem, opts(LB.bagagem), 'Bagagem', e) + sel('p_conexoes', S.p.conexoes, opts(LB.conexoes), 'Conexões', e) + '</div></fieldset>';
    if (S.serv.transfer) h += '<fieldset><legend>Traslado</legend><div class="xrow">' + sel('p_trf', S.p.trf, Object.keys(LB.trf).map(function (k) { return [k, LB.trf[k].charAt(0).toUpperCase() + LB.trf[k].slice(1)]; }), 'Trechos', e) +
      inp('p_malas', S.p.malas, 'Quantas malas <small>(opcional)</small>', e, ' type="number" inputmode="numeric" min="0" max="40"') + '</div><p class="xhint">Para ' + pessoas() + '.</p></fieldset>';
    if (S.serv.seguro) h += '<fieldset><legend>Seguro viagem</legend><p class="xhint">Cotamos para ' + destNome() + ', ' + periodo() + ', considerando as idades informadas.</p></fieldset>';
    if (S.serv.chip) h += '<fieldset><legend>Chip ou eSIM</legend><div class="xrow">' + inp('p_chip_dados', S.p.chip_dados, 'Uso de internet', e, ' maxlength="40" placeholder="Ex.: redes sociais e mapas"') +
      sel('p_chip_esim', S.p.chip_esim, [['', 'Não sei'], ['sim', 'Sim'], ['nao', 'Não']], 'Seu celular aceita eSIM?', e) + '</div></fieldset>';
    if (S.serv.carro) h += '<fieldset><legend>Carro</legend><div class="xrow">' + inp('p_carro_ret', S.p.carro_ret, 'Retirada', e, ' maxlength="60" placeholder="Ex.: aeroporto"') +
      inp('p_carro_dev', S.p.carro_dev, 'Devolução <small>(se diferente)</small>', e, ' maxlength="60"') + '</div>' + inp('p_carro_idade', S.p.carro_idade, 'Idade do condutor principal', e, ' type="number" inputmode="numeric" min="18" max="99"') + '</fieldset>';
    if (S.serv.outros) h += '<fieldset><legend>Outro serviço</legend><textarea aria-label="Outro serviço" name="p_outros_txt" maxlength="300" rows="2">' + esc(S.p.outros_txt) + '</textarea></fieldset>';
    h += '<fieldset><legend>Orçamento <small>(opcional)</small></legend><div class="xrow">' + inp('orc_valor', S.orc_valor, 'Valor em ' + (S.moeda === 'BRL' ? 'R$' : 'US$'), e, ' inputmode="decimal" maxlength="12"') +
      sel('orc_base', S.orc_base, [['pessoa', 'Por pessoa'], ['grupo', 'Para todos']], 'Referência', e) + '</div>' +
      '<label>Observações <small>(opcional)</small><textarea name="obs" maxlength="400" rows="2" placeholder="Ex.: lua de mel, aniversário">' + esc(S.obs) + '</textarea></label><p class="xhint">Não escreva documentos nem dados de cartão.</p></fieldset>';
    return h;
  }

  function stPasseios(e) {
    var cats = {}; C.tours.forEach(function (t) { (cats[t.cat_nome] = cats[t.cat_nome] || []).push(t); });
    var h = '<p class="xhint">Escolha os passeios que quer cotar. Cada um é cotado separado, sem pacote automático. O valor de referência é por adulto e depende da data e da versão.</p>';
    Object.keys(cats).forEach(function (c) {
      h += '<fieldset><legend>' + esc(c) + '</legend>';
      cats[c].forEach(function (t) {
        var on = !!S.tours[t.slug], st = S.tours[t.slug] || {};
        h += '<div class="mvt' + (on ? ' on' : '') + '">' + check('tour_' + t.slug, '<span class="mvt-n"><b>' + esc(t.nome) + '</b><small>' + esc(t.duracao) + ' · ' + (t.preco ? 'Referência: a partir de US$ ' + esc(t.preco) + ' por adulto' : 'Valor sob consulta') + '</small></span>', on);
        if (on) {
          h += '<div class="mvt-x"><div class="xrow xrow-3">' +
            sel('tad_' + t.slug, st.ad, Array.apply(null, Array(adultos() + 1)).map(function (_, k) { return [String(k), String(k)]; }), 'Adultos', e) +
            (criancas() ? sel('tcr_' + t.slug, st.cr, Array.apply(null, Array(criancas() + 1)).map(function (_, k) { return [String(k), String(k)]; }), 'Crianças', e) : '') +
            '<label>Dia <small>(opcional)</small><input type="date" name="tdia_' + t.slug + '" value="' + esc(st.dia || '') + '"' + (S.datas === 'exatas' && S.ida ? ' min="' + S.ida + '" max="' + S.volta + '"' : '') + '></label></div>' + err(e, 't_' + t.slug) +
            '<p class="xhint">Idioma: ' + esc(t.idioma) + '.' + (t.taxa ? ' ' + esc(t.taxa) : '') + (t.criancas ? '' : ' Tarifa de criança a confirmar.') + '</p></div>';
        }
        h += '</div>';
      });
      h += '</fieldset>';
    });
    return h;
  }

  function bloco(t, passo, linhas) { return '<div class="mvb"><div class="mvb-h"><b>' + t + '</b><button type="button" class="xedit" data-go="' + passo + '">Editar</button></div>' + linhas.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</div>'; }

  function stRevisao(e) {
    var ref = [], conf = [], local = [];
    tourList().forEach(function (k) {
      var t = TOUR[k], s = S.tours[k];
      if (t.preco) ref.push([t.nome, 'a partir de US$ ' + t.preco + ' por adulto (referência)', n(s.ad) + ' adulto(s)' + (n(s.cr) ? ', ' + n(s.cr) + ' criança(s): tarifa a confirmar' : '')]);
      else conf.push('Passeio: ' + t.nome + ' (valor sob consulta)');
      if (t.taxa) local.push(t.nome + ': ' + t.taxa);
    });
    servList().forEach(function (s) { if (s[0] !== 'passeios') conf.push(s[1]); });
    if (S.serv.passeios && !tourList().length) conf.push('Sugestão de passeios');
    var h = bloco('Viagem', 'viagem', [destNome(), periodo() + (S.origem ? ', saindo de ' + S.origem : ''), 'Moeda: ' + (S.moeda === 'BRL' ? 'real' : 'dólar')]) +
      bloco('Pessoas e quartos', 'pessoas', S.quartos.map(function (q, i) { return 'Quarto ' + (i + 1) + ': ' + q.ad + ' adulto(s)' + (q.cr.length ? ', crianças de ' + q.cr.join(', ') + ' anos' : ''); })) +
      bloco('Serviços', 'servicos', [servList().map(function (s) { return s[1]; }).join(', ') + (S.tem_hotel ? '. Já tem hotel' : '') + (S.tem_voo ? '. Já tem voo' : '')]);
    h += '<div class="mvsec"><h3>Itens com valor de referência</h3>' + (ref.length ? '<ul>' + ref.map(function (r) { return '<li><b>' + esc(r[0]) + '</b>: ' + esc(r[1]) + '. ' + esc(r[2]) + '</li>'; }).join('') + '</ul><p class="xhint">Referência por adulto, não é o total. Datas, versão do passeio e crianças mudam o valor.</p>' : '<p class="xhint">Nenhum item com valor de referência.</p>') + '</div>';
    h += '<div class="mvsec"><h3>A confirmar pela equipe</h3><ul>' + conf.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div>';
    if (local.length) h += '<div class="mvsec"><h3>Pago no destino</h3><ul>' + local.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></div>';
    h += previewHtml();
    h += '<p class="xnote">Ainda não há total fechado. A equipe confere disponibilidade e envia a cotação por escrito. Pedir cotação não gera reserva nem cobrança.</p>';
    if (API) h += '<fieldset><legend>Como falamos com você</legend>' + inp('c_nome', contato.nome, 'Primeiro nome', e, ' autocomplete="given-name" maxlength="40"') +
      '<div class="xopts xopts-3">' + radio('c_meio', 'whatsapp', 'WhatsApp', contato.meio) + radio('c_meio', 'email', 'E-mail', contato.meio) + '</div>' +
      inp('c_valor', contato.valor, contato.meio === 'email' ? 'E-mail' : 'WhatsApp com DDD', e, contato.meio === 'email' ? ' type="email" autocomplete="email" maxlength="80"' : ' type="tel" autocomplete="tel" inputmode="tel" maxlength="30"') +
      '<label class="xcheck"><input type="checkbox" name="c_autoriza"' + (contato.autoriza ? ' checked' : '') + inv(e, 'autoriza') + '><span>Autorizo a TravelOS a falar comigo sobre esta cotação.</span></label>' + err(e, 'autoriza') +
      '<label class="xcheck"><input type="checkbox" name="c_marketing"' + (contato.marketing ? ' checked' : '') + '><span>Quero receber novidades da TravelOS (opcional).</span></label></fieldset>';
    return h;
  }

  function previewHtml() {
    if (!T.can('quotes')) return '';
    if (preview.state === 'loading') return '<p class="xhint" role="status">Consultando valores…</p>';
    if (preview.state === 'error') return '<p class="xfail">Não conseguimos consultar valores agora. A equipe confirma tudo na cotação.</p>';
    var d = preview.data; if (!d) return '';
    if (d.total == null) return '<p class="xhint">Total: sob consulta (' + esc((d.missing || []).length) + ' pendências).</p>';
    return '<p class="xhint">Prévia do sistema: ' + esc(d.total.display || '') + '. Válida até ' + esc(d.expires_at || '') + '.</p>';
  }

  function resumoLateral() {
    var l = ['<b>' + esc(destNome()) + '</b>', esc(periodo()), esc(pessoas()) + ', ' + S.quartos.length + (S.quartos.length === 1 ? ' quarto' : ' quartos')];
    if (servList().length) l.push(esc(servList().map(function (s) { return s[1]; }).join(', ')));
    if (tourList().length) l.push(tourList().length + (tourList().length === 1 ? ' passeio escolhido' : ' passeios escolhidos'));
    l.push('<span class="xhint">Total: a confirmar pela equipe</span>');
    return l.map(function (x) { return '<p>' + x + '</p>'; }).join('');
  }

  function resultado() {
    var r = envio.result; if (!r) return '';
    if (r.ok) { var d = r.data || {}; return '<div class="xok" role="status"><b>Recebemos o seu pedido' + (r.demo ? ' (demonstração, nada foi enviado)' : '') + '.</b> Protocolo: <span class="mono">' + esc(d.public_reference || '') + '</span>. Situação: aguardando cotação da equipe. Nada foi reservado ou cobrado.</div>'; }
    var m = ({ invalid: 'Alguns dados precisam de ajuste.', rate_limited: 'Muitas tentativas. Aguarde um minuto.', unavailable: 'Sistema indisponível agora. Seus dados continuam aqui: tente de novo ou use o WhatsApp.', unknown: 'Não conseguimos confirmar o envio. Tente de novo: não vai duplicar.', conflict: 'Algo mudou. Confira e envie de novo.', expired: 'A cotação anterior venceu. Envie de novo para recalcular.' })[r.error] || 'Não foi possível enviar agora.';
    return '<div class="xfail" role="alert">' + m + '</div>';
  }

  function render(focus, e) {
    e = e || {};
    var L = steps(); if (L.indexOf(S.step) < 0) S.step = L[L.length - 1];
    var i = L.indexOf(S.step);
    var body = ({ viagem: stViagem, pessoas: stPessoas, servicos: stServicos, preferencias: stPref, passeios: stPasseios, revisao: stRevisao })[S.step](e);
    var w = S.step === 'revisao' || S.step === 'passeios' || S.step === 'pessoas' ? avisos() : [];
    var h = (T.config.mode === 'demo' ? '<p class="xfail" role="note"><b>DEMONSTRAÇÃO.</b> Nada é enviado. Não publicar.</p>' : '') +
      '<div class="mv-grid"><div class="mv-main">' +
      '<div class="xprog" aria-hidden="true"><span style="width:' + ((i + 1) / L.length * 100) + '%"></span></div>' +
      '<p class="xstepn" id="mv-title" tabindex="-1">Etapa ' + (i + 1) + ' de ' + L.length + ' · <b>' + TIT[S.step] + '</b></p>' +
      '<details class="mv-sum-m"><summary>Resumo da viagem</summary>' + resumoLateral() + '</details>' +
      '<form novalidate>' + body +
      (w.length ? '<div class="xnote" role="note">' + w.map(esc).join('<br>') + '</div>' : '') +
      (Object.keys(e).length ? '<p class="xerr" role="alert">Confira os campos marcados.</p>' : '') +
      '<div class="xnav">' + (i > 0 ? '<button type="button" class="btn btn-ghost" data-act="back">Voltar</button>' : '<span></span>') +
      (S.step !== 'revisao' ? '<button type="submit" class="btn btn-primary">Continuar</button>' : '') + '</div></form>';
    if (S.step === 'revisao') {
      h += resultado();
      var wa = T.waLink(mensagem());
      if (API && !(envio.result && envio.result.ok)) h += '<div class="xsend"><button type="button" class="btn btn-primary xbig" data-act="send"' + (envio.busy ? ' disabled aria-busy="true"' : '') + '>' + (envio.busy ? 'Enviando…' : 'Solicitar cotação') + '</button></div>';
      if (!API || envio.result) h += '<div class="xsend"><a class="btn btn-primary xbig" href="' + esc(wa) + '" target="_blank" rel="noopener" data-wa-mv>' + (API && envio.result && envio.result.ok ? 'Continuar no WhatsApp' : 'Solicitar cotação pelo WhatsApp') + '</a>' +
        '<p class="xhint">O WhatsApp abre com todo o seu pedido já escrito. É só tocar em enviar.' + (S.obs ? ' Suas observações não vão na mensagem automática: se quiser, escreva no WhatsApp.' : '') + '</p><p id="mv-wa-info" class="xhint" aria-live="polite"></p>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-act="copy">Copiar o pedido</button> <span id="mv-copy" class="xhint" aria-live="polite"></span></div>';
      h += '<p class="xhint" style="text-align:center"><a href="' + esc(T.waLink('Olá! Estou montando minha viagem no site da TravelOS e quero falar com a equipe.')) + '" target="_blank" rel="noopener">Prefiro falar com a equipe</a></p>';
    }
    h += '<p class="xclear"><button type="button" class="xlink" data-act="clear">Limpar e começar de novo</button></p></div>' +
      '<aside class="mv-sum" aria-label="Resumo da viagem"><h3>Sua viagem</h3>' + resumoLateral() + '</aside></div>';
    root.innerHTML = h;
    if (focus) { var t = document.getElementById('mv-title'); if (t) { t.focus({ preventScroll: true }); root.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }
    else if (Object.keys(e).length) { var f = root.querySelector('[aria-invalid="true"]'); if (f) f.focus(); }
    if (S.step === 'revisao') pedirPrevia();
  }

  /* Modo API: prévia sem contato; qualquer mudança invalida a anterior. */
  var tPrev = null;
  function pedirPrevia() {
    if (!T.can('quotes')) return;
    var sig = JSON.stringify(payload(true)); if (preview.sig === sig && preview.state !== 'idle') return;
    preview = { state: 'loading', data: null, sig: sig };
    clearTimeout(tPrev); tPrev = setTimeout(function () {
      T.previewQuote(payload(true)).then(function (r) { if (preview.sig !== sig) return; preview.state = r.ok ? 'ok' : 'error'; preview.data = r.ok ? r.data : null; if (S.step === 'revisao') render(false); });
    }, 400);
  }

  /* ---------- eventos ---------- */
  function mudou() { envio.result = envio.result && envio.result.ok ? envio.result : null; preview.state = 'idle'; save(); }
  root.addEventListener('change', function (ev) {
    var el = ev.target, nm = el.name; if (!nm) return;
    var rerender = true;
    if (nm === 'crage') S.quartos[n(el.dataset.i)].cr[n(el.dataset.j)] = el.value;
    else if (nm.indexOf('serv_') === 0) S.serv[nm.slice(5)] = el.checked;
    else if (nm === 'tem_hotel') { S.tem_hotel = el.checked; if (el.checked) S.serv.hotel = false; }
    else if (nm === 'tem_voo') { S.tem_voo = el.checked; if (el.checked) S.serv.aereo = false; }
    else if (nm.indexOf('tour_') === 0) { var k = nm.slice(5); if (el.checked) S.tours[k] = { ad: adultos(), cr: criancas(), dia: '' }; else delete S.tours[k]; }
    else if (nm.indexOf('tad_') === 0) S.tours[nm.slice(4)].ad = n(el.value);
    else if (nm.indexOf('tcr_') === 0) S.tours[nm.slice(4)].cr = n(el.value);
    else if (nm.indexOf('tdia_') === 0) S.tours[nm.slice(5)].dia = el.value;
    else if (nm.indexOf('p_') === 0) { S.p[nm.slice(2)] = el.value; rerender = false; }
    else if (nm.indexOf('c_') === 0) { if (nm === 'c_autoriza') contato.autoriza = el.checked; else if (nm === 'c_marketing') contato.marketing = el.checked; else if (nm === 'c_meio') { contato.meio = el.value; contato.valor = ''; } rerender = nm === 'c_meio'; }
    else { S[nm] = el.value; rerender = ['dest', 'datas', 'moeda', 'ida', 'volta', 'mes'].indexOf(nm) >= 0; }
    if (S.serv.hotel) S.tem_hotel = false; if (S.serv.aereo) S.tem_voo = false;
    mudou(); if (rerender) render(false);
  });
  root.addEventListener('input', function (ev) {
    var el = ev.target, nm = el.name;
    if (nm === 'c_nome') contato.nome = el.value; else if (nm === 'c_valor') contato.valor = el.value;
    else if (nm && nm.indexOf('p_') === 0) { S.p[nm.slice(2)] = el.value; save(); }
    else if (['dest_txt', 'origem', 'noites', 'orc_valor', 'obs'].indexOf(nm) >= 0) { S[nm] = el.value; save(); }
  });
  root.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var e = validar(S.step); if (Object.keys(e).length) return render(false, e);
    var L = steps(); S.step = L[Math.min(L.length - 1, L.indexOf(S.step) + 1)]; save(); render(true);
  });
  root.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-act],[data-go],[data-wa-mv]'); if (!b) return;
    if (b.hasAttribute('data-wa-mv')) { var inf = document.getElementById('mv-wa-info'); if (inf) inf.textContent = 'Se o WhatsApp não abriu, use “Copiar o pedido” e envie para nossa equipe.'; return; }
    if (b.hasAttribute('data-go')) { S.step = b.getAttribute('data-go'); save(); return render(true); }
    var a = b.getAttribute('data-act'), i = n(b.getAttribute('data-i')), q = S.quartos[i];
    if (a === 'ad+' && n(q.ad) + q.cr.length < 8) q.ad = n(q.ad) + 1;
    if (a === 'ad-') q.ad = Math.max(1, n(q.ad) - 1);
    if (a === 'cr+' && n(q.ad) + q.cr.length < 8) q.cr.push('');
    if (a === 'cr-') q.cr.pop();
    if (a === 'addq') S.quartos.push({ ad: 1, cr: [] });
    if (a === 'rmq') S.quartos.splice(i, 1);
    if (['ad-', 'cr-', 'rmq'].indexOf(a) >= 0) Object.keys(S.tours).forEach(function (k) { S.tours[k].ad = Math.min(S.tours[k].ad, adultos()); S.tours[k].cr = Math.min(S.tours[k].cr, criancas()); });
    if (a === 'back') { var L = steps(); S.step = L[Math.max(0, L.indexOf(S.step) - 1)]; save(); return render(true); }
    if (a === 'clear') { T.session.clear(KEY); S = blank(); contato = { nome: '', meio: 'whatsapp', valor: '', autoriza: false, marketing: false }; envio = { key: null, sig: null, busy: false, result: null }; return render(true); }
    if (a === 'copy') { var t = mensagem() + (S.obs ? '\nObservações: ' + S.obs : ''), m = document.getElementById('mv-copy'), ok = function () { if (m) m.textContent = 'Resumo copiado.'; }; if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, function () { fb(t); ok(); }); else { fb(t); ok(); } return; }
    if (a === 'send') return enviar();
    mudou(); render(false);
  });
  function fb(t) { var x = document.createElement('textarea'); x.value = t; x.style.position = 'fixed'; x.style.opacity = '0'; document.body.appendChild(x); x.select(); try { document.execCommand('copy'); } catch (e) {} document.body.removeChild(x); }
  function enviar() {
    if (envio.busy) return;
    var e = validar('revisao'); if (Object.keys(e).length) return render(false, e);
    var body = payload(false), sig = JSON.stringify(body);
    if (envio.sig !== sig) { envio.sig = sig; envio.key = T.newIdempotencyKey(); }
    envio.busy = true; envio.result = null; render(false);
    T.submitRequest(body, envio.key).then(function (r) { envio.busy = false; envio.result = r; if (r.ok && !r.demo) T.track('quote_request_submitted', { tipo: 'custom_package' }); render(false); });
  }

  // entrada direta por link (?destino=outro etc.) sem dados pessoais
  try { var q = new URLSearchParams(location.search).get('destino'); if (q && !T.session.load(KEY)) { if (q !== 'cancun' && C.regioes.some(function (r) { return r[0] === q; })) S.dest = q; } } catch (e) {}
  render(false);
})();
