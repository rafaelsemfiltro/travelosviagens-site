/* TravelOS: lista de interesse da excursão em grupo (3 passos).
 * Usa somente window.TravelOS (travelos-api.js). Não cria vaga, cobrança nem reserva.
 * Dados pessoais (nome, contato) só existem no modo API e nunca vão para a sessão nem para a URL. */
(function () {
  'use strict';
  var T = window.TravelOS;
  var root = document.getElementById('exc-app');
  var dataEl = document.getElementById('exc-data');
  if (!T || !root || !dataEl) return;
  var P = JSON.parse(dataEl.textContent);
  var KEY = 'tvx-exc-' + P.id;
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var now = new Date();
  var API = T.can('requests') || T.config.mode === 'demo';

  var OPEN = ['interesse', 'inscricoes_abertas', 'lista_espera'];
  if (OPEN.indexOf(P.status) < 0) return; // encerrada/cancelada: a página mostra só o aviso

  var saidasAbertas = (P.saidas || []).filter(function (s) { return OPEN.indexOf(s.status) >= 0; });

  var blank = {
    step: 1, saida: saidasAbertas.length ? '' : 'sem_data', mes: '', ano: '', flex: 'algumas_semanas',
    cidade: '', chegada: '', aereo: '', adultos: 2, criancas: [],
    quarto: '', quartos: '', compartilhar_ok: false, orc_valor: '', orc_moeda: 'BRL', orc_base: 'pessoa', obs: ''
  };
  var S = Object.assign({}, blank, T.session.load(KEY) || {});
  var contato = { nome: '', meio: 'whatsapp', valor: '', autoriza: false, marketing: false }; // só em memória
  var envio = { key: null, sig: null, busy: false, result: null };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function save() { var c = Object.assign({}, S); T.session.save(KEY, c); }
  function n(v) { var x = parseInt(v, 10); return isNaN(x) ? 0 : x; }

  function anos() { var y = now.getFullYear(); return [y, y + 1, y + 2]; }

  /* ---------- textos ---------- */
  var LBL = {
    flex: { datas_fixas: 'datas fixas', algumas_semanas: 'flexível em algumas semanas', bem_flexivel: 'bem flexível' },
    chegada: { moro_sp: 'mora em São Paulo ou região', por_conta: 'chega a Guarulhos por conta própria', precisa_voo: 'precisa de voo até Guarulhos', nao_sei: 'ainda não sabe como chega a Guarulhos' },
    aereo: { com: 'com aéreo', sem: 'sem aéreo (compra a passagem por conta própria)', tanto_faz: 'com ou sem aéreo' },
    quarto: { individual: 'quarto individual', casal: 'quarto de casal', amigos: 'quarto com amigos', familia: 'quarto para a família', compartilhar: 'aceita dividir quarto com outra pessoa do grupo', depois: 'decide o quarto depois' }
  };

  function periodoTxt() {
    if (S.saida && S.saida !== 'sem_data') {
      var s = saidasAbertas.filter(function (x) { return x.id === S.saida; })[0];
      return s ? 'a saída ' + s.rotulo : '';
    }
    if (S.mes === 'nao_sei') return 'período ainda a definir';
    if (!S.mes) return '';
    return MESES[n(S.mes) - 1] + (S.ano ? ' de ' + S.ano : '');
  }
  function pessoasTxt() {
    var a = n(S.adultos), c = S.criancas.length;
    var t = a + (a === 1 ? ' adulto' : ' adultos');
    if (c) t += ' e ' + c + (c === 1 ? ' criança' : ' crianças');
    return t;
  }

  /* Mensagem curta para a URL do WhatsApp: sem contato, sem idades individuais, sem observações. */
  function mensagemWhats() {
    var partes = ['Olá! Quero entrar na lista de interesse da excursão em grupo para ' + P.destino + ', com saída prevista de ' + P.origem_curta + '.'];
    partes.push((S.adultos + S.criancas.length > 1 ? 'Somos ' : 'Vou ') + (S.adultos + S.criancas.length > 1 ? pessoasTxt() : 'sozinho(a)') + '.');
    var pref = [];
    var per = periodoTxt();
    if (S.mes === 'nao_sei') pref.push('período ainda em aberto');
    else if (per) pref.push(per + (S.saida === 'sem_data' && S.flex ? ' (' + LBL.flex[S.flex] + ')' : ''));
    if (S.aereo) pref.push(LBL.aereo[S.aereo]);
    if (S.quarto) pref.push(LBL.quarto[S.quarto]);
    if (pref.length) partes.push('Preferências: ' + pref.join(', ') + '.');
    partes.push('Podem me avisar quando o roteiro e os valores estiverem definidos?');
    return partes.join(' ');
  }

  /* Resumo completo, legível, para copiar (inclui idades e orçamento; não sai na URL). */
  function resumo() {
    var L = ['Excursão em grupo: ' + P.titulo_curto, ''];
    L.push('Período: ' + (periodoTxt() || 'a definir') + (S.saida === 'sem_data' && S.mes && S.mes !== 'nao_sei' ? ' (' + LBL.flex[S.flex] + ')' : ''));
    if (S.cidade) L.push('Cidade de origem: ' + S.cidade);
    if (S.chegada) L.push('Até Guarulhos: ' + LBL.chegada[S.chegada]);
    if (S.aereo) L.push('Aéreo: ' + LBL.aereo[S.aereo]);
    L.push('Pessoas: ' + pessoasTxt());
    if (S.criancas.length) L.push('Idades das crianças na viagem: ' + S.criancas.map(function (x) { return x === '' ? '?' : x + ' anos'; }).join(', '));
    L.push('Quarto: ' + (S.quarto ? LBL.quarto[S.quarto] : 'a definir') + (S.quartos ? ' (' + S.quartos + (n(S.quartos) === 1 ? ' quarto)' : ' quartos)') : ''));
    if (S.orc_valor) L.push('Orçamento: ' + (S.orc_moeda === 'BRL' ? 'R$ ' : 'US$ ') + S.orc_valor + (S.orc_base === 'pessoa' ? ' por pessoa' : ' para o grupo todo'));
    if (S.obs) L.push('Observações: ' + S.obs);
    L.push('', 'A manifestação de interesse não garante vaga nem gera cobrança.');
    return L.join('\n');
  }

  /* Pedido estruturado (contrato do Codex, exemplos-v1.json > group_interest). */
  function payload() {
    var orc = null;
    var v = parseFloat(String(S.orc_valor).replace(/\./g, '').replace(',', '.'));
    if (S.orc_valor && !isNaN(v)) orc = { amount_minor: Math.round(v * 100), currency: S.orc_moeda, basis: S.orc_base === 'pessoa' ? 'per_person' : 'per_group' };
    return {
      schema_version: 1, kind: 'group_interest', product_id: P.id,
      departure_id: S.saida && S.saida !== 'sem_data' ? S.saida : null,
      origin: P.origem_code, destination: P.destino_code,
      month_preference: S.mes && S.mes !== 'nao_sei' ? n(S.mes) : null, year: S.ano ? n(S.ano) : null,
      flexibility: S.saida === 'sem_data' ? S.flex : null,
      origin_city: S.cidade || null, gru_arrival: S.chegada || null,
      flight_preference: ({ com: 'included', sem: 'not_included', tanto_faz: 'either' })[S.aereo] || null,
      rooms: [{ adults: n(S.adultos), child_ages: S.criancas.map(n) }],
      party_size: n(S.adultos) + S.criancas.length,
      room_preference: S.quarto || 'depois', rooms_count: S.quartos ? n(S.quartos) : null,
      share_room_consent: S.quarto === 'compartilhar' ? !!S.compartilhar_ok : null,
      budget: orc, notes: S.obs || null,
      consumes_seats: false, channel: 'website', locale: 'pt-BR',
      contact: API ? { first_name: contato.nome.trim(), channel: contato.meio, value: contato.valor.trim() } : null,
      consent: API ? { contact_about_this_trip: !!contato.autoriza, marketing: !!contato.marketing } : null
    };
  }

  /* ---------- validação ---------- */
  function validar(step) {
    var e = {};
    if (step === 1) {
      if (!S.saida) e.saida = 'Escolha uma saída ou “Outra data”.';
      if (S.saida === 'sem_data' && !S.mes) e.mes = 'Escolha o mês ou “Ainda não sei”.';
      if (n(S.adultos) < 1) e.adultos = 'Informe pelo menos 1 adulto.';
      if (n(S.adultos) > 20) e.adultos = 'Para mais de 20 adultos, fale conosco pelo WhatsApp.';
      S.criancas.forEach(function (a, i) {
        if (a === '' || n(a) < 0 || n(a) > 17) e['crianca' + i] = 'Informe a idade (0 a 17 anos) na data prevista da viagem.';
      });
    }
    if (step === 2) {
      if (!S.quarto) e.quarto = 'Escolha uma opção (pode ser “Decidir depois”).';
      if (S.quarto === 'compartilhar' && !S.compartilhar_ok) e.compartilhar_ok = 'Confirme que concorda antes de combinarmos quarto com outra pessoa.';
      if (S.quartos && (n(S.quartos) < 1 || n(S.quartos) > n(S.adultos) + S.criancas.length)) e.quartos = 'O número de quartos não pode ser maior que o de pessoas.';
      if (S.orc_valor && isNaN(parseFloat(String(S.orc_valor).replace(/\./g, '').replace(',', '.')))) e.orc_valor = 'Use só números, por exemplo 8000.';
    }
    if (step === 3 && API) {
      if (!contato.nome.trim()) e.nome = 'Informe seu primeiro nome.';
      if (!contato.valor.trim()) e.valor = contato.meio === 'email' ? 'Informe seu e-mail.' : 'Informe seu WhatsApp com DDD.';
      else if (contato.meio === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contato.valor.trim())) e.valor = 'Confira o e-mail.';
      else if (contato.meio === 'whatsapp' && contato.valor.replace(/\D/g, '').length < 10) e.valor = 'Confira o número, com DDD.';
      if (!contato.autoriza) e.autoriza = 'Precisamos da sua autorização para falar com você sobre esta excursão.';
    }
    return e;
  }

  /* ---------- render ---------- */
  function radio(name, val, label, cur, extra) {
    var id = name + '-' + val;
    return '<label class="xo" for="' + id + '"><input type="radio" id="' + id + '" name="' + name + '" value="' + esc(val) + '"' + (String(cur) === String(val) ? ' checked' : '') + (extra || '') + '><span>' + label + '</span></label>';
  }
  function err(e, k) { return e[k] ? '<p class="xerr" id="err-' + k + '">' + esc(e[k]) + '</p>' : ''; }
  function inv(e, k) { return e[k] ? ' aria-invalid="true" aria-describedby="err-' + k + '"' : ''; }

  function step1(e) {
    var h = '';
    if (saidasAbertas.length) {
      h += '<fieldset><legend>Qual saída você prefere?</legend><div class="xopts">' +
        saidasAbertas.map(function (s) { return radio('saida', s.id, esc(s.rotulo) + (s.status === 'lista_espera' ? ' <small>(lista de espera)</small>' : ''), S.saida); }).join('') +
        radio('saida', 'sem_data', 'Outra data', S.saida) + '</div>' + err(e, 'saida') + '</fieldset>';
    }
    if (S.saida === 'sem_data') {
      h += '<fieldset><legend>Quando você gostaria de viajar?</legend><div class="xrow">' +
        '<label>Mês<select name="mes"' + inv(e, 'mes') + '><option value="">Escolha</option>' +
        MESES.map(function (m, i) { return '<option value="' + (i + 1) + '"' + (String(S.mes) === String(i + 1) ? ' selected' : '') + '>' + m.charAt(0).toUpperCase() + m.slice(1) + '</option>'; }).join('') +
        '<option value="nao_sei"' + (S.mes === 'nao_sei' ? ' selected' : '') + '>Ainda não sei</option></select></label>' +
        '<label>Ano <small>(opcional)</small><select name="ano"><option value="">Tanto faz</option>' +
        anos().map(function (y) { return '<option' + (String(S.ano) === String(y) ? ' selected' : '') + '>' + y + '</option>'; }).join('') + '</select></label></div>' + err(e, 'mes') +
        (S.mes && S.mes !== 'nao_sei' ? '<div class="xopts xopts-3" role="radiogroup" aria-label="Flexibilidade">' + radio('flex', 'datas_fixas', 'Datas fixas', S.flex) + radio('flex', 'algumas_semanas', 'Flexível em algumas semanas', S.flex) + radio('flex', 'bem_flexivel', 'Bem flexível', S.flex) + '</div>' : '') +
        '</fieldset>';
    }
    h += '<fieldset><legend>De onde você sai?</legend>' +
      '<label>Sua cidade <small>(opcional)</small><input name="cidade" autocomplete="address-level2" maxlength="60" value="' + esc(S.cidade) + '" placeholder="Ex.: Belo Horizonte"></label>' +
      '<p class="xhint">A saída prevista é de ' + esc(P.origem_texto) + '. Não precisa saber agora como vai chegar lá.</p>' +
      '<div class="xopts">' + radio('chegada', 'moro_sp', 'Moro em São Paulo ou região', S.chegada) + radio('chegada', 'por_conta', 'Chego a Guarulhos por conta própria', S.chegada) + radio('chegada', 'precisa_voo', 'Preciso de voo até Guarulhos', S.chegada) + radio('chegada', 'nao_sei', 'Ainda não sei', S.chegada) + '</div></fieldset>';
    h += '<fieldset><legend>Aéreo até Cancún</legend><div class="xopts xopts-3">' + radio('aereo', 'com', 'Com aéreo', S.aereo) + radio('aereo', 'sem', 'Sem aéreo', S.aereo) + radio('aereo', 'tanto_faz', 'Tanto faz', S.aereo) + '</div><p class="xhint">É só a sua preferência. A opção com aéreo depende da confirmação do roteiro.</p></fieldset>';
    h += '<fieldset><legend>Quem vai com você</legend><p class="xhint">Conte só a sua família ou o seu grupo. Isso não é o tamanho da excursão.</p>' +
      '<div class="xcount"><span id="lbl-ad">Adultos</span><button type="button" class="xstep" data-act="ad-" aria-label="Menos um adulto">−</button><output aria-labelledby="lbl-ad">' + n(S.adultos) + '</output><button type="button" class="xstep" data-act="ad+" aria-label="Mais um adulto">+</button></div>' + err(e, 'adultos') +
      '<div class="xcount"><span id="lbl-cr">Crianças e adolescentes <small>(até 17 anos)</small></span><button type="button" class="xstep" data-act="cr-" aria-label="Menos uma criança">−</button><output aria-labelledby="lbl-cr">' + S.criancas.length + '</output><button type="button" class="xstep" data-act="cr+" aria-label="Mais uma criança">+</button></div>' +
      S.criancas.map(function (a, i) {
        return '<label class="xage">Idade da criança ' + (i + 1) + ' na data prevista<select name="crianca" data-i="' + i + '"' + inv(e, 'crianca' + i) + '><option value="">Escolha</option>' +
          Array.apply(null, Array(18)).map(function (_, k) { return '<option value="' + k + '"' + (String(a) === String(k) ? ' selected' : '') + '>' + (k === 0 ? 'Menos de 1 ano' : k + (k === 1 ? ' ano' : ' anos')) + '</option>'; }).join('') + '</select></label>' + err(e, 'crianca' + i);
      }).join('') + '</fieldset>';
    return h;
  }

  function step2(e) {
    var h = '<fieldset><legend>Como vocês preferem ficar?</legend><div class="xopts">' +
      radio('quarto', 'individual', 'Quarto individual', S.quarto) + radio('quarto', 'casal', 'Casal', S.quarto) +
      radio('quarto', 'amigos', 'Com amigos', S.quarto) + radio('quarto', 'familia', 'Família', S.quarto) +
      radio('quarto', 'compartilhar', 'Aceito dividir quarto com outra pessoa do grupo', S.quarto) + radio('quarto', 'depois', 'Decidir depois', S.quarto) +
      '</div>' + err(e, 'quarto');
    if (S.quarto === 'compartilhar') {
      h += '<label class="xcheck"><input type="checkbox" name="compartilhar_ok"' + (S.compartilhar_ok ? ' checked' : '') + inv(e, 'compartilhar_ok') + '><span>Concordo que a equipe me consulte antes de combinar quarto com outra pessoa. Nada é combinado sem a minha confirmação.</span></label>' + err(e, 'compartilhar_ok');
    }
    h += '<label>Quantos quartos? <small>(opcional)</small><input name="quartos" type="number" inputmode="numeric" min="1" max="20" value="' + esc(S.quartos) + '"' + inv(e, 'quartos') + '></label>' + err(e, 'quartos') + '</fieldset>';
    h += '<fieldset><legend>Orçamento <small>(opcional)</small></legend><p class="xhint">Ajuda a montar uma proposta do seu jeito. Não é compromisso.</p><div class="xrow xrow-3">' +
      '<label>Valor<input name="orc_valor" inputmode="decimal" maxlength="12" value="' + esc(S.orc_valor) + '" placeholder="Ex.: 8000"' + inv(e, 'orc_valor') + '></label>' +
      '<label>Moeda<select name="orc_moeda"><option value="BRL"' + (S.orc_moeda === 'BRL' ? ' selected' : '') + '>Real (R$)</option><option value="USD"' + (S.orc_moeda === 'USD' ? ' selected' : '') + '>Dólar (US$)</option></select></label>' +
      '<label>Referência<select name="orc_base"><option value="pessoa"' + (S.orc_base === 'pessoa' ? ' selected' : '') + '>Por pessoa</option><option value="grupo"' + (S.orc_base === 'grupo' ? ' selected' : '') + '>Para todos juntos</option></select></label></div>' + err(e, 'orc_valor') + '</fieldset>';
    h += '<fieldset><legend>Algo que devemos saber? <small>(opcional)</small></legend><textarea aria-label="Observações" name="obs" maxlength="400" rows="3" placeholder="Ex.: comemoração, preferências de passeio">' + esc(S.obs) + '</textarea><p class="xhint">Não escreva documentos, dados de cartão nem nomes de crianças.</p></fieldset>';
    return h;
  }

  function linha(rot, val, passo) { return '<div class="xsum-row"><dt>' + rot + '</dt><dd>' + esc(val) + '</dd><dd><button type="button" class="xedit" data-go="' + passo + '">Editar</button></dd></div>'; }

  function step3(e) {
    var h = '<dl class="xsum">' +
      linha('Período', (periodoTxt() || 'a definir') + (S.saida === 'sem_data' && S.mes && S.mes !== 'nao_sei' ? ' (' + LBL.flex[S.flex] + ')' : ''), 1) +
      linha('Saída', (S.cidade ? S.cidade + ', ' : '') + (S.chegada ? LBL.chegada[S.chegada] : 'via ' + P.origem_texto), 1) +
      linha('Aéreo', S.aereo ? LBL.aereo[S.aereo] : 'sem preferência', 1) +
      linha('Pessoas', pessoasTxt() + (S.criancas.length ? ' (idades: ' + S.criancas.join(', ') + ')' : ''), 1) +
      linha('Quarto', (S.quarto ? LBL.quarto[S.quarto] : 'a definir') + (S.quartos ? ', ' + S.quartos + ' quarto(s)' : ''), 2) +
      (S.orc_valor ? linha('Orçamento', (S.orc_moeda === 'BRL' ? 'R$ ' : 'US$ ') + S.orc_valor + (S.orc_base === 'pessoa' ? ' por pessoa' : ' para todos'), 2) : '') +
      (S.obs ? linha('Observações', S.obs, 2) : '') + '</dl>';
    h += '<p class="xnote">A manifestação de interesse não garante vaga nem gera cobrança.</p>';
    if (API) {
      h += '<fieldset><legend>Como falamos com você</legend>' +
        '<label>Primeiro nome<input name="c_nome" autocomplete="given-name" maxlength="40" value="' + esc(contato.nome) + '"' + inv(e, 'nome') + '></label>' + err(e, 'nome') +
        '<div class="xopts xopts-3">' + radio('c_meio', 'whatsapp', 'WhatsApp', contato.meio) + radio('c_meio', 'email', 'E-mail', contato.meio) + '</div>' +
        '<label>' + (contato.meio === 'email' ? 'E-mail' : 'WhatsApp com DDD') + '<input name="c_valor" ' + (contato.meio === 'email' ? 'type="email" autocomplete="email"' : 'type="tel" autocomplete="tel" inputmode="tel"') + ' maxlength="80" value="' + esc(contato.valor) + '"' + inv(e, 'valor') + '></label>' + err(e, 'valor') +
        '<label class="xcheck"><input type="checkbox" name="c_autoriza"' + (contato.autoriza ? ' checked' : '') + inv(e, 'autoriza') + '><span>Autorizo a TravelOS a falar comigo sobre esta excursão.</span></label>' + err(e, 'autoriza') +
        '<label class="xcheck"><input type="checkbox" name="c_marketing"' + (contato.marketing ? ' checked' : '') + '><span>Quero receber novidades de outras viagens da TravelOS (opcional).</span></label></fieldset>';
    }
    return h;
  }

  function resultado() {
    var r = envio.result;
    if (!r) return '';
    if (r.ok) {
      var d = r.data || {};
      return '<div class="xok" role="status"><b>Recebemos o seu interesse' + (r.demo ? ' (demonstração, nada foi enviado)' : '') + '.</b> Protocolo: <span class="mono">' + esc(d.public_reference || '') + '</span>. ' +
        'Situação: lista de interesse. Isso não reserva vaga nem gera cobrança.</div>';
    }
    var msg = ({ invalid: 'Alguns dados precisam de ajuste. Confira os campos e tente de novo.', rate_limited: 'Muitas tentativas em pouco tempo. Aguarde um minuto e tente de novo.', unavailable: 'Nosso sistema está indisponível agora. Seus dados continuam aqui: tente de novo ou envie pelo WhatsApp.', unknown: 'Não conseguimos confirmar o envio. Tente de novo: não vai duplicar o seu pedido.', conflict: 'Algo mudou nesta excursão. Atualize a página e confira antes de enviar.' })[r.error] || 'Não foi possível enviar agora. Tente de novo ou use o WhatsApp.';
    return '<div class="xfail" role="alert">' + msg + '</div>';
  }

  function render(focusTop, errs) {
    errs = errs || {};
    var titles = ['Viagem e pessoas', 'Quartos e preferências', 'Revisão e envio'];
    var h = (T.config.mode === 'demo' ? '<p class="xfail" role="note"><b>DEMONSTRAÇÃO.</b> Nada é enviado. Não publicar.</p>' : '') + '<div class="xprog" aria-hidden="true"><span style="width:' + (S.step * 33.34) + '%"></span></div>' +
      '<p class="xstepn" id="xstep-title" tabindex="-1">Passo ' + S.step + ' de 3 · <b>' + titles[S.step - 1] + '</b></p>';
    h += '<form novalidate>' + (S.step === 1 ? step1(errs) : S.step === 2 ? step2(errs) : step3(errs));
    if (Object.keys(errs).length) h += '<p class="xerr" role="alert">Confira os campos marcados.</p>';
    h += '<div class="xnav">' + (S.step > 1 ? '<button type="button" class="btn btn-ghost" data-act="back">Voltar</button>' : '<span></span>');
    if (S.step < 3) h += '<button type="submit" class="btn btn-primary">Continuar</button>';
    h += '</div></form>';
    if (S.step === 3) {
      h += resultado();
      var wa = T.waLink(mensagemWhats());
      if (API && !(envio.result && envio.result.ok)) {
        h += '<div class="xsend"><button type="button" class="btn btn-primary xbig" data-act="send"' + (envio.busy ? ' disabled aria-busy="true"' : '') + '>' + (envio.busy ? 'Enviando…' : esc(P.cta)) + '</button></div>';
      }
      if (!API || (envio.result && (envio.result.ok || envio.result.error))) {
        h += '<div class="xsend"><a class="btn btn-primary xbig" href="' + esc(wa) + '" target="_blank" rel="noopener" data-wa-exc>' + (API && envio.result && envio.result.ok ? 'Continuar no WhatsApp' : 'Enviar meu interesse pelo WhatsApp') + '</a>' +
          '<p class="xhint">Abrimos o WhatsApp com uma mensagem curta. Ela só chega à nossa equipe quando você tocar em enviar lá.</p>' +
          '<p id="xwa-info" class="xhint" aria-live="polite"></p>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-act="copy">Copiar resumo completo</button> <span id="xcopy-msg" class="xhint" aria-live="polite"></span>' +
          '<p class="xhint">O resumo completo traz as idades e o orçamento. Cole no WhatsApp se quiser mandar esses detalhes.</p></div>';
      }
    }
    h += '<p class="xclear"><button type="button" class="xlink" data-act="clear">Limpar minhas escolhas</button></p>';
    root.innerHTML = h;
    if (focusTop) { var t = document.getElementById('xstep-title'); if (t) { t.focus({ preventScroll: true }); root.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }
    else if (Object.keys(errs).length) { var f = root.querySelector('[aria-invalid="true"]'); if (f) f.focus(); }
  }

  /* ---------- eventos ---------- */
  root.addEventListener('change', function (ev) {
    var el = ev.target, nm = el.name; if (!nm) return;
    if (nm === 'crianca') { S.criancas[n(el.getAttribute('data-i'))] = el.value; }
    else if (nm === 'c_nome') contato.nome = el.value;
    else if (nm === 'c_valor') contato.valor = el.value;
    else if (nm === 'c_meio') { contato.meio = el.value; contato.valor = ''; }
    else if (nm === 'c_autoriza') contato.autoriza = el.checked;
    else if (nm === 'c_marketing') contato.marketing = el.checked;
    else if (el.type === 'checkbox') S[nm] = el.checked;
    else S[nm] = el.value;
    if (nm === 'quarto' && el.value !== 'compartilhar') S.compartilhar_ok = false;
    envio.result = envio.result && envio.result.ok ? envio.result : null;
    save();
    if (['saida', 'mes', 'quarto', 'c_meio'].indexOf(nm) >= 0) render(false);
  });
  root.addEventListener('input', function (ev) {
    var el = ev.target, nm = el.name;
    if (nm === 'c_nome') contato.nome = el.value;
    else if (nm === 'c_valor') contato.valor = el.value;
    else if (['cidade', 'orc_valor', 'obs', 'quartos'].indexOf(nm) >= 0) { S[nm] = el.value; save(); }
  });
  root.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var e = validar(S.step);
    if (Object.keys(e).length) return render(false, e);
    S.step = Math.min(3, S.step + 1); save(); render(true);
  });
  root.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-act],[data-go],[data-wa-exc]'); if (!b) return;
    if (b.hasAttribute('data-wa-exc')) {
      var info = document.getElementById('xwa-info');
      if (info) info.textContent = 'Se o WhatsApp não abriu, use “Copiar resumo completo” e mande para nossa equipe.';
      return; // o site já mede este clique como whatsapp_click (uma vez)
    }
    if (b.hasAttribute('data-go')) { S.step = n(b.getAttribute('data-go')); save(); return render(true); }
    var a = b.getAttribute('data-act');
    if (a === 'ad+') S.adultos = Math.min(20, n(S.adultos) + 1);
    if (a === 'ad-') S.adultos = Math.max(1, n(S.adultos) - 1);
    if (a === 'cr+' && S.criancas.length < 10) S.criancas.push('');
    if (a === 'cr-') S.criancas.pop();
    if (a === 'back') { S.step = Math.max(1, S.step - 1); save(); return render(true); }
    if (a === 'clear') { T.session.clear(KEY); S = Object.assign({}, blank, { criancas: [] }); contato = { nome: '', meio: 'whatsapp', valor: '', autoriza: false, marketing: false }; envio = { key: null, sig: null, busy: false, result: null }; return render(true); }
    if (a === 'copy') {
      var txt = resumo(), m = document.getElementById('xcopy-msg');
      var done = function () { if (m) m.textContent = 'Resumo copiado.'; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, function () { fallbackCopy(txt); done(); });
      else { fallbackCopy(txt); done(); }
      return;
    }
    if (a === 'send') return enviar();
    save(); render(false);
  });

  function fallbackCopy(t) {
    var ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) {} document.body.removeChild(ta);
  }

  function enviar() {
    if (envio.busy) return;
    var e = validar(3);
    if (Object.keys(e).length) return render(false, e);
    var body = payload(), sig = JSON.stringify(body);
    if (envio.sig !== sig) { envio.sig = sig; envio.key = T.newIdempotencyKey(); } // mesmo envio lógico = mesma chave
    envio.busy = true; envio.result = null; render(false);
    T.submitRequest(body, envio.key).then(function (r) {
      envio.busy = false; envio.result = r;
      if (r.ok && !r.demo) T.track('group_interest_submitted', { produto: P.id }); // só após confirmação do servidor
      render(false);
    });
  }

  render(false);
})();
