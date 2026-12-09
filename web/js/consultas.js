// Abas de consulta: atividades (API), classificações (catálogo oficial), códigos de erro e configurações.

import { api, ErroConexao, enderecoApi, salvarEnderecoApi } from './api.js';
import { carregarCatalogo, vigente, descricaoTipoReceita } from './catalogo.js';
import { esc, debounce, dataBR } from './util.js';

// ---------------------------------------------------------------- atividades

export function iniciarAtividades() {
  const form = document.getElementById('form-atividades');
  const saida = document.getElementById('saida-atividades');

  async function consultar() {
    const dados = Object.fromEntries(new FormData(form));
    saida.innerHTML = '<p class="contagem">Consultando a API…</p>';
    try {
      const r = await api.atividades(dados);
      if (!r.ok) {
        saida.innerHTML = `<div class="aviso aviso--erro">${esc(r.corpo?.detail ?? `A API respondeu HTTP ${r.status}.`)}</div>`;
        return;
      }
      const temDoc = !!dados.tpDoc;
      const temClass = !!dados.cClassTrib;
      saida.innerHTML = `
        <p class="contagem">${r.corpo.length} atividades vigentes em ${dataBR(dados.data)}.</p>
        <div class="tabela-envolve"><table class="tabela">
          <thead><tr><th>Código</th><th>Descrição</th><th>Anexo</th><th>Documentos aceitos</th>
            ${temDoc ? '<th>Aceita no documento</th>' : ''}${temClass ? '<th>Compatível com a classificação</th>' : ''}</tr></thead>
          <tbody>${r.corpo.map((a) => `
            <tr class="${(temDoc && a.admissivelNoDocumento === false) || (temClass && a.compativelComClassTrib === false) ? 'indisponivel' : ''}">
              <td class="cod">${esc(a.codigo)}</td>
              <td class="desc">${esc(a.descricao)}</td>
              <td title="${esc(a.rotuloAnexo)}">${esc(a.rotuloCurtoAnexo)}${a.sujeitaFatorR ? '<br><small>depende do fator “r”</small>' : ''}</td>
              <td><div class="chips">${(a.tpDocsAdmissiveis ?? []).map((d) => `<span class="chip">${esc(d)}</span>`).join('')}</div></td>
              ${temDoc ? `<td>${a.admissivelNoDocumento ? 'Sim' : 'Não'}</td>` : ''}
              ${temClass ? `<td>${a.compativelComClassTrib === false ? 'Não' : 'Sim'}</td>` : ''}
            </tr>`).join('')}</tbody>
        </table></div>`;
    } catch (e) {
      saida.innerHTML = `<div class="aviso aviso--erro">${esc(e instanceof ErroConexao ? e.message : e.message)} Confira a aba Configurações.</div>`;
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); consultar(); });
  return { consultar };
}

// ---------------------------------------------------------------- classificações

export async function iniciarClassificacoes() {
  const catalogo = await carregarCatalogo();
  const form = document.getElementById('form-classificacoes');
  const saida = document.getElementById('saida-classificacoes');
  const filtroTipo = document.getElementById('filtro-tprbsn');
  const tipos = [...new Map(catalogo.tiposReceitaBruta.filter((t) => !t.vocabulario).map((t) => [t.tpRBSN, t])).values()];
  filtroTipo.insertAdjacentHTML('beforeend', tipos.map((t) => `<option value="${t.tpRBSN}">${t.tpRBSN} – ${esc(t.descricao)}</option>`).join(''));

  const normalizar = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  function renderizar() {
    const { busca = '', tpDoc = '', tpRBSN = '' } = Object.fromEntries(new FormData(form));
    const termo = normalizar(busca.trim());
    const lista = catalogo.classificacoes.filter((c) =>
      vigente(c, '2027-01-01')
      && (!termo || c.cClassTrib.includes(termo) || normalizar(c.descricao).includes(termo))
      && (!tpDoc || c.documentos.includes(tpDoc))
      && (tpRBSN === '' || String(c.tpRBSN) === tpRBSN));
    if (!catalogo.classificacoes.length) {
      saida.innerHTML = '<p class="vazio">Catálogo não encontrado. Gere-o com <code>python3 scripts/gerar-catalogo.py</code>.</p>';
      return;
    }
    const vocab = catalogo.documentos.find((d) => d.tpDoc === tpDoc)?.vocabulario;
    saida.innerHTML = `
      <p class="contagem">${lista.length} de ${catalogo.classificacoes.length} classificações. Banco oficial versão ${esc(catalogo.versaoBanco?.version ?? '—')}.</p>
      ${lista.length ? `<div class="tabela-envolve"><table class="tabela">
        <thead><tr><th>cClassTrib</th><th>Descrição</th><th>CST</th><th>Código exigido</th><th>Receita bruta no Simples (tpRBSN)</th></tr></thead>
        <tbody>${lista.slice(0, 250).map((c) => `
          <tr>
            <td class="cod">${esc(c.cClassTrib)}</td>
            <td class="desc">${esc(c.descricao)}</td>
            <td title="${esc(c.cstDescricao)}">${esc(c.cst ?? '')}</td>
            <td>${esc(c.nomenclatura ?? '')}</td>
            <td>${c.tpRBSN} – ${esc(descricaoTipoReceita(catalogo, c.tpRBSN, vocab))}</td>
          </tr>`).join('')}</tbody>
      </table></div>` : '<p class="vazio">Nenhuma classificação com esses filtros. Tente buscar pelo código de 6 dígitos ou por uma palavra da descrição.</p>'}`;
  }

  form.addEventListener('input', debounce(renderizar, 150));
  form.addEventListener('submit', (e) => e.preventDefault());
  renderizar();
}

// ---------------------------------------------------------------- erros

export async function iniciarErros() {
  const catalogo = await carregarCatalogo();
  const form = document.getElementById('form-erros');
  const saida = document.getElementById('saida-erros');

  async function renderizar() {
    const termo = new FormData(form).get('busca').trim().toLowerCase();
    let lista = catalogo.erros.filter((e) => !termo || `${e.codigo} ${e.titulo} ${e.descricao}`.toLowerCase().includes(termo));
    // Código exato fora do catálogo: consulta a API ao vivo.
    if (!lista.length && /^vsn-\d{3}$/i.test(termo)) {
      try {
        const r = await api.erro(termo.toUpperCase());
        if (r.ok) lista = [r.corpo];
      } catch { /* API indisponível */ }
    }
    saida.innerHTML = lista.length ? `
      <div class="tabela-envolve"><table class="tabela">
        <thead><tr><th>Código</th><th>O que é</th><th>Descrição oficial</th></tr></thead>
        <tbody>${lista.map((e) => `<tr><td class="cod">${esc(e.codigo)}</td><td>${esc(e.titulo)}</td><td class="desc">${esc(e.descricao)}</td></tr>`).join('')}</tbody>
      </table></div>`
      : '<p class="vazio">Nenhum código encontrado. Digite o código completo, como VSN-040, ou uma palavra da descrição.</p>';
  }

  form.addEventListener('input', debounce(renderizar, 150));
  form.addEventListener('submit', (e) => e.preventDefault());
  renderizar();
  return { buscar: (codigo) => { form.busca.value = codigo; renderizar(); } };
}

// ---------------------------------------------------------------- configurações e status

export function iniciarConfiguracoes() {
  const form = document.getElementById('form-config');
  const saida = document.getElementById('saida-config');
  const status = document.getElementById('status-api');
  const statusTexto = document.getElementById('status-api-texto');
  const versao = document.getElementById('sobre-versao');
  form.api.value = enderecoApi();

  async function testar() {
    status.dataset.estado = '';
    statusTexto.textContent = 'Verificando API…';
    try {
      const r = await api.versao();
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const v = r.corpo;
      status.dataset.estado = 'ok';
      statusTexto.textContent = `API oficial conectada (v${v.versaoApp})`;
      versao.textContent = `Calculadora v${v.versaoApp}, base de dados ${v.versaoDb} de ${dataBR(v.dataVersaoDb)}, ambiente ${v.ambiente}.`;
      saida.innerHTML = `<div class="aviso aviso--info">Conectado a <code>${esc(enderecoApi())}</code>. ${esc(versao.textContent)}</div>`;
      return true;
    } catch (e) {
      status.dataset.estado = 'erro';
      statusTexto.textContent = 'API desconectada';
      versao.textContent = '';
      saida.innerHTML = `<div class="aviso aviso--erro">Sem resposta de <code>${esc(enderecoApi())}</code>. Suba a API com <code>docker compose up</code> ou ajuste o endereço. Se a API estiver em outra origem, libere este site em <code>APP_CORS_ALLOWED_ORIGINS</code>.</div>`;
      return false;
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    salvarEnderecoApi(form.api.value.trim());
    testar();
  });
  return { testar };
}
