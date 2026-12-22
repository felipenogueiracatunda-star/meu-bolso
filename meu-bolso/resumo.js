/* Visão geral (semáforo, atrasos, gráficos, destaques) e modo apresentação. */
(function () {
  'use strict';
  const M = window.MB, $ = s => document.querySelector(s);
  const NOMES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  let ctx, dados, rotulo;

  function el(tag, texto, classe) {
    const e = document.createElement(tag);
    if (texto !== undefined) e.textContent = texto;
    if (classe) e.className = classe;
    return e;
  }
  function svg(tag, atributos, texto) {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(atributos || {})) e.setAttribute(k, v);
    if (texto !== undefined) e.textContent = texto;
    return e;
  }

  const SINAIS = {
    verde: ['✓', 'Verde: no azul', 'Receitas cobrem as despesas e não há contas atrasadas.'],
    amarelo: ['!', 'Amarelo: atenção', 'O saldo é positivo, mas há contas atrasadas.'],
    vermelho: ['✕', 'Vermelho: no negativo', 'As despesas são maiores que as receitas.'],
    vazio: ['–', 'Sem lançamentos', 'Importe a planilha ou registre um lançamento.'],
  };
  function semaforo() {
    const [icone, titulo, texto] = SINAIS[dados.sinal];
    const caixa = el('div', undefined, 'sinal ' + dados.sinal), bola = el('span', icone, 'bola'), corpo = el('div');
    bola.setAttribute('aria-hidden', 'true');
    corpo.append(el('strong', titulo), el('p', texto));
    if (dados.sinal !== 'vazio') corpo.append(el('p', `Saldo: ${M.reais(dados.totais.saldo)}`));
    caixa.append(bola, corpo);
    return caixa;
  }

  const atraso = d => d < 0 ? `${-d} dia${d < -1 ? 's' : ''} de atraso` : d === 0 ? 'vence hoje' : `vence em ${d} dia${d > 1 ? 's' : ''}`;
  function listaContas(titulo, itens, total, vazio, limite, comBotoes) {
    const caixa = el('div'), faixa = el('p', undefined, 'faixa');
    faixa.append(el('span', `${titulo} (${itens.length})`), el('span', M.reais(total)));
    caixa.append(faixa);
    if (!itens.length) { caixa.append(el('p', vazio, 'nota')); return caixa; }
    const linha = ({ r, dias }) => {
      const li = el('div', undefined, 'atraso' + (dias < 0 ? ' vencida' : '')), p = el('p', `${r.descricao}: ${M.reais(r.centavos)}`);
      p.append(el('small', `${M.dataBR(M.vencimentoDe(r))} · ${atraso(dias)}`));
      li.append(p);
      if (comBotoes) {
        const acoes = el('div', undefined, 'mini'), b = el('button', 'Pagar'); b.type = 'button';
        b.setAttribute('aria-label', `Marcar ${r.descricao} de ${M.dataBR(M.vencimentoDe(r))} como paga`);
        b.onclick = () => ctx.pagar(r);
        acoes.append(b); li.append(acoes);
      }
      return li;
    };
    caixa.append(...itens.slice(0, limite).map(linha));
    if (itens.length > limite) {
      if (comBotoes) {
        const mais = el('details'); mais.append(el('summary', `Ver mais ${itens.length - limite}`), ...itens.slice(limite).map(linha)); caixa.append(mais);
      } else caixa.append(el('p', `E mais ${itens.length - limite}.`, 'nota'));
    }
    return caixa;
  }

  const curto = c => (c / 100).toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
  function graficoMeses() {
    const caixa = el('div'), legenda = el('div', undefined, 'legenda'), detalhe = el('p', 'Toque em um mês para ver os valores.', 'detalhe');
    for (const [classe, nome] of [['receita', 'Receita'], ['despesa', 'Despesa']]) { const s = el('span'); s.append(el('i', undefined, classe), nome); legenda.append(s); }
    const L = 360, A = 190, esq = 48, base = 168, max = Math.max(1, ...dados.meses.flatMap(m => [m.entradas, m.despesas]));
    const passo = (L - esq) / dados.meses.length, larg = Math.min(16, passo / 2 - 3);
    const g = svg('svg', { viewBox: `0 0 ${L} ${A}`, class: 'grafico', role: 'img', 'aria-label': 'Gráfico de barras de receita e despesa por mês' });
    for (const f of [0, .5, 1]) {
      const y = base - f * 150;
      g.append(svg('line', { x1: esq, x2: L, y1: y, y2: y, class: 'grade' }), svg('text', { x: esq - 4, y: y + 4, 'text-anchor': 'end' }, curto(max * f)));
    }
    dados.meses.forEach((m, i) => {
      const meio = esq + passo * i + passo / 2, nome = NOMES[m.mes - 1];
      const texto = `${nome}: receita ${M.reais(m.entradas)}, despesa ${M.reais(m.despesas)}, saldo ${M.reais(m.saldo)}`;
      const grupo = svg('g');
      [['receita', m.entradas, meio - larg - 1], ['despesa', m.despesas, meio + 1]].forEach(([classe, v, x]) => {
        const h = v / max * 150, r = Math.min(4, h, larg / 2);
        if (h) grupo.append(svg('path', { class: classe, d: `M${x} ${base}v${-(h - r)}q0 ${-r} ${r} ${-r}h${larg - 2 * r}q${r} 0 ${r} ${r}v${h - r}z` }));
      });
      const alvo = svg('rect', { x: meio - passo / 2, y: 0, width: passo, height: A, class: 'alvo' });
      alvo.append(svg('title', {}, texto));
      alvo.onclick = alvo.onmouseenter = () => detalhe.textContent = texto;
      grupo.append(alvo, svg('text', { x: meio, y: base + 14, 'text-anchor': 'middle', 'pointer-events': 'none' }, nome.slice(0, dados.meses.length > 6 ? 1 : 3)));
      g.append(grupo);
    });
    caixa.append(legenda, g, detalhe);
    return caixa;
  }

  function graficoCategorias() {
    const caixa = el('div'), total = dados.categorias.reduce((s, x) => s + x.centavos, 0);
    if (!total) { caixa.append(el('p', 'Sem despesas neste período.', 'nota')); return caixa; }
    const max = dados.categorias[0].centavos;
    for (const c of dados.categorias) {
      const bloco = el('div', undefined, 'barra'), linha = el('div');
      linha.append(el('span', c.nome), el('span', `${M.reais(c.centavos)} · ${(c.centavos / total * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`));
      const g = svg('svg', { 'aria-hidden': 'true' });
      g.append(svg('rect', { x: 0, y: 0, height: 10, rx: 4, width: `${Math.max(1, c.centavos / max * 100)}%` }));
      bloco.append(linha, g); caixa.append(bloco);
    }
    return caixa;
  }

  const mudanca = m => m === null ? '' : m === 'nova' ? 'não havia no mês anterior' : m === 0 ? 'igual ao mês anterior'
    : `${m > 0 ? '▲ subiu' : '▼ caiu'} ${M.reais(Math.abs(m))}`;
  function ranking(titulo, itens) {
    const caixa = el('div'); caixa.append(el('h3', titulo));
    if (!itens.length) caixa.append(el('p', 'Não há contas suficientes para comparar.', 'nota'));
    itens.forEach((x, i) => {
      const li = el('div', undefined, 'rank'), valor = el('span', M.reais(x.centavos));
      if (x.mudanca !== null) valor.append(el('small', mudanca(x.mudanca)));
      li.append(el('span', `${i + 1}. ${x.nome}`), valor); caixa.append(li);
    });
    return caixa;
  }
  const destaques = () => [ranking('3 maiores', dados.maiores), ranking('3 menores', dados.menores)];

  /* ---------- modo apresentação ---------- */
  function slide(titulo, ...conteudo) { const s = el('section', undefined, 'slide'); s.append(el('h2', titulo), ...conteudo); return s; }
  function slides() {
    const t = dados.totais, numeros = el('div');
    for (const [nome, v, classe] of [['Receitas', t.entradas, 'pos'], ['Despesas', t.despesas, 'neg']]) numeros.append(el('p', nome, 'nota'), el('p', M.reais(v), 'grande ' + classe));
    return [
      slide(`Resumo: ${rotulo}`, semaforo(), numeros),
      slide('Contas atrasadas', listaContas('Atrasadas', dados.atrasadas, dados.totalAtrasado, 'Nenhuma conta atrasada.', 8)),
      slide('Próximos 7 dias', listaContas('A vencer', dados.proximas, dados.totalProximas, 'Nada vence nos próximos 7 dias.', 8)),
      slide('Receita x despesa', graficoMeses()),
      slide(`Categorias: ${rotulo}`, graficoCategorias()),
      slide(`Contas: ${rotulo}`, ...destaques()),
    ];
  }
  const trilho = $('#slides');
  const atual = () => Math.round(trilho.scrollLeft / (trilho.clientWidth || 1));
  function posicao() {
    const i = atual(), n = trilho.children.length;
    $('#apres-pos').textContent = `${i + 1} de ${n}`;
    $('#apres-ant').disabled = i <= 0; $('#apres-prox').disabled = i >= n - 1;
  }
  const ir = i => trilho.scrollTo({ left: i * trilho.clientWidth, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  $('#apresentar').onclick = () => { trilho.replaceChildren(...slides()); $('#apres').showModal(); trilho.scrollLeft = 0; posicao(); };
  $('#apres-fechar').onclick = () => $('#apres').close();
  $('#apres-ant').onclick = () => ir(atual() - 1);
  $('#apres-prox').onclick = () => ir(atual() + 1);
  trilho.addEventListener('scroll', posicao, { passive: true });
  $('#apres').addEventListener('keydown', e => { if (e.key === 'ArrowRight') ir(atual() + 1); if (e.key === 'ArrowLeft') ir(atual() - 1); });

  function desenhar(c) {
    ctx = c;
    dados = M.analise(c.registros, c.ano, c.periodo, c.hoje);
    rotulo = c.periodo === 's1' ? `1º semestre de ${c.ano}` : c.periodo === 's2' ? `2º semestre de ${c.ano}` : +c.periodo ? `${NOMES[c.periodo - 1]} de ${c.ano}` : `ano de ${c.ano}`;
    $('#geral-periodo').textContent = rotulo;
    $('#semaforo').replaceChildren(semaforo());
    $('#geral-atrasos').replaceChildren(
      listaContas('Atrasadas', dados.atrasadas, dados.totalAtrasado, 'Nenhuma conta atrasada.', 3, true),
      listaContas('Vencem em 7 dias', dados.proximas, dados.totalProximas, 'Nada vence nos próximos 7 dias.', 3, true));
    $('#g-meses').replaceChildren(graficoMeses());
    $('#g-categorias').replaceChildren(graficoCategorias());
    $('#destaques').replaceChildren(...destaques());
  }
  window.MBResumo = { desenhar };
})();
