/* Regras puras do Meu Bolso (sem DOM, sem rede). */
(function (root) {
  'use strict';
  const CATEGORIAS = ['Moradia','Alimentação','Transporte','Saúde','Educação','Contas','Cartão','Salário','Renda extra','Lazer','Outros'];
  const MESES = ['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  const semAcento = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const pad = n => String(n).padStart(2, '0');

  function dataValida(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return false;
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return y >= 2000 && y <= 2100 && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }
  const hojeISO = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dataBR = iso => dataValida(iso) ? iso.split('-').reverse().join('/') : '';

  /* "1.450,00", "825,9", "1450", "R$ 30" -> centavos; inválido -> null */
  function paraCentavos(txt) {
    const s = String(txt).replace(/r\$/i, '').replace(/\s/g, '');
    let m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(s);
    if (!m) m = /^(\d+)\.(\d{1,2})$/.exec(s);
    if (!m) return null;
    const v = Number(m[1].replace(/\./g, '')) * 100 + Number((m[2] || '').padEnd(2, '0'));
    return Number.isSafeInteger(v) && v > 0 && v <= 1e13 ? v : null;
  }
  const fmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const reais = c => fmt.format(c / 100);

  function sugerirCategoria(desc, tipo) {
    const d = semAcento(desc);
    const regras = tipo === 'entrada'
      ? [['Salário', /salario|pagamento|vencimento|provento/], ['Renda extra', /extra|freela|bico|venda|aula/]]
      : [['Moradia', /aluguel|condominio|iptu|financiamento da casa/], ['Alimentação', /mercado|supermercado|feira|padaria|restaurante|lanche|ifood|almoco|jantar/],
         ['Transporte', /onibus|uber|gasolina|combustivel|passagem|ipva|metro/], ['Saúde', /farmacia|remedio|medico|consulta|dentista|plano de saude|exame/],
         ['Educação', /escola|curso|faculdade|livro|mensalidade/], ['Cartão', /cartao|fatura/], ['Contas', /luz|energia|agua|internet|telefone|celular|gas/],
         ['Lazer', /cinema|passeio|viagem|show|streaming/]];
    const achou = regras.find(([, re]) => re.test(d));
    return achou ? achou[0] : 'Outros';
  }

  const EXEMPLO = 'Exemplo: despesa 2026-12 aluguel 1450 pendente';

  function interpretarComando(texto) {
    let t = String(texto || '').trim().replace(/[.!;]+$/, '').replace(/\s+/g, ' ');
    const erro = msg => ({ ok: false, erro: `${msg} ${EXEMPLO}` });
    if (!t) return erro('Digite ou dite um comando.');
    // ajustes comuns de ditado
    t = t.replace(/(\d)\s*(?:vírgula|virgula)\s*(\d)/gi, '$1,$2')
         .replace(/(\d)\s+reais\s+e\s+(\d{1,2})\s+centavos/gi, (_, a, b) => `${a},${pad(b)}`)
         .replace(/\s+reais\b/gi, '').replace(/R\$\s*/gi, '');
    const partes = t.split(' ');
    const p0 = semAcento(partes[0]);
    if (p0 !== 'despesa' && p0 !== 'entrada') return erro('O comando deve começar com "despesa" ou "entrada".');
    let resto = partes.slice(1).join(' ');
    let ano, mes, m;
    if ((m = /^(\d{4})\s*(?:-|\/|traço|traco|hífen|hifen| )\s*(\d{1,2})(?=\s|$)/i.exec(resto))) { ano = +m[1]; mes = +m[2]; }
    else if ((m = /^(\S+)(?: de)? (\d{4})(?=\s|$)/i.exec(resto)) && MESES.includes(semAcento(m[1]))) { ano = +m[2]; mes = MESES.indexOf(semAcento(m[1])) + 1; }
    else return erro('Informe o ano e o mês no formato AAAA-MM depois do tipo.');
    if (mes < 1 || mes > 12 || ano < 2000 || ano > 2100) return erro('Ano ou mês inválido.');
    resto = resto.slice(m[0].length).trim();
    const itens = resto ? resto.split(' ') : [];
    const statusTxt = itens.length ? semAcento(itens[itens.length - 1]) : '';
    if (!['pendente', 'pago', 'paga', 'recebido', 'recebida'].includes(statusTxt))
      return erro('Termine o comando com o status: pendente, pago (despesa) ou recebido (entrada).');
    itens.pop();
    let status = statusTxt.replace(/a$/, 'o');
    if (p0 === 'despesa' && status === 'recebido') return erro('Despesa usa "pago" ou "pendente".');
    if (p0 === 'entrada' && status === 'pago') return erro('Entrada usa "recebido" ou "pendente".');
    if (!itens.length) return erro('Faltam a descrição e o valor.');
    const valorTxt = itens.pop();
    const centavos = paraCentavos(valorTxt);
    if (centavos === null) return erro(`Valor inválido ou ausente ("${valorTxt}"). Use um número positivo, como 825,90.`);
    const descricao = itens.join(' ').trim();
    if (!descricao) return erro('Falta a descrição.');
    if (descricao.length > 120) return erro('Descrição longa demais (máximo de 120 letras).');
    return { ok: true, dados: { tipo: p0, ano, mes, descricao, centavos, status, categoria: sugerirCategoria(descricao, p0) } };
  }

  /* Valida um registro (formulário ou backup). Devolve cópia limpa ou null. */
  function limparRegistro(r) {
    if (!r || typeof r !== 'object') return null;
    const texto = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : '';
    const id = texto(r.id, 100), descricao = texto(r.descricao, 120);
    if (!id || !descricao || !['entrada', 'despesa'].includes(r.tipo) || !dataValida(r.data)) return null;
    if (!Number.isSafeInteger(r.centavos) || r.centavos <= 0 || r.centavos > 1e13) return null;
    const feito = r.tipo === 'entrada' ? 'recebido' : 'pago';
    if (r.status !== 'pendente' && r.status !== feito) return null;
    return {
      id, tipo: r.tipo, data: r.data, descricao, centavos: r.centavos, status: r.status,
      categoria: CATEGORIAS.includes(r.categoria) ? r.categoria : 'Outros',
      observacao: texto(r.observacao, 500),
      vencimento: dataValida(r.vencimento) ? r.vencimento : '',
      avisarDias: [0, 1, 3, 7].includes(r.avisarDias) ? r.avisarDias : 1,
    };
  }

  /* periodo: 0 = ano todo, 's1'/'s2' = semestre, 1..12 = mês */
  function mesesDe(periodo) {
    const todos = [1,2,3,4,5,6,7,8,9,10,11,12];
    if (periodo === 's1') return todos.slice(0, 6);
    if (periodo === 's2') return todos.slice(6);
    return +periodo ? [+periodo] : todos;
  }
  function noPeriodo(lista, ano, periodo) {
    const meses = mesesDe(periodo);
    return lista.filter(r => r.data.startsWith(`${ano}-`) && meses.includes(+r.data.slice(5, 7)));
  }
  const vencimentoDe = r => r.vencimento || r.data;
  const situacao = (r, hoje) => r.status !== 'pendente' ? 'pago' : vencimentoDe(r) < hoje ? 'atrasado' : 'pendente';
  /* Despesas do período pela data de vencimento, em ordem. */
  function quadroVencimentos(lista, ano, periodo) {
    const meses = mesesDe(periodo);
    return lista.filter(r => r.tipo === 'despesa' && vencimentoDe(r).startsWith(`${ano}-`) && meses.includes(+vencimentoDe(r).slice(5, 7)))
      .sort((a, b) => vencimentoDe(a).localeCompare(vencimentoDe(b)) || a.descricao.localeCompare(b.descricao, 'pt-BR'));
  }
  /* Lançamentos do mês anterior que ainda não existem no mês escolhido, como pendentes. */
  function copiarMesAnterior(lista, ano, mes, novoId) {
    const anoAnt = mes === 1 ? ano - 1 : ano, mesAnt = mes === 1 ? 12 : mes - 1;
    const chave = r => r.tipo + '|' + r.descricao.toLowerCase();
    const existentes = new Set(noPeriodo(lista, ano, mes).map(chave));
    const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
    const mover = iso => `${ano}-${pad(mes)}-${pad(Math.min(+iso.slice(8), ultimo))}`;
    return noPeriodo(lista, anoAnt, mesAnt).filter(r => !existentes.has(chave(r))).map(r => ({
      ...r, id: novoId(), status: 'pendente', observacao: '', data: mover(r.data),
      vencimento: r.tipo === 'despesa' ? mover(vencimentoDe(r)) : '',
    }));
  }

  function totais(lista) {
    const t = { entradas: 0, despesas: 0, saldo: 0, aPagar: 0, aReceber: 0, saldoRealizado: 0 };
    for (const r of lista) {
      const e = r.tipo === 'entrada';
      t[e ? 'entradas' : 'despesas'] += r.centavos;
      if (r.status === 'pendente') t[e ? 'aReceber' : 'aPagar'] += r.centavos;
      else t.saldoRealizado += e ? r.centavos : -r.centavos;
    }
    t.saldo = t.entradas - t.despesas;
    return t;
  }

  const diasEntre = (de, ate) => Math.round((Date.parse(ate + 'T00:00:00Z') - Date.parse(de + 'T00:00:00Z')) / 864e5);

  /* Despesas pendentes vencidas ou dentro da janela de aviso. */
  function lembretes(lista, hoje) {
    return lista.filter(r => r.tipo === 'despesa' && r.status === 'pendente' && r.vencimento)
      .map(r => ({ r, dias: diasEntre(hoje, r.vencimento) }))
      .filter(x => x.dias <= x.r.avisarDias)
      .sort((a, b) => a.dias - b.dias);
  }

  function gerarICS(registros, agora = new Date()) {
    const esc = s => String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
    const dobrar = l => { // linhas de até 75 bytes (RFC 5545)
      const enc = new TextEncoder(); let out = '', n = 0;
      for (const ch of l) { const b = enc.encode(ch).length; if (n + b > 74) { out += '\r\n '; n = 1; } out += ch; n += b; }
      return out;
    };
    const stamp = agora.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const linhas = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Meu Bolso//PT-BR', 'CALSCALE:GREGORIAN'];
    for (const r of registros) {
      if (!r.vencimento) continue;
      const d = r.vencimento.replace(/-/g, '');
      const titulo = esc(`Pagar: ${r.descricao} (${reais(r.centavos)})`);
      linhas.push('BEGIN:VEVENT', `UID:${r.id}@meubolso`, `DTSTAMP:${stamp}`, `DTSTART:${d}T090000`, `DTEND:${d}T093000`,
        `SUMMARY:${titulo}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${titulo}`,
        `TRIGGER:${r.avisarDias ? `-P${r.avisarDias}D` : 'PT0S'}`, 'END:VALARM', 'END:VEVENT');
    }
    linhas.push('END:VCALENDAR');
    return linhas.map(dobrar).join('\r\n') + '\r\n';
  }

  /* ---------- Excel (.xlsx) sem bibliotecas: XML dentro de um ZIP sem compressão ---------- */
  const TAB = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc32 = b => { let c = 0xffffffff; for (const x of b) c = TAB[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(arquivos) {
    const enc = new TextEncoder(), partes = [], central = [];
    const num = (v, n) => Array.from({ length: n }, (_, i) => (v >>> (8 * i)) & 255);
    let pos = 0;
    for (const [nome, texto] of arquivos) {
      const n = enc.encode(nome), d = enc.encode(texto), crc = crc32(d);
      const comum = [...num(20, 2), ...num(0x0800, 2), ...num(0, 2), ...num(0, 2), ...num(0x21, 2), ...num(crc, 4), ...num(d.length, 4), ...num(d.length, 4), ...num(n.length, 2), ...num(0, 2)];
      partes.push(new Uint8Array([...num(0x04034b50, 4), ...comum]), n, d);
      central.push(new Uint8Array([...num(0x02014b50, 4), ...num(20, 2), ...comum, ...num(0, 2), ...num(0, 2), ...num(0, 2), ...num(0, 4), ...num(pos, 4)]), n);
      pos += 30 + n.length + d.length;
    }
    const tamCentral = central.reduce((s, x) => s + x.length, 0);
    const fim = new Uint8Array([...num(0x06054b50, 4), ...num(0, 4), ...num(arquivos.length, 2), ...num(arquivos.length, 2), ...num(tamCentral, 4), ...num(pos, 4), ...num(0, 2)]);
    const todos = [...partes, ...central, fim], out = new Uint8Array(todos.reduce((s, x) => s + x.length, 0));
    let o = 0; for (const x of todos) { out.set(x, o); o += x.length; }
    return out;
  }
  const xml = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const NOMES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  /* célula: texto, {v: centavos} (moeda) ou {d: 'AAAA-MM-DD'} */
  function planilhaXML(linhas, larguras) {
    const celula = (c, ref, cab) => {
      if (c && c.v !== undefined) return `<c r="${ref}" s="2"><v>${c.v / 100}</v></c>`;
      if (c && c.d) return `<c r="${ref}" s="3"><v>${(Date.parse(c.d + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 864e5}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${cab ? ' s="1"' : ''}><is><t xml:space="preserve">${xml(c || '')}</t></is></c>`;
    };
    return '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'
      + larguras.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols><sheetData>'
      + linhas.map((l, i) => `<row r="${i + 1}">${l.map((c, j) => celula(c, String.fromCharCode(65 + j) + (i + 1), i === 0)).join('')}</row>`).join('')
      + '</sheetData></worksheet>';
  }
  function gerarXLSX(lista, ano, hoje) {
    const doAno = noPeriodo(lista, ano, 0).sort((a, b) => a.data.localeCompare(b.data) || a.tipo.localeCompare(b.tipo) || a.descricao.localeCompare(b.descricao, 'pt-BR'));
    const resumo = [['Mês', 'Receita', 'Despesa', 'Saldo', 'A pagar', 'A receber']];
    for (let m = 1; m <= 12; m++) { const t = totais(noPeriodo(lista, ano, m)); resumo.push([NOMES[m - 1], { v: t.entradas }, { v: t.despesas }, { v: t.saldo }, { v: t.aPagar }, { v: t.aReceber }]); }
    for (const [nome, p] of [['1º semestre', 's1'], ['2º semestre', 's2'], ['Ano', 0]]) { const t = totais(noPeriodo(lista, ano, p)); resumo.push([nome, { v: t.entradas }, { v: t.despesas }, { v: t.saldo }, { v: t.aPagar }, { v: t.aReceber }]); }
    const det = [['Data', 'Vencimento', 'Tipo', 'Descrição', 'Categoria', 'Valor', 'Situação', 'Observação'],
      ...doAno.map(r => [{ d: r.data }, r.tipo === 'despesa' ? { d: vencimentoDe(r) } : '', r.tipo === 'entrada' ? 'Entrada' : 'Despesa', r.descricao, r.categoria, { v: r.centavos },
        r.status === 'recebido' ? 'Recebido' : r.tipo === 'despesa' ? { pago: 'Pago', pendente: 'Pendente', atrasado: 'Atrasado' }[situacao(r, hoje)] : 'Pendente', r.observacao])];
    const ns = 'http://schemas.openxmlformats.org', tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
    const cab = '<?xml version="1.0" encoding="UTF-8"?>';
    return zip([
      ['[Content_Types].xml', `${cab}<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipo}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${tipo}.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="${tipo}.worksheet+xml"/></Types>`],
      ['_rels/.rels', `${cab}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${cab}<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets><sheet name="Resumo ${ano}" sheetId="1" r:id="rId1"/><sheet name="Lançamentos ${ano}" sheetId="2" r:id="rId2"/></sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${cab}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `${cab}<styleSheet xmlns="${ns}/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00;-&quot;R$&quot; #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/></cellXfs></styleSheet>`],
      ['xl/worksheets/sheet1.xml', planilhaXML(resumo, [16, 16, 16, 16, 16, 16])],
      ['xl/worksheets/sheet2.xml', planilhaXML(det, [12, 13, 10, 32, 15, 15, 11, 40])],
    ]);
  }

  function linkGoogleAgenda(r) {
    const d = vencimentoDe(r).replace(/-/g, '');
    return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: `Pagar: ${r.descricao} (${reais(r.centavos)})`, dates: `${d}T090000/${d}T093000`, ctz: 'America/Fortaleza' });
  }

  /* ---------- análise para a visão geral e a apresentação ---------- */
  const somar = l => l.reduce((s, r) => s + r.centavos, 0);
  function porChave(lista, chave) {
    const m = new Map();
    for (const r of lista) { const k = chave(r); const x = m.get(k) || { nome: k, centavos: 0 }; x.centavos += r.centavos; m.set(k, x); }
    return [...m.values()].sort((a, b) => b.centavos - a.centavos || a.nome.localeCompare(b.nome, 'pt-BR'));
  }
  const nomeConta = r => r.descricao.replace(/\s+/g, ' ').trim().toUpperCase();
  function analise(lista, ano, periodo, hoje) {
    const doPeriodo = noPeriodo(lista, ano, periodo), t = totais(doPeriodo);
    const abertas = lista.filter(r => r.tipo === 'despesa' && r.status === 'pendente')
      .map(r => ({ r, dias: diasEntre(hoje, vencimentoDe(r)) })).sort((a, b) => a.dias - b.dias);
    const atrasadas = abertas.filter(x => x.dias < 0), proximas = abertas.filter(x => x.dias >= 0 && x.dias <= 7);
    const despesas = doPeriodo.filter(r => r.tipo === 'despesa');
    const contas = porChave(despesas, nomeConta);
    const mes = +periodo || 0;
    let anterior = null;
    if (mes) {
      const ant = noPeriodo(lista, mes === 1 ? ano - 1 : ano, mes === 1 ? 12 : mes - 1).filter(r => r.tipo === 'despesa');
      if (ant.length) anterior = new Map(porChave(ant, nomeConta).map(x => [x.nome, x.centavos]));
    }
    const comparar = x => ({ ...x, mudanca: anterior ? (anterior.has(x.nome) ? x.centavos - anterior.get(x.nome) : 'nova') : null });
    const sinal = !doPeriodo.length ? 'vazio' : t.saldo < 0 ? 'vermelho' : atrasadas.length ? 'amarelo' : 'verde';
    return {
      totais: t, sinal, atrasadas, proximas, totalAtrasado: somar(atrasadas.map(x => x.r)), totalProximas: somar(proximas.map(x => x.r)),
      maiores: contas.slice(0, 3).map(comparar), menores: contas.slice(3).slice(-3).reverse().map(comparar),
      categorias: porChave(despesas, r => r.categoria),
      meses: mesesDe(mes ? 0 : periodo).map(m => ({ mes: m, ...totais(noPeriodo(lista, ano, m)) })),
    };
  }

  const api = { analise, gerarXLSX, linkGoogleAgenda, mesesDe, vencimentoDe, situacao, quadroVencimentos, copiarMesAnterior, CATEGORIAS, pad, dataValida, hojeISO, dataBR, paraCentavos, reais, sugerirCategoria, interpretarComando, limparRegistro, noPeriodo, totais, diasEntre, lembretes, gerarICS };
  if (typeof module !== 'undefined') module.exports = api; else root.MB = api;
})(this);
