/* Lê a planilha de contas (.xlsx) no próprio aparelho, sem bibliotecas e sem rede.
   Formato: uma aba por mês com Nº | CONTA | valor | STATUS | RECEITA | VALOR. */
(function () {
  'use strict';
  const MESES = ['JANEIRO','FEVEREIRO','MARCO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
  const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
  const pad = n => String(n).padStart(2, '0');

  async function abrirZip(buf) {
    const v = new DataView(buf), dec = new TextDecoder();
    let fim = buf.byteLength - 22;
    while (fim >= 0 && v.getUint32(fim, true) !== 0x06054b50) fim--;
    if (fim < 0) throw new Error('O arquivo não é um .xlsx.');
    const mapa = new Map();
    let p = v.getUint32(fim + 16, true);
    for (let i = 0; i < v.getUint16(fim + 10, true); i++) {
      const metodo = v.getUint16(p + 10, true), tam = v.getUint32(p + 20, true), real = v.getUint32(p + 24, true);
      const n = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true);
      const nome = dec.decode(new Uint8Array(buf, p + 46, n));
      const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      mapa.set(nome, { metodo, dados: new Uint8Array(buf, inicio, tam), real });
      p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return async nome => {
      const a = mapa.get(nome);
      if (!a) return null;
      if (a.real > 30e6) throw new Error('Planilha grande demais.');
      let texto;
      if (a.metodo === 0) texto = dec.decode(a.dados);
      else {
        if (!window.DecompressionStream) throw new Error('Atualize o iOS (16.4 ou mais novo) ou o navegador.');
        texto = await new Response(new Blob([a.dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      }
      return new DOMParser().parseFromString(texto, 'application/xml');
    };
  }
  const tags = (n, t) => n ? Array.from(n.getElementsByTagName(t)) : [];

  async function abas(buf) {
    const arq = await abrirZip(buf);
    const wb = await arq('xl/workbook.xml'), rels = await arq('xl/_rels/workbook.xml.rels');
    if (!wb || !rels) throw new Error('O arquivo não é uma planilha do Excel.');
    const textos = tags(await arq('xl/sharedStrings.xml'), 'si').map(si => tags(si, 't').map(t => t.textContent).join(''));
    const alvo = new Map(tags(rels, 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
    return tags(wb, 'sheet').map(s => ({
      nome: s.getAttribute('name'),
      async celulas() {
        const t = alvo.get(s.getAttribute('r:id'));
        const doc = await arq(t.startsWith('/') ? t.slice(1) : 'xl/' + t);
        const c = {};
        for (const x of tags(doc, 'c')) {
          const tipo = x.getAttribute('t'), v = tags(x, 'v')[0];
          let val = null;
          if (tipo === 'inlineStr') val = tags(x, 't').map(y => y.textContent).join('');
          else if (v) val = tipo === 's' ? textos[+v.textContent] : tipo === 'str' ? v.textContent : Number(v.textContent);
          if (val !== null) c[x.getAttribute('r')] = val;
        }
        return c;
      },
    }));
  }

  function categoria(nome) {
    const n = norm(nome);
    const regras = [['Cartão', ['CARTAO']], ['Educação', ['COLEGIO']], ['Contas', ['ENEL','BRISANET','VIVO','CLARO']], ['Transporte', ['CARRO','GASOLINA','IPVA']],
      ['Moradia', ['CONDOMINIO','TERRENO','CASA','IPTU']], ['Alimentação', ['MERCANTIL','ALMOCO']]];
    const r = regras.find(([, chaves]) => chaves.some(k => n.includes(k)));
    return r ? r[0] : 'Outros';
  }

  async function ler(buf, ano, op) {
    const todas = await abas(buf);
    // as abas do ano começam na primeira que cita o ano; as seguintes podem omiti-lo
    const primeira = todas.findIndex(a => a.nome.includes(String(ano)));
    if (primeira < 0) throw new Error(`Não encontrei abas de ${ano}.`);
    const registros = [], meses = [], divergentes = [], vistos = new Set();
    for (const aba of todas.slice(primeira)) {
      const anos = aba.nome.match(/20\d\d/);
      const mes = MESES.findIndex(m => norm(aba.nome).startsWith(m)) + 1;
      if (!mes || vistos.has(mes) || (anos && +anos[0] !== ano)) continue;
      const c = await aba.celulas();
      if (norm(c.B1 || '') !== 'CONTA' || norm(c.D1 || '') !== 'STATUS') continue;
      vistos.add(mes);
      const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate(), prefixo = `${ano}-${pad(mes)}`;
      const nomeMes = aba.nome.replace(/\s*20\d\d/, '').trim().toLowerCase();
      meses.push(nomeMes);
      let soma = 0, total = null;
      for (let i = 2; i <= 200; i++) {
        const num = c['A' + i], nome = String(c['B' + i] || '').trim(), valor = c['C' + i];
        if (!nome) { if (typeof valor === 'number' && i > 15) { total = Math.round(valor * 100); break; } continue; }
        if (typeof valor !== 'number' || valor <= 0) continue;
        const centavos = Math.round(valor * 100); soma += centavos;
        const bruto = String(c['D' + i] || '').trim(), s = bruto.toUpperCase(), obs = [];
        let status = s === 'PAGO' ? 'pago' : 'pendente';
        if (op.pagarAteOutubro && mes <= 10) status = 'pago';
        else if (s !== 'PAGO' && s !== 'PENDENTE') obs.push(bruto ? `Status na planilha: ${bruto}` : 'Status em branco na planilha');
        const dia = Number(num) ? Math.min(Number(num), ultimo) : ultimo;
        if (!Number(num)) obs.push('Sem dia de vencimento na planilha');
        const data = `${prefixo}-${pad(dia)}`;
        registros.push({ id: `planilha-${prefixo}-d${i}`, tipo: 'despesa', data, descricao: nome, categoria: categoria(nome), centavos, status, observacao: obs.join('. '), vencimento: data, avisarDias: 1 });
      }
      if (total !== null && total !== soma) divergentes.push(nomeMes);
      for (let i = 2; i <= 40; i++) {
        const nome = String(c['E' + i] || '').trim(), valor = c['F' + i];
        if (norm(nome) === 'TOTAL') break;
        if (!nome || typeof valor !== 'number' || valor <= 0) continue;
        registros.push({ id: `planilha-${prefixo}-r${i}`, tipo: 'entrada', data: `${prefixo}-01`, descricao: nome, categoria: nome === 'CREDE1' ? 'Salário' : 'Renda extra', centavos: Math.round(valor * 100), status: 'recebido', observacao: 'Dia não informado na planilha', vencimento: '', avisarDias: 1 });
      }
    }
    if (!registros.length) throw new Error('Nenhuma aba está no formato esperado.');
    if (op.copiarDezembro && vistos.has(11) && !vistos.has(12)) {
      for (const r of registros.filter(x => x.tipo === 'despesa' && x.data.startsWith(`${ano}-11`))) {
        const data = r.observacao.includes('Sem dia') ? `${ano}-12-31` : r.data.replace(`${ano}-11-`, `${ano}-12-`);
        registros.push({ ...r, id: r.id.replace(`${ano}-11-`, `${ano}-12-`), data, vencimento: data, status: 'pendente' });
      }
    }
    return { registros, meses, divergentes };
  }
  window.MBPlanilha = { ler };
})();
