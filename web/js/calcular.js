// Aba "Calcular": monta a operação no contrato da API oficial, envia e exibe a resposta.
// Regra do projeto: este arquivo NÃO calcula tributo. Todo valor exibido vem da API.

import { api, ErroConexao, enderecoApi } from './api.js';
import { carregarCatalogo, vigente } from './catalogo.js';
import { moeda, percentual, decimalParaApi, decimalParaTela, esc, el, baixarArquivo, debounce, ROTULOS, ponteiroLegivel } from './util.js';
import { salvarNoHistorico } from './historico.js';

const VERSAO_PAYLOAD = '3.0.0';
const ANEXOS = [
  { id: 'I', comIss: false, nota: 'Comércio' },
  { id: 'II', comIss: false, nota: 'Indústria' },
  { id: 'III', comIss: true, nota: 'Serviços' },
  { id: 'IV', comIss: true, nota: 'Serviços' },
  { id: 'V', comIss: true, nota: 'Serviços' },
];

const form = document.getElementById('form-operacao');
const listaItens = document.getElementById('lista-itens');
const tplItem = document.getElementById('tpl-item');
const painelResultado = document.getElementById('resultado');
let catalogo;
let ultimo = null; // { entrada, resposta, status }
let contadorItens = 0;
const cacheAtividades = new Map();

// ---------------------------------------------------------------- montagem do formulário

export async function iniciarCalculo() {
  catalogo = await carregarCatalogo();
  preencherDocumentos();
  montarAnexos();
  adicionarItem();
  aplicarFamilia();

  form.tpDoc.addEventListener('change', () => { aplicarFamilia(); atualizarAtividades(); });
  form.data.addEventListener('change', debounce(() => { atualizarAtividades(); atualizarListaClassificacoes(); }, 300));
  form.opSimpNac.addEventListener('change', aplicarOptante);
  document.getElementById('adicionar-item').addEventListener('click', () => { adicionarItem(); aplicarFamilia(); });
  document.getElementById('carregar-exemplo').addEventListener('click', carregarExemplo);
  document.getElementById('limpar-form').addEventListener('click', limpar);
  form.addEventListener('submit', (e) => { e.preventDefault(); calcular(); });
  form.addEventListener('input', (e) => e.target.removeAttribute('aria-invalid'));
  atualizarListaClassificacoes();
}

function preencherDocumentos() {
  const docs = catalogo.documentos.length ? catalogo.documentos
    : [{ tpDoc: '55', sigla: 'NF-e', descricao: 'Nota Fiscal Eletrônica', vocabulario: 'CRT' },
       { tpDoc: '91', sigla: 'NFS-e', descricao: 'Nota Fiscal de Serviços Eletrônica', vocabulario: 'NFSE' }];
  const ordem = ['55', '65', '91'];
  docs.sort((a, b) => (ordem.indexOf(a.tpDoc) + 1 || 99) - (ordem.indexOf(b.tpDoc) + 1 || 99));
  const opcoes = docs.map((d) => `<option value="${d.tpDoc}" data-vocabulario="${d.vocabulario}" data-max-itens="${d.maximoItens ?? ''}" data-admite-is="${d.admiteIS}">${esc(d.sigla)} – ${esc(d.descricao)} (${d.tpDoc})</option>`).join('');
  form.tpDoc.innerHTML = opcoes;
  document.querySelectorAll('[data-lista-docs]').forEach((s) => {
    s.innerHTML = (s.hasAttribute('data-opcao-todos') ? '<option value="">Todos</option>' : '') + opcoes;
  });
}

function familia() {
  return form.tpDoc.selectedOptions[0]?.dataset.vocabulario === 'NFSE' ? 'NFSE' : 'CRT';
}

function aplicarFamilia() {
  const f = familia();
  form.querySelectorAll('[data-familia]').forEach((bloco) => {
    const ativo = bloco.dataset.familia === f;
    bloco.hidden = !ativo;
    bloco.querySelectorAll('select, input').forEach((c) => { c.disabled = !ativo; });
  });
  listaItens.querySelectorAll('[data-so-nfse]').forEach((n) => { n.hidden = f !== 'NFSE'; });
  listaItens.querySelectorAll('[data-so-crt]').forEach((n) => { n.hidden = f !== 'CRT'; });
  listaItens.querySelectorAll('[data-so-nfse] select').forEach((s) => { s.disabled = f !== 'NFSE'; });
  listaItens.querySelectorAll('[data-so-crt] input').forEach((s) => { s.disabled = f !== 'CRT'; });
  // A NFS-e aceita exatamente 1 item (parametrizado no banco oficial).
  const max = Number(form.tpDoc.selectedOptions[0]?.dataset.maxItens) || Infinity;
  const qtd = listaItens.children.length;
  document.getElementById('adicionar-item').hidden = qtd >= max;
  const aviso = document.getElementById('aviso-max-itens');
  aviso.hidden = qtd <= max;
  aviso.textContent = `Este documento aceita no máximo ${max} item(ns). Remova ${qtd - max} antes de calcular.`;
  if (f === 'NFSE') {
    listaItens.querySelectorAll('[name="tipoNomenclatura"]').forEach((s) => { if (!s.dataset.tocado) s.value = 'nbs'; });
    aplicarOptante();
  }
}

function aplicarOptante() {
  const optante = ['3', '4'].includes(form.opSimpNac.value);
  form.querySelectorAll('[data-so-optante]').forEach((c) => {
    c.hidden = !optante;
    c.querySelector('select').disabled = !optante || familia() !== 'NFSE';
  });
}

function montarAnexos() {
  const alvo = document.getElementById('linhas-anexos');
  alvo.innerHTML = ANEXOS.map(({ id, comIss, nota }) => `
    <div class="ta__linha" role="row">
      <span class="ta__anexo" role="rowheader">${id}<small>${nota}</small></span>
      <input name="anexo${id}.pCBSSN" data-tributo="cbs" inputmode="decimal" placeholder="CBS %" aria-label="Anexo ${id}, CBS em pontos percentuais">
      <input name="anexo${id}.pIBSSN" data-tributo="ibs" inputmode="decimal" placeholder="IBS %" aria-label="Anexo ${id}, IBS em pontos percentuais">
      ${comIss ? `
      <input name="anexo${id}.sem.pCBSSN" data-tributo="cbs" inputmode="decimal" placeholder="CBS % sem redistr." aria-label="Anexo ${id}, CBS sem redistribuição do ISS">
      <input name="anexo${id}.sem.pIBSSN" data-tributo="ibs" inputmode="decimal" placeholder="IBS % sem redistr." aria-label="Anexo ${id}, IBS sem redistribuição do ISS">`
      : '<span class="ta__vazio">Anexo sem ISS</span><span class="ta__vazio" aria-hidden="true"></span>'}
    </div>`).join('');
}

function adicionarItem(dados = {}) {
  contadorItens += 1;
  const html = tplItem.innerHTML.replaceAll('__ID__', String(contadorItens));
  const item = el(html);
  listaItens.append(item);
  renumerar();
  item.querySelector('[data-remover]').addEventListener('click', () => {
    if (listaItens.children.length === 1) return;
    item.remove(); renumerar(); aplicarFamilia();
  });
  const cClass = item.querySelector('[name="cClassTrib"]');
  cClass.addEventListener('input', () => descreverClassificacao(item));
  item.querySelector('[name="tipoNomenclatura"]').addEventListener('change', (e) => { e.target.dataset.tocado = '1'; });
  preencherItem(item, dados);
  carregarAtividadesNoItem(item, dados.cAtivSN);
  return item;
}

function renumerar() {
  [...listaItens.children].forEach((item, i) => {
    item.querySelector('[data-numero]').textContent = i + 1;
    item.querySelector('[data-remover]').hidden = listaItens.children.length === 1;
  });
}

function preencherItem(item, d) {
  const campo = (n) => item.querySelector(`[name="${n}"]`);
  if (d.cClassTrib) campo('cClassTrib').value = d.cClassTrib;
  if (d.ncm || d.nbs) {
    campo('tipoNomenclatura').value = d.nbs ? 'nbs' : 'ncm';
    campo('tipoNomenclatura').dataset.tocado = '1';
    campo('nomenclatura').value = d.nbs ?? d.ncm;
  }
  if (d.baseCalculo) campo('baseCalculo').value = decimalParaTela(d.baseCalculo);
  if (d.valorImpostoSeletivo) campo('valorImpostoSeletivo').value = decimalParaTela(d.valorImpostoSeletivo);
  for (const n of ['tribISSQN', 'tpRetISSQN', 'tpBM']) if (d[n]) campo(n).value = d[n];
  descreverClassificacao(item);
}

function descreverClassificacao(item) {
  const cod = item.querySelector('[name="cClassTrib"]').value.trim();
  const alvo = item.querySelector('[data-desc-class]');
  const c = catalogo.classificacoes.find((x) => x.cClassTrib === cod && vigente(x, form.data.value));
  alvo.textContent = c ? `${c.descricao.slice(0, 90)}${c.descricao.length > 90 ? '…' : ''} (tpRBSN ${c.tpRBSN})` : '';
  const dica = item.querySelector('[data-dica-nomenclatura]');
  const tipo = item.querySelector('[name="tipoNomenclatura"]');
  if (c) {
    dica.textContent = c.nomenclatura === 'Não possui' ? 'Esta classificação não usa NCM nem NBS.' : `Esta classificação usa ${c.nomenclatura}.`;
    if (!tipo.dataset.tocado && (c.nomenclatura === 'NBS' || c.nomenclatura === 'NCM')) tipo.value = c.nomenclatura.toLowerCase();
  } else {
    dica.textContent = 'NCM para bens, NBS para serviços.';
  }
}

function atualizarListaClassificacoes() {
  const data = form.data.value;
  const dl = document.getElementById('lista-cclasstrib');
  dl.innerHTML = catalogo.classificacoes.filter((c) => vigente(c, data))
    .map((c) => `<option value="${c.cClassTrib}">${esc(c.descricao.slice(0, 110))}</option>`).join('');
  listaItens.querySelectorAll('[data-item]').forEach(descreverClassificacao);
}

// ---------------------------------------------------------------- atividades (vêm da API)

async function buscarAtividades(data, tpDoc) {
  const chave = `${data}|${tpDoc}`;
  if (!cacheAtividades.has(chave)) {
    cacheAtividades.set(chave, api.atividades({ data, tpDoc }).then((r) => {
      if (!r.ok) throw new Error(r.corpo?.detail ?? `HTTP ${r.status}`);
      return r.corpo;
    }).catch((e) => { cacheAtividades.delete(chave); throw e; }));
  }
  return cacheAtividades.get(chave);
}

async function carregarAtividadesNoItem(item, selecionada) {
  const select = item.querySelector('[data-atividade]');
  const atual = selecionada ?? select.value;
  try {
    const lista = await buscarAtividades(form.data.value || '2027-01-01', form.tpDoc.value);
    const aceitas = lista.filter((a) => a.admissivelNoDocumento !== false);
    select.innerHTML = '<option value="">Selecione a atividade</option>' + aceitas.map((a) =>
      `<option value="${a.codigo}">${a.codigo} – ${esc(a.descricao.slice(0, 95))}${a.descricao.length > 95 ? '…' : ''} (Anexo ${esc(a.rotuloCurtoAnexo)})</option>`).join('');
    if (atual && !aceitas.some((a) => a.codigo === atual)) {
      select.insertAdjacentHTML('beforeend', `<option value="${esc(atual)}">${esc(atual)} – não admitida neste documento</option>`);
    }
    select.value = atual || '';
  } catch {
    select.innerHTML = `<option value="${esc(atual || '')}">${atual ? esc(atual) + ' – ' : ''}Conecte a API para listar as atividades</option>`;
  }
}

function atualizarAtividades() {
  listaItens.querySelectorAll('[data-item]').forEach((item) => carregarAtividadesNoItem(item));
}

// ---------------------------------------------------------------- montagem da requisição

function valor(nome) {
  const c = form.querySelector(`[name="${CSS.escape(nome)}"]:not(:disabled)`);
  return c ? c.value.trim() : '';
}

function montarOperacao() {
  const f = familia();
  const op = {
    id: valor('id') || `simplesrtc-${Date.now()}`,
    versao: VERSAO_PAYLOAD,
    data: valor('data'),
    tpDoc: valor('tpDoc'),
  };
  const campos = f === 'CRT' ? ['CRT', 'tpRegimeIBSCBS', 'tpEnteGov'] : ['opSimpNac', 'regApIBSCBSSN', 'regApTribSN', 'tpEnteGov'];
  for (const c of campos) { const v = valor(c); if (v) op[c] = v; }

  const aliq = {};
  if (form.fatorR.value) aliq.fatorR = form.fatorR.value === 'true';
  if (form.impedimentoSublimite.checked) aliq.impedimentoSublimite = true;
  for (const { id, comIss } of ANEXOS) {
    const par = {};
    const cbs = decimalParaApi(valor(`anexo${id}.pCBSSN`));
    const ibs = decimalParaApi(valor(`anexo${id}.pIBSSN`));
    if (cbs) par.pCBSSN = cbs;
    if (ibs) par.pIBSSN = ibs;
    if (comIss) {
      const sem = {};
      const sCbs = decimalParaApi(valor(`anexo${id}.sem.pCBSSN`));
      const sIbs = decimalParaApi(valor(`anexo${id}.sem.pIBSSN`));
      if (sCbs) sem.pCBSSN = sCbs;
      if (sIbs) sem.pIBSSN = sIbs;
      if (Object.keys(sem).length) par.semRedistribuicaoISS = sem;
    }
    if (Object.keys(par).length) aliq[`anexo${id}`] = par;
  }
  if (Object.keys(aliq).length) op.aliquotasEfetivas = aliq;

  op.itens = [...listaItens.querySelectorAll('[data-item]')].map((item, i) => {
    const v = (n) => item.querySelector(`[name="${n}"]`)?.value.trim() ?? '';
    const it = { numero: i + 1 };
    if (v('cAtivSN')) it.cAtivSN = v('cAtivSN');
    if (v('cClassTrib')) it.cClassTrib = v('cClassTrib');
    if (v('nomenclatura')) it[v('tipoNomenclatura')] = v('nomenclatura').replace(/\D/g, '');
    if (v('baseCalculo')) it.baseCalculo = decimalParaApi(v('baseCalculo'));
    if (f === 'CRT') it.valorImpostoSeletivo = decimalParaApi(v('valorImpostoSeletivo')) || '0.00';
    if (f === 'NFSE') for (const n of ['tribISSQN', 'tpRetISSQN', 'tpBM']) if (v(n)) it[n] = v(n);
    return it;
  });
  return op;
}

/** Recarrega uma operação salva (histórico) no formulário. */
export function carregarOperacao(op) {
  form.reset();
  form.tpDoc.value = op.tpDoc;
  form.data.value = op.data;
  form.elements.namedItem('id').value = op.id?.startsWith('simplesrtc-') ? '' : (op.id ?? '');
  aplicarFamilia();
  for (const c of ['CRT', 'tpRegimeIBSCBS', 'tpEnteGov', 'opSimpNac', 'regApIBSCBSSN', 'regApTribSN']) {
    const campo = form.querySelector(`[name="${c}"]:not(:disabled)`);
    if (campo) campo.value = op[c] ?? (campo.tagName === 'SELECT' ? campo.options[0].value : '');
  }
  aplicarOptante();
  const a = op.aliquotasEfetivas ?? {};
  form.fatorR.value = a.fatorR === undefined || a.fatorR === null ? '' : String(a.fatorR);
  form.impedimentoSublimite.checked = !!a.impedimentoSublimite;
  for (const { id } of ANEXOS) {
    const par = a[`anexo${id}`] ?? {};
    const set = (n, v) => { const c = form.querySelector(`[name="${n}"]`); if (c) c.value = decimalParaTela(v ?? ''); };
    set(`anexo${id}.pCBSSN`, par.pCBSSN); set(`anexo${id}.pIBSSN`, par.pIBSSN);
    set(`anexo${id}.sem.pCBSSN`, par.semRedistribuicaoISS?.pCBSSN); set(`anexo${id}.sem.pIBSSN`, par.semRedistribuicaoISS?.pIBSSN);
  }
  listaItens.innerHTML = '';
  (op.itens?.length ? op.itens : [{}]).forEach((it) => adicionarItem(it));
  aplicarFamilia();
}

function carregarExemplo() {
  // Linha de alíquotas usada pela suíte de testes oficial da Receita (SimplesNacionalNaoAssistidoControllerTest).
  carregarOperacao({
    id: 'Exemplo – NF-e de comércio', tpDoc: '55', data: '2027-03-15', CRT: '1',
    aliquotasEfetivas: {
      fatorR: true,
      anexoI: { pCBSSN: '1.1612', pIBSSN: '0.0129' },
      anexoII: { pCBSSN: '1.1184', pIBSSN: '0.0121' },
      anexoIII: { pCBSSN: '2.2154', pIBSSN: '0.0257', semRedistribuicaoISS: { pCBSSN: '1.99', pIBSSN: '0.0231' } },
      anexoIV: { pCBSSN: '2.0119', pIBSSN: '0.022', semRedistribuicaoISS: { pCBSSN: '1.85', pIBSSN: '0.0202' } },
      anexoV: { pCBSSN: '3.2534', pIBSSN: '0.0363' },
    },
    itens: [
      { cAtivSN: '01', cClassTrib: '000001', ncm: '10063021', baseCalculo: '1000.00', valorImpostoSeletivo: '0.00' },
      { cAtivSN: '01', cClassTrib: '000001', ncm: '19052090', baseCalculo: '350.00', valorImpostoSeletivo: '0.00' },
    ],
  });
}

function limpar() {
  form.reset();
  listaItens.innerHTML = '';
  adicionarItem();
  aplicarFamilia();
  ultimo = null;
  painelResultado.innerHTML = `<div class="resultado__vazio"><h2>O resultado aparece aqui</h2><p>Preencha a operação e clique em <strong>Calcular CBS e IBS</strong>.</p></div>`;
}

// ---------------------------------------------------------------- envio

async function calcular() {
  form.querySelectorAll('[aria-invalid]').forEach((c) => c.removeAttribute('aria-invalid'));
  const botao = document.getElementById('botao-calcular');
  const entrada = montarOperacao();
  botao.setAttribute('aria-busy', 'true');
  botao.textContent = 'Calculando…';
  try {
    const r = await api.calcular(entrada);
    ultimo = { entrada, resposta: r.corpo, status: r.status, quando: new Date().toISOString() };
    if (r.ok) {
      exibirResultado(entrada, r.corpo);
      salvarNoHistorico(ultimo);
    } else {
      exibirErros(r.status, r.corpo);
    }
  } catch (e) {
    exibirFalhaConexao(e);
  } finally {
    botao.removeAttribute('aria-busy');
    botao.textContent = 'Calcular CBS e IBS';
    if (window.matchMedia('(max-width: 1080px)').matches) painelResultado.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// ---------------------------------------------------------------- exibição

export function exibirResultado(entrada, r) {
  ultimo = ultimo?.resposta === r ? ultimo : { entrada, resposta: r, status: 200 };
  const t = r.total ?? {};
  const regime = r.oper?.regimeApuracao;
  const cbs = Number(t.vCBSSNtot ?? 0);
  const ibs = Number(t.vIBSSNtot ?? 0);
  const temIbs = t.vIBSSNtot !== undefined && t.vIBSSNtot !== null;
  const algumCalculado = (r.objetos ?? []).some((o) => o.estadoItem === 'CALCULADO');
  const avisosOp = r.resolucaoAliquotas?.avisos ?? [];
  const resolucao = new Map((r.resolucaoAliquotas?.itens ?? []).map((x) => [x.numero, x]));

  painelResultado.innerHTML = `
    <div class="res__topo">
      <p class="res__regime">${esc(docSigla(r.oper?.tpDoc))} de ${esc(dataCurta(r.oper?.data))}. Regime: <strong>${esc(ROTULOS.regime[regime] ?? regime ?? '—')}</strong> <span class="selo">${esc(regime ?? '')}</span></p>
      ${algumCalculado ? `<p class="res__rotulo">Total de CBS e IBS devidos</p>
      <p class="res__total">${moeda(t.totalTributos)}</p>` : `<p class="res__total res__total--nenhum">Nenhum item calculado</p>
      <p class="res__rotulo">Veja abaixo o motivo de cada item.</p>`}
      ${algumCalculado ? `
      <div class="divisao" role="img" aria-label="Divisão do total: CBS ${moeda(t.vCBSSNtot)}, IBS ${moeda(t.vIBSSNtot)}">
        <span class="divisao__cbs" style="flex-grow:${cbs}"></span><span class="divisao__ibs" style="flex-grow:${ibs}"></span>
      </div>
      <div class="legenda">
        <div class="legenda__tributo legenda__tributo--cbs">
          <div class="legenda__nome">CBS (federal)</div>
          <div class="legenda__valor">${moeda(t.vCBSSNtot)}</div>
          ${Number(t.vCBSSNtotPendSusp) ? `<div class="legenda__extra">Pendente/suspensa: ${moeda(t.vCBSSNtotPendSusp)}</div>` : ''}
        </div>
        <div class="legenda__tributo legenda__tributo--ibs">
          <div class="legenda__nome">IBS (estados e municípios)</div>
          <div class="legenda__valor">${temIbs ? moeda(t.vIBSSNtot) : 'Fora do Simples'}</div>
          ${Number(t.vIBSSNtotPendSusp) ? `<div class="legenda__extra">Pendente/suspenso: ${moeda(t.vIBSSNtotPendSusp)}</div>` : ''}
        </div>
      </div>` : ''}
    </div>
    <dl class="res__numeros">
      <div><dt>Receita bruta do Simples</dt><dd>${moeda(t.vRBSNtot)}</dd></div>
      <div><dt>Base de cálculo de IBS/CBS</dt><dd>${moeda(t.vBC)}</dd></div>
      ${Number(t.totalIs) ? `<div><dt>Imposto Seletivo (repasse)</dt><dd>${moeda(t.totalIs)}</dd></div>` : ''}
      <div><dt>Itens</dt><dd>${(r.objetos ?? []).length}</dd></div>
    </dl>
    <div class="res__acoes">
      <button type="button" class="botao botao--texto botao--pequeno" data-acao="copiar">Copiar resumo</button>
      <button type="button" class="botao botao--texto botao--pequeno" data-acao="json">Baixar JSON</button>
      <button type="button" class="botao botao--texto botao--pequeno" data-acao="imprimir">Imprimir</button>
    </div>
    ${avisosOp.length ? `<div class="res__avisos"><div class="aviso aviso--alerta"><strong>Avisos da operação</strong><ul>${avisosOp.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div></div>` : ''}
    ${(r.objetos ?? []).map((o) => itemHtml(o, resolucao.get(o.nObj))).join('')}
  `;
  painelResultado.querySelector('[data-acao="copiar"]').addEventListener('click', copiarResumo);
  painelResultado.querySelector('[data-acao="json"]').addEventListener('click', () =>
    baixarArquivo(`calculo-cbs-ibs-${(r.oper?.data ?? 'operacao')}.json`, JSON.stringify({ entrada: ultimo.entrada, resposta: r }, null, 2)));
  painelResultado.querySelector('[data-acao="imprimir"]').addEventListener('click', () => window.print());
}

function itemHtml(o, res) {
  const t = o.tribCalc ?? {};
  const estado = o.estadoItem;
  const linhasRes = res && res.anexoAplicado
    ? `Atividade ${esc(res.cAtivSN)}, Anexo ${esc(res.anexoAplicado)}, ${esc(ROTULOS.tipoAliquota[res.tipoAliquota] ?? res.tipoAliquota ?? '')} (${esc(ROTULOS.regra[res.regraAliquota] ?? res.regraAliquota ?? '')}).`
    : res?.cAtivSN ? `Atividade ${esc(res.cAtivSN)}: ${esc(res.motivo ?? '')}.` : '';
  const avisos = [...(res?.avisos ?? [])];
  return `
    <article class="res-item">
      <div class="res-item__cab">
        <h3>Item ${o.nObj} <span class="selo selo--${esc(estado)}">${esc(ROTULOS.estado[estado] ?? estado)}</span></h3>
        ${t.totalItem !== undefined ? `<span class="res-item__valor">${moeda(t.totalItem)}</span>` : ''}
      </div>
      ${linhasRes ? `<p class="res-item__resolucao">${linhasRes}</p>` : ''}
      ${t.vRBSNitem !== undefined ? `
      <table class="razao">
        <tr><th scope="row">Receita bruta${t.tpRBSNDescricao ? ` (${esc(t.tpRBSNDescricao)})` : ''}</th><td>${moeda(t.vRBSNitem)}</td></tr>
        ${t.vBC !== undefined ? `<tr><th scope="row">Base de cálculo</th><td>${moeda(t.vBC)}</td></tr>` : ''}
        ${t.vCBSSN !== undefined ? `<tr class="razao__cbs"><th scope="row">CBS a ${percentual(t.pCBSSN)}</th><td>${moeda(t.vCBSSN)}</td></tr>` : ''}
        ${Number(t.vCBSPendSusp) ? `<tr class="razao__cbs"><th scope="row">CBS pendente/suspensa</th><td>${moeda(t.vCBSPendSusp)}</td></tr>` : ''}
        ${t.vIBSSN !== undefined ? `<tr class="razao__ibs"><th scope="row">IBS a ${percentual(t.pIBSSN)}</th><td>${moeda(t.vIBSSN)}</td></tr>` : ''}
        ${Number(t.vIBSPendSusp) ? `<tr class="razao__ibs"><th scope="row">IBS pendente/suspenso</th><td>${moeda(t.vIBSPendSusp)}</td></tr>` : ''}
        ${Number(t.IS?.valor) ? `<tr><th scope="row">Imposto Seletivo</th><td>${moeda(t.IS.valor)}</td></tr>` : ''}
      </table>` : ''}
      ${o.motivoEstado ? `<div class="aviso aviso--alerta">${esc(o.motivoEstado.descricao)} <span class="selo">${esc(o.motivoEstado.codigo)}</span></div>` : ''}
      ${(o.erros ?? []).length ? `<div class="aviso aviso--erro"><ul>${o.erros.map(erroLi).join('')}</ul></div>` : ''}
      ${avisos.length ? `<div class="aviso aviso--alerta"><ul>${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
      ${t.memoriaCalculo ? `
      <details class="memoria">
        <summary>Memória de cálculo oficial</summary>
        ${t.memoriaCalculo.cbs ? `<p class="memoria__cbs"><strong>CBS.</strong> ${esc(t.memoriaCalculo.cbs)}</p>` : ''}
        ${t.memoriaCalculo.ibs ? `<p class="memoria__ibs"><strong>IBS.</strong> ${esc(t.memoriaCalculo.ibs)}</p>` : ''}
      </details>` : ''}
    </article>`;
}

function erroLi(e) {
  return `<li><span class="codigo">${esc(e.code ?? '')}</span>${esc(e.detail ?? e.title ?? '')}${e.pointer ? `<span class="campo-erro">${esc(ponteiroLegivel(e.pointer))}</span>` : ''}</li>`;
}

function exibirErros(status, corpo) {
  const erros = corpo?.errors ?? [];
  erros.forEach((e) => marcarCampo(e.pointer));
  painelResultado.innerHTML = `
    <div class="res__erro">
      <h2>A calculadora recusou a operação</h2>
      <p>${esc(corpo?.detail ?? `A API respondeu com o código HTTP ${status}.`)} Corrija os campos destacados e calcule de novo.</p>
      ${erros.length ? `<ul class="lista-erros">${erros.map(erroLi).join('')}</ul>` : ''}
      <p class="aviso aviso--info">O significado de cada código está na aba <a href="#erros" data-ir-aba="erros">Códigos de erro</a>.</p>
    </div>`;
  const primeiro = form.querySelector('[aria-invalid="true"]');
  if (primeiro && !window.matchMedia('(max-width: 1080px)').matches) primeiro.focus({ preventScroll: false });
}

function marcarCampo(ponteiro) {
  if (!ponteiro) return;
  const p = ponteiro.replace(/^#\/?/, '').split('/');
  let campo = null;
  if (p[0] === 'itens' && p[1] !== undefined) {
    const item = listaItens.querySelectorAll('[data-item]')[Number(p[1])];
    const nome = ['ncm', 'nbs'].includes(p[2]) ? 'nomenclatura' : p[2];
    campo = item?.querySelector(`[name="${nome}"]`);
  } else if (p[0] === 'aliquotasEfetivas') {
    if (p[1] && p[1].startsWith('anexo')) {
      const sub = p[2] === 'semRedistribuicaoISS' ? `.sem.${p[3] ?? 'pCBSSN'}` : `.${p[2] ?? 'pCBSSN'}`;
      campo = form.querySelector(`[name="${p[1]}${sub}"]`);
    } else if (p[1]) {
      campo = form.querySelector(`[name="${p[1]}"]`);
    } else {
      campo = form.querySelector('[name="anexoI.pCBSSN"]');
    }
  } else if (p[0]) {
    campo = form.querySelector(`[name="${p[0]}"]:not(:disabled)`);
  }
  campo?.setAttribute('aria-invalid', 'true');
}

function exibirFalhaConexao(e) {
  const msg = e instanceof ErroConexao ? e.message : `Erro inesperado: ${e.message}`;
  painelResultado.innerHTML = `
    <div class="res__erro">
      <h2>Sem conexão com a calculadora</h2>
      <p>${esc(msg)}</p>
      <div class="aviso aviso--info">
        Para calcular, a API oficial precisa estar rodando. Suba o projeto com <code>docker compose up</code>
        ou confira o endereço na aba <a href="#configuracoes" data-ir-aba="configuracoes">Configurações</a> (atual: <code>${esc(enderecoApi())}</code>).
      </div>
    </div>`;
}

function docSigla(tpDoc) {
  return catalogo?.documentos.find((d) => d.tpDoc === String(tpDoc))?.sigla ?? `Documento ${tpDoc ?? ''}`;
}
function dataCurta(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

async function copiarResumo() {
  const { entrada, resposta: r } = ultimo;
  const t = r.total ?? {};
  const linhas = [
    `Cálculo de CBS e IBS – Simples Nacional (calculadora oficial da Receita Federal)`,
    `Operação: ${entrada.id} | ${docSigla(r.oper?.tpDoc)} | ${dataCurta(r.oper?.data)} | Regime ${r.oper?.regimeApuracao}`,
    `Receita bruta: ${moeda(t.vRBSNtot)} | Base IBS/CBS: ${moeda(t.vBC)}`,
    `CBS: ${moeda(t.vCBSSNtot)} | IBS: ${moeda(t.vIBSSNtot)} | Total: ${moeda(t.totalTributos)}`,
    ...(r.objetos ?? []).map((o) => `Item ${o.nObj} (${ROTULOS.estado[o.estadoItem] ?? o.estadoItem}): CBS ${moeda(o.tribCalc?.vCBSSN)} | IBS ${moeda(o.tribCalc?.vIBSSN)}`),
  ];
  const botao = painelResultado.querySelector('[data-acao="copiar"]');
  try {
    await navigator.clipboard.writeText(linhas.join('\n'));
    botao.textContent = 'Resumo copiado';
  } catch {
    botao.textContent = 'Não foi possível copiar';
  }
  setTimeout(() => { botao.textContent = 'Copiar resumo'; }, 2000);
}
