(function () {
  'use strict';
  const M = window.MB, $ = s => document.querySelector(s);
  const NOMES_MES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  let db, registros = [], editando = null;

  /* ---------- IndexedDB ---------- */
  function abrir() {
    return new Promise((ok, falha) => {
      const req = indexedDB.open('meu-bolso', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('lancamentos', { keyPath: 'id' });
      req.onsuccess = () => { req.result.onversionchange = () => req.result.close(); ok(req.result); };
      req.onerror = () => falha(req.error);
    });
  }
  function transacao(modo, fn) {
    return new Promise((ok, falha) => {
      const tx = db.transaction('lancamentos', modo);
      const r = fn(tx.objectStore('lancamentos'));
      tx.oncomplete = () => ok(r && r.result);
      tx.onerror = tx.onabort = () => falha(tx.error);
    });
  }
  async function recarregar() {
    registros = await transacao('readonly', s => s.getAll());
    atualizarAnos(); desenhar();
  }

  /* ---------- utilidades de tela ---------- */
  function el(tag, texto, classe) { // textContent: o texto nunca é interpretado como HTML
    const e = document.createElement(tag);
    if (texto !== undefined) e.textContent = texto;
    if (classe) e.className = classe;
    return e;
  }
  let tempoToast;
  function toast(t) { $('#toast').textContent = t; clearTimeout(tempoToast); tempoToast = setTimeout(() => $('#toast').textContent = '', 4000); }
  function confirmar(texto, rotulo) {
    const d = $('#dlg-conf');
    $('#conf-texto').textContent = texto; $('#conf-sim').textContent = rotulo; d.returnValue = '';
    d.showModal();
    return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue === 'sim'), { once: true }));
  }
  const novoId = () => crypto.randomUUID ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

  async function entregarArquivo(nome, conteudo, tipo) {
    const arquivo = new File([conteudo], nome, { type: tipo });
    // No iPhone, a folha de compartilhamento é mais confiável que o download no app instalado.
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios && navigator.canShare && navigator.canShare({ files: [arquivo] })) {
      try { await navigator.share({ files: [arquivo] }); return true; }
      catch (e) { if (e.name === 'AbortError') return false; }
    }
    const a = el('a'); a.href = URL.createObjectURL(arquivo); a.download = nome;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    return true;
  }

  /* ---------- painel, alertas, histórico ---------- */
  function atualizarAnos() {
    const sel = $('#f-ano'), atual = sel.value || String(new Date().getFullYear());
    const anos = [...new Set(['2026', '2027', atual, ...registros.map(r => r.data.slice(0, 4))])].sort();
    sel.replaceChildren(...anos.map(a => new Option(a, a)));
    sel.value = atual;
  }
  const periodo = () => M.noPeriodo(registros, $('#f-ano').value, $('#f-mes').value);

  function botao(texto, acao, classe, rotulo) {
    const b = el('button', texto, classe); b.type = 'button'; b.onclick = acao;
    if (rotulo) b.setAttribute('aria-label', rotulo);
    return b;
  }

  function desenhar() {
    const lista = periodo(), t = M.totais(lista);
    for (const [id, v] of [['entradas', t.entradas], ['despesas', t.despesas], ['saldo', t.saldo], ['realizado', t.saldoRealizado], ['apagar', t.aPagar], ['areceber', t.aReceber]])
      $('#s-' + id).textContent = M.reais(v);
    $('#s-saldo').className = t.saldo < 0 ? 'neg' : 'pos';

    const filtro = $('#f-filtro').value, sinal = $('#f-ordem').value === 'asc' ? 1 : -1;
    const itens = lista.filter(r => filtro === 'todos' || (filtro === 'pendente' ? r.status === 'pendente' : r.tipo === filtro))
      .sort((a, b) => sinal * a.data.localeCompare(b.data) || a.descricao.localeCompare(b.descricao, 'pt-BR'));
    $('#vazio').hidden = itens.length > 0;
    $('#lista').replaceChildren(...itens.map(item));
    desenharQuadro(); desenharMensal(); desenharAlertas();
  }

  async function marcarPaga(r) {
    if (!await confirmar(`Marcar "${r.descricao}" (${M.reais(r.centavos)}) como paga?`, 'Marcar como paga')) return;
    await transacao('readwrite', s => s.put({ ...r, status: 'pago' })); await recarregar(); toast('Conta marcada como paga.');
  }

  const ROTULO = { pago: '✓ Pago', pendente: '● Pendente', atrasado: '! Atrasado' };
  function desenharQuadro() {
    const ano = $('#f-ano').value, per = $('#f-mes').value, hoje = M.hojeISO();
    const lista = M.quadroVencimentos(registros, ano, per);
    const soma = { pago: [0, 0], pendente: [0, 0], atrasado: [0, 0] };
    const blocos = [];
    let mesAtual = '', ul;
    for (const r of lista) {
      const sit = M.situacao(r, hoje), venc = M.vencimentoDe(r);
      soma[sit][0]++; soma[sit][1] += r.centavos;
      if (venc.slice(5, 7) !== mesAtual) {
        mesAtual = venc.slice(5, 7); ul = el('ul');
        blocos.push(el('h3', `${NOMES_MES[+mesAtual - 1]} de ${ano}`), ul);
      }
      const li = el('li', undefined, 'conta ' + sit);
      const dia = el('span', venc.slice(8), 'dia'); dia.setAttribute('aria-label', 'Dia ' + +venc.slice(8));
      const meio = el('div', undefined, 'meio');
      meio.append(el('span', r.descricao), el('span', ROTULO[sit], 'selo'));
      const fim = el('div', undefined, 'fim');
      fim.append(el('span', M.reais(r.centavos)));
      const acoes = el('div', undefined, 'mini');
      if (sit !== 'pago') acoes.append(botao('Pagar', () => marcarPaga(r), '', `Marcar ${r.descricao} como paga`));
      if (sit !== 'pago') acoes.append(botao('Google', () => googleAgenda(r), '', `Adicionar ${r.descricao} ao Google Agenda`));
      acoes.append(botao('Editar', () => abrirForm(r), '', `Editar ${r.descricao}, dia ${+venc.slice(8)}`));
      fim.append(acoes);
      li.append(dia, meio, fim); ul.append(li);
    }
    $('#quadro').replaceChildren(...blocos);
    $('#vazio-venc').hidden = lista.length > 0;
    $('#resumo-venc').replaceChildren(...['pago', 'pendente', 'atrasado'].map(k =>
      el('span', `${ROTULO[k]}: ${M.reais(soma[k][1])} (${soma[k][0]})`, 'selo ' + k)));
    const b = $('#copiar');
    b.hidden = !+per || !M.copiarMesAnterior(registros, +ano, +per, () => 'x').length;
    b.textContent = +per ? `Copiar lançamentos do mês anterior para ${NOMES_MES[per - 1].toLowerCase()}` : '';
  }
  $('#copiar').onclick = async () => {
    const ano = +$('#f-ano').value, mes = +$('#f-mes').value;
    const novos = M.copiarMesAnterior(registros, ano, mes, novoId);
    const t = M.totais(novos);
    if (!await confirmar(`Criar ${novos.length} lançamento(s) pendente(s) em ${NOMES_MES[mes - 1]} de ${ano}: ${M.reais(t.despesas)} em despesas e ${M.reais(t.entradas)} em entradas, repetidos do mês anterior? Confira os valores depois.`, 'Criar')) return;
    await transacao('readwrite', s => { novos.forEach(r => s.add(r)); });
    await recarregar(); toast(`${novos.length} lançamento(s) criados.`);
  };

  const numero = c => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function linha(rotulo, t) {
    const tr = el('tr'), th = el('th'); th.scope = 'row';
    th.append(rotulo);
    tr.append(th, el('td', numero(t.entradas)), el('td', numero(t.despesas)), el('td', numero(t.saldo), t.saldo < 0 ? 'neg' : 'pos'));
    return tr;
  }
  function desenharMensal() {
    const ano = $('#f-ano').value, per = $('#f-mes').value, meses = M.mesesDe(per);
    // um único mês selecionado continua mostrando o ano inteiro para comparação
    const mostrar = +per ? M.mesesDe(0) : meses;
    $('#mensal').replaceChildren(...mostrar.map(m => {
      const nome = NOMES_MES[m - 1];
      const b = botao(nome.slice(0, 3), () => { $('#f-mes').value = m; desenhar(); $('#t-painel').scrollIntoView(); }, 'elo', `Abrir ${nome}`);
      const tr = linha(b, M.totais(M.noPeriodo(registros, ano, m)));
      if (+per === m) tr.className = 'atual';
      return tr;
    }));
    const rotulo = per === 's1' ? '1º sem.' : per === 's2' ? '2º sem.' : 'Ano';
    $('#mensal-total').replaceChildren(linha(rotulo, M.totais(M.noPeriodo(registros, ano, +per ? 0 : per))));
  }

  function item(r) {
    const li = el('li', undefined, 'item');
    const topo = el('div', undefined, 'topo');
    topo.append(el('span', r.descricao), el('span', (r.tipo === 'entrada' ? '+ ' : '− ') + M.reais(r.centavos), r.tipo === 'entrada' ? 'pos' : 'neg'));
    const meta = `${M.dataBR(r.data)} · ${r.tipo === 'entrada' ? 'Entrada' : 'Despesa'} · ${r.categoria} · ${r.status[0].toUpperCase() + r.status.slice(1)}`
      + (r.vencimento && r.status === 'pendente' ? ` · vence ${M.dataBR(r.vencimento)}` : '');
    li.append(topo, el('p', meta, 'meta'));
    if (r.observacao) li.append(el('p', r.observacao, 'obs'));
    const acoes = el('div', undefined, 'linha');
    acoes.append(botao('Editar', () => abrirForm(r), '', `Editar ${r.descricao}`), botao('Excluir', () => excluir(r), 'perigo', `Excluir ${r.descricao}`));
    if (r.tipo === 'despesa' && r.status === 'pendente' && r.vencimento)
      acoes.append(botao('Calendário', () => calendario([r]), '', `Adicionar ${r.descricao} ao Calendário`));
    li.append(acoes);
    return li;
  }

  const prazo = d => d < 0 ? `venceu há ${-d} dia${d < -1 ? 's' : ''}` : d === 0 ? 'vence hoje' : `vence em ${d} dia${d > 1 ? 's' : ''}`;

  function desenharAlertas() { // considera todos os períodos, não só o filtrado
    const av = M.lembretes(registros, M.hojeISO());
    $('#alertas').hidden = !av.length;
    $('#lista-alertas').replaceChildren(...av.slice(0, 3).map(({ r, dias }) => {
      const li = el('li', undefined, 'item');
      li.append(el('p', `${r.descricao}: ${M.reais(r.centavos)}, ${prazo(dias)} (${M.dataBR(r.vencimento)})`));
      const acoes = el('div', undefined, 'linha');
      acoes.append(botao('Marcar como paga', () => marcarPaga(r), '', `Marcar ${r.descricao} como paga`), botao('Editar', () => abrirForm(r), '', `Editar ${r.descricao}`));
      li.append(acoes);
      return li;
    }));
    if (av.length > 3) $('#lista-alertas').append(el('li', `E mais ${av.length - 3}. Veja todas no Quadro de vencimentos.`, 'item'));
  }

  /* ---------- formulário ---------- */
  const f = $('#form');
  function ajustarTipo(status) {
    const e = f.tipo.value === 'entrada', feito = e ? 'recebido' : 'pago';
    f.status.replaceChildren(new Option(e ? 'Recebido' : 'Pago', feito), new Option('Pendente', 'pendente'));
    f.status.value = status === 'pendente' ? 'pendente' : feito;
    $('#campos-venc').hidden = e;
  }
  f.tipo.onchange = () => ajustarTipo(f.status.value);
  f.status.onchange = () => ajustarTipo(f.status.value);

  function abrirForm(r, aviso) {
    editando = r && r.id ? r.id : null;
    f.reset(); $('#msg-form').textContent = '';
    $('#dlg-titulo').textContent = editando ? 'Editar lançamento' : aviso ? 'Confira antes de salvar' : 'Novo lançamento';
    $('#dlg-aviso').textContent = aviso || '';
    const v = { tipo: 'despesa', data: M.hojeISO(), descricao: '', categoria: 'Outros', status: 'pago', observacao: '', vencimento: '', avisarDias: 1, ...r };
    for (const k of ['tipo', 'data', 'descricao', 'categoria', 'observacao', 'vencimento', 'avisarDias']) f[k].value = v[k];
    f.valor.value = v.centavos ? (v.centavos / 100).toFixed(2).replace('.', ',') : '';
    ajustarTipo(v.status);
    $('#dlg').showModal();
  }

  let salvando = false;
  f.onsubmit = async ev => {
    ev.preventDefault();
    if (salvando) return;
    const erro = (m, campo) => { $('#msg-form').textContent = m; f[campo].focus(); };
    if (!M.dataValida(f.data.value)) return erro('Informe uma data válida.', 'data');
    if (!f.descricao.value.trim()) return erro('Informe a descrição.', 'descricao');
    const centavos = M.paraCentavos(f.valor.value);
    if (centavos === null) return erro('Informe um valor positivo, como 825,90.', 'valor');
    const temVenc = !$('#campos-venc').hidden;
    const reg = M.limparRegistro({
      id: editando || novoId(), tipo: f.tipo.value, data: f.data.value, descricao: f.descricao.value, categoria: f.categoria.value,
      centavos, status: f.status.value, observacao: f.observacao.value,
      vencimento: temVenc ? f.vencimento.value : '', avisarDias: +f.avisarDias.value,
    });
    salvando = true;
    try {
      await transacao('readwrite', s => s.put(reg));
      $('#dlg').close(); $('#comando').value = '';
      const [ano, mes] = reg.data.split('-');
      await recarregar();
      // mostra o período do que foi salvo
      if ($('#f-ano').value !== ano || !M.mesesDe($('#f-mes').value).includes(+mes)) {
        atualizarAnos(); $('#f-ano').value = ano; $('#f-mes').value = +mes; desenhar();
      }
      toast('Lançamento salvo.'); notificar(); persistir();
    } catch (e) { $('#msg-form').textContent = 'Não foi possível salvar. Verifique o espaço do aparelho e tente de novo.'; }
    finally { salvando = false; }
  };
  $('#cancelar').onclick = () => $('#dlg').close();
  $('#novo').onclick = () => abrirForm();

  async function excluir(r) {
    if (!await confirmar(`Excluir "${r.descricao}" de ${M.dataBR(r.data)} (${M.reais(r.centavos)})? Não é possível desfazer.`, 'Excluir')) return;
    await transacao('readwrite', s => s.delete(r.id)); await recarregar(); toast('Lançamento excluído.');
  }

  /* ---------- comando e voz ---------- */
  $('#form-comando').onsubmit = ev => {
    ev.preventDefault();
    const res = M.interpretarComando($('#comando').value);
    $('#msg-comando').textContent = res.ok ? '' : res.erro;
    if (!res.ok) return;
    const d = res.dados, hoje = M.hojeISO(), mesTxt = `${d.ano}-${M.pad(d.mes)}`;
    const data = hoje.startsWith(mesTxt) ? hoje : `${mesTxt}-01`;
    abrirForm({ ...d, data }, `O comando não informa o dia. Sugerimos ${M.dataBR(data)}: ajuste se precisar.${d.status === 'pendente' && d.tipo === 'despesa' ? ' Se quiser lembrete, preencha o vencimento.' : ''}`);
  };

  const Voz = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (Voz) {
    const mic = $('#mic'); mic.hidden = false;
    let rec = null, autorizado = false;
    mic.onclick = async () => {
      if (rec) { rec.stop(); return; }
      if (!navigator.onLine) { $('#msg-comando').textContent = 'O botão Falar precisa de internet. Offline, digite ou tente o ditado do teclado.'; return; }
      if (!autorizado) autorizado = await confirmar('Este botão usa o reconhecimento de voz do navegador, que pode enviar o áudio à Apple, ao Google ou a outra empresa do navegador para transcrever. Deseja continuar?', 'Continuar');
      if (!autorizado) return;
      rec = new Voz(); rec.lang = 'pt-BR'; rec.interimResults = false;
      rec.onresult = e => { $('#comando').value = e.results[0][0].transcript.toLowerCase(); $('#msg-comando').textContent = ''; toast('Confira o texto e toque em “Revisar lançamento”.'); };
      rec.onerror = () => $('#msg-comando').textContent = 'Não foi possível ouvir. Use o 🎤 do teclado ou digite.';
      rec.onend = () => { rec = null; mic.textContent = '🎤 Falar'; };
      try { rec.start(); mic.textContent = '⏹ Parar'; } catch (e) { rec = null; }
    };
  }

  /* ---------- lembretes ---------- */
  async function calendario(lista) {
    const com = lista.filter(r => r.tipo === 'despesa' && r.status === 'pendente' && r.vencimento);
    if (!com.length) return toast('Não há despesas pendentes com data de vencimento.');
    await entregarArquivo('meu-bolso-vencimentos.ics', M.gerarICS(com), 'text/calendar');
  }
  $('#ics-todos').onclick = () => calendario(registros);

  const temNotif = 'Notification' in window && 'serviceWorker' in navigator;
  function statusNotif() {
    $('#permitir-notif').hidden = !temNotif || Notification.permission !== 'default';
    $('#status-notif').textContent = !temNotif ? 'Notificações indisponíveis aqui. No iPhone, instale o app na Tela de Início (iOS 16.4 ou mais novo).'
      : Notification.permission === 'granted' ? 'Notificações ativadas: aparecem enquanto o app é aberto ou usado. Com o app fechado, use o Calendário.'
      : Notification.permission === 'denied' ? 'Notificações bloqueadas nos ajustes do aparelho.' : '';
  }
  $('#permitir-notif').onclick = async () => { await Notification.requestPermission(); statusNotif(); notificar(); };

  async function notificar() {
    if (!temNotif || Notification.permission !== 'granted') return;
    const hoje = M.hojeISO();
    let visto = {};
    try { visto = JSON.parse(localStorage.getItem('mb-avisos')) || {}; } catch (e) { /* sem registro */ }
    const reg = await navigator.serviceWorker.ready;
    for (const { r, dias } of M.lembretes(registros, hoje)) {
      if (visto[r.id] === hoje) continue;
      try {
        await reg.showNotification('Meu Bolso', { body: `${r.descricao} ${prazo(dias)} (${M.dataBR(r.vencimento)})`, icon: 'icons/icon-192.png', tag: r.id });
        visto[r.id] = hoje;
      } catch (e) { return; }
    }
    try { localStorage.setItem('mb-avisos', JSON.stringify(visto)); } catch (e) { /* opcional */ }
  }

  async function googleAgenda(r) {
    if (!await confirmar(`Abrir o Google Agenda? O nome "${r.descricao}", o valor e o vencimento serão enviados ao Google. Lá, toque em Salvar.`, 'Abrir')) return;
    window.open(M.linkGoogleAgenda(r), '_blank', 'noopener,noreferrer');
  }

  $('#excel').onclick = async () => {
    const ano = $('#f-ano').value;
    if (!M.noPeriodo(registros, ano, 0).length) return $('#msg-excel').textContent = `Não há lançamentos em ${ano}.`;
    if (await entregarArquivo(`meu-bolso-${ano}.xlsx`, M.gerarXLSX(registros, ano, M.hojeISO()), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))
      $('#msg-excel').textContent = 'Planilha gerada. Confira se o arquivo foi salvo.';
  };

  /* ---------- importar a planilha de contas ---------- */
  $('#planilha').onchange = async ev => {
    const arq = ev.target.files[0]; ev.target.value = '';
    if (!arq) return;
    const msg = (t, ok) => { const m = $('#msg-planilha'); m.textContent = t; m.className = 'msg' + (ok ? ' ok' : ''); };
    msg('Lendo a planilha…', true);
    let res;
    try {
      if (arq.size > 10e6) throw new Error('Arquivo grande demais.');
      res = await window.MBPlanilha.ler(await arq.arrayBuffer(), 2026, { pagarAteOutubro: $('#op-pagas').checked, copiarDezembro: $('#op-dez').checked });
    } catch (e) { return msg(`Não foi possível ler: ${e.message} Nada foi alterado.`); }
    const lista = res.registros.map(M.limparRegistro).filter(Boolean);
    const ids = new Set(registros.map(r => r.id)), novos = lista.filter(r => !ids.has(r.id));
    if (!novos.length) return msg(`Nada novo: os ${lista.length} registros dessa planilha já estão no app.`, true);
    const t = M.totais(novos);
    const aviso = res.divergentes.length ? `\n\nAtenção: o total não confere com a planilha em: ${res.divergentes.join(', ')}.` : '';
    if (!await confirmar(`Encontrei ${res.meses.length} meses de 2026 (${res.meses.join(', ')}).\n\nCriar ${novos.length} registros?\nReceitas: ${M.reais(t.entradas)}\nDespesas: ${M.reais(t.despesas)}\nPendente a pagar: ${M.reais(t.aPagar)}${aviso}`, 'Importar')) return msg('Importação cancelada.');
    try {
      await transacao('readwrite', s => { novos.forEach(r => s.add(r)); });
      $('#f-ano').value = '2026'; await recarregar(); persistir();
      msg(`${novos.length} registro(s) importado(s).`, true);
    } catch (e) { msg('Não foi possível salvar. Verifique o espaço do aparelho.'); }
  };

  /* ---------- backup ---------- */
  const msgBackup = (t, ok) => { const m = $('#msg-backup'); m.textContent = t; m.className = 'msg' + (ok ? ' ok' : ''); };
  $('#exportar').onclick = async () => {
    if (!registros.length) return msgBackup('Ainda não há lançamentos para exportar.');
    const dados = JSON.stringify({ app: 'meu-bolso', versao: 1, exportadoEm: new Date().toISOString(), lancamentos: registros }, null, 2);
    if (await entregarArquivo(`meu-bolso-backup-${M.hojeISO()}.json`, dados, 'application/json'))
      msgBackup(`Backup com ${registros.length} registro(s) gerado. Confira se o arquivo foi salvo.`, true);
  };
  $('#importar').onchange = async ev => {
    const arq = ev.target.files[0]; ev.target.value = '';
    if (!arq) return;
    try {
      if (arq.size > 20e6) throw new Error('grande');
      const json = JSON.parse(await arq.text());
      if (!json || json.app !== 'meu-bolso' || !Array.isArray(json.lancamentos)) throw new Error('formato');
      const ids = new Set(registros.map(r => r.id)), novos = [];
      let repetidos = 0, invalidos = 0;
      for (const bruto of json.lancamentos) {
        const r = M.limparRegistro(bruto);
        if (!r) invalidos++;
        else if (ids.has(r.id)) repetidos++;
        else { ids.add(r.id); novos.push(r); }
      }
      await transacao('readwrite', s => { novos.forEach(r => s.add(r)); });
      await recarregar();
      msgBackup(`${novos.length} registro(s) importado(s). ${repetidos} já existiam e ${invalidos} eram inválidos.`, true);
      persistir();
    } catch (e) { msgBackup('Não foi possível importar: o arquivo não é um backup válido do Meu Bolso. Nada foi alterado.'); }
  };

  /* ---------- armazenamento, rede, início ---------- */
  async function persistir() {
    let t = 'Este navegador não permite pedir armazenamento persistente. Mantenha backups.';
    if (navigator.storage && navigator.storage.persist) {
      const ok = await navigator.storage.persisted() || await navigator.storage.persist();
      t = ok ? 'Armazenamento persistente concedido. Isso reduz, mas não elimina, o risco de perda. Mantenha backups.'
             : 'O navegador não concedeu armazenamento persistente. Mantenha backups.';
    }
    $('#status-persist').textContent = t;
  }
  let offlinePronto = false;
  const rede = () => $('#rede').textContent = (navigator.onLine ? '' : 'Sem internet. ') + (offlinePronto ? 'Pronto para usar offline ✓' : '');
  addEventListener('online', rede); addEventListener('offline', rede);

  async function iniciar() {
    const mes = $('#f-mes');
    mes.append(new Option('Ano todo', '0'), new Option('1º semestre', 's1'), new Option('2º semestre', 's2'), ...NOMES_MES.map((n, i) => new Option(n, i + 1)));
    mes.value = new Date().getMonth() + 1;
    f.categoria.append(...M.CATEGORIAS.map(c => new Option(c)));
    ['#f-ano', '#f-mes', '#f-filtro', '#f-ordem'].forEach(s => $(s).onchange = desenhar);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
      navigator.serviceWorker.ready.then(() => { offlinePronto = true; rede(); });
    }
    rede(); statusNotif();
    try { db = await abrir(); await recarregar(); }
    catch (e) {
      document.querySelectorAll('button,input').forEach(c => c.disabled = true);
      $('.aviso').textContent = 'Não foi possível abrir o banco de dados local. Saia da navegação privada e recarregue.';
      return;
    }
    persistir(); notificar();
    addEventListener('visibilitychange', () => { if (!document.hidden) recarregar().then(notificar); });
  }
  iniciar();
})();
