// Histórico local (localStorage). Guarda a entrada enviada e a resposta oficial, sem recalcular nada.

import { moeda, esc } from './util.js';

const CHAVE = 'simplesrtc.historico';
const LIMITE = 50;

export function lerHistorico() {
  try { return JSON.parse(localStorage.getItem(CHAVE) ?? '[]'); } catch { return []; }
}

function gravar(lista) {
  try { localStorage.setItem(CHAVE, JSON.stringify(lista.slice(0, LIMITE))); } catch { /* sem armazenamento */ }
}

export function salvarNoHistorico(registro) {
  gravar([registro, ...lerHistorico()]);
}

export function iniciarHistorico({ abrir }) {
  const saida = document.getElementById('saida-historico');
  document.getElementById('limpar-historico').addEventListener('click', () => {
    gravar([]);
    renderizar();
  });

  function renderizar() {
    const lista = lerHistorico();
    if (!lista.length) {
      saida.innerHTML = '<p class="vazio">Nenhum cálculo ainda. Os cálculos feitos na aba Calcular aparecem aqui para você reabrir ou baixar.</p>';
      return;
    }
    saida.innerHTML = lista.map((h, i) => {
      const quando = new Date(h.quando).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
      const nome = h.entrada.id?.startsWith('simplesrtc-') ? 'Operação sem identificação' : h.entrada.id;
      return `
        <article class="historico-item">
          <div>
            <h3>${esc(nome)}</h3>
            <p>Calculado em ${quando}. Documento ${esc(h.entrada.tpDoc)}, ${h.entrada.itens?.length ?? 0} item(ns), regime ${esc(h.resposta?.oper?.regimeApuracao ?? '—')}.</p>
          </div>
          <div class="historico-item__valor">${moeda(h.resposta?.total?.totalTributos)}</div>
          <div class="historico-item__acoes">
            <button class="botao botao--secundario botao--pequeno" data-abrir="${i}" type="button">Abrir no cálculo</button>
            <button class="botao botao--texto botao--pequeno" data-remover="${i}" type="button">Remover</button>
          </div>
        </article>`;
    }).join('');
  }

  saida.addEventListener('click', (e) => {
    const abrirIdx = e.target.closest('[data-abrir]')?.dataset.abrir;
    const removerIdx = e.target.closest('[data-remover]')?.dataset.remover;
    const lista = lerHistorico();
    if (abrirIdx !== undefined) abrir(lista[Number(abrirIdx)]);
    if (removerIdx !== undefined) { lista.splice(Number(removerIdx), 1); gravar(lista); renderizar(); }
  });

  return { renderizar };
}
