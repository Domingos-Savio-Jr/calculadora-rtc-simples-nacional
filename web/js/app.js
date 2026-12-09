// Ponto de entrada: abas e inicialização dos módulos.

import { iniciarCalculo, carregarOperacao, exibirResultado } from './calcular.js';
import { iniciarAtividades, iniciarClassificacoes, iniciarErros, iniciarConfiguracoes } from './consultas.js';
import { iniciarHistorico } from './historico.js';

const abas = [...document.querySelectorAll('[role="tab"]')];

function ativarAba(nome, { foco = false, atualizarUrl = true } = {}) {
  const aba = document.getElementById(`aba-${nome}`) ?? abas[0];
  for (const a of abas) {
    const sel = a === aba;
    a.setAttribute('aria-selected', String(sel));
    a.tabIndex = sel ? 0 : -1;
    document.getElementById(a.getAttribute('aria-controls')).hidden = !sel;
  }
  if (foco) aba.focus();
  const id = aba.id.replace('aba-', '');
  if (atualizarUrl) history.replaceState(null, '', id === 'calcular' ? location.pathname : `#${id}`);
  aoAbrir[id]?.();
}

const aoAbrir = {};

abas.forEach((aba, i) => {
  aba.addEventListener('click', () => ativarAba(aba.id.replace('aba-', '')));
  aba.addEventListener('keydown', (e) => {
    const passo = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      ativarAba(abas[e.key === 'Home' ? 0 : abas.length - 1].id.replace('aba-', ''), { foco: true });
    } else if (passo) {
      e.preventDefault();
      ativarAba(abas[(i + passo + abas.length) % abas.length].id.replace('aba-', ''), { foco: true });
    }
  });
});

document.addEventListener('click', (e) => {
  const alvo = e.target.closest('[data-ir-aba], [data-aba-alvo]');
  if (!alvo) return;
  e.preventDefault();
  ativarAba(alvo.dataset.irAba ?? alvo.dataset.abaAlvo);
});

const config = iniciarConfiguracoes();
const atividades = iniciarAtividades();
const historico = iniciarHistorico({
  abrir: (registro) => {
    carregarOperacao(registro.entrada);
    if (registro.resposta && registro.status === 200) exibirResultado(registro.entrada, registro.resposta);
    ativarAba('calcular');
  },
});

let atividadesConsultadas = false;
aoAbrir.atividades = () => { if (!atividadesConsultadas) { atividadesConsultadas = true; atividades.consultar(); } };
aoAbrir.historico = () => historico.renderizar();

await iniciarCalculo();
iniciarClassificacoes();
iniciarErros();
config.testar();

ativarAba(location.hash.slice(1) || 'calcular', { atualizarUrl: false });
