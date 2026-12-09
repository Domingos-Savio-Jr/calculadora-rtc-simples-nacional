// Cliente da Calculadora de Tributos do Simples Nacional (API oficial da Receita Federal).

const CHAVE = 'simplesrtc.api';

function enderecoPadrao() {
  const { hostname, port, protocol } = window.location;
  // Servido pelo nginx do Docker Compose: a API fica no mesmo endereço, em /api.
  if (protocol.startsWith('http') && port !== '4200' && !hostname.endsWith('github.io')) return '/api';
  return 'http://localhost:8082/api';
}

export function enderecoApi() {
  try { return localStorage.getItem(CHAVE) || enderecoPadrao(); } catch { return enderecoPadrao(); }
}

export function salvarEnderecoApi(url) {
  try { localStorage.setItem(CHAVE, url.replace(/\/+$/, '')); } catch { /* armazenamento indisponível */ }
}

export class ErroConexao extends Error {}

async function requisitar(caminho, opcoes = {}) {
  const base = enderecoApi().replace(/\/+$/, '');
  const controle = new AbortController();
  const tempo = setTimeout(() => controle.abort(), 20000);
  let resp;
  try {
    resp = await fetch(base + caminho, { ...opcoes, signal: controle.signal, headers: { Accept: 'application/json', ...(opcoes.headers || {}) } });
  } catch (e) {
    throw new ErroConexao(`Não foi possível conectar à API em ${base}.`);
  } finally {
    clearTimeout(tempo);
  }
  let corpo = null;
  const texto = await resp.text();
  try { corpo = texto ? JSON.parse(texto) : null; } catch { corpo = { detail: texto }; }
  return { status: resp.status, ok: resp.ok, corpo };
}

export const api = {
  versao: () => requisitar('/versao'),

  calcular: (operacao) => requisitar('/calculadora/observabilidade/simples-nacional/nao-assistido', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(operacao),
  }),

  atividades: ({ data, tpDoc, cClassTrib, anexos } = {}) => {
    const q = new URLSearchParams({ data });
    if (tpDoc) q.set('tpDoc', tpDoc);
    if (cClassTrib) q.set('cClassTrib', cClassTrib);
    if (anexos) q.set('anexos', anexos);
    return requisitar(`/calculadora/simples-nacional/atividades?${q}`);
  },

  erro: (codigo) => requisitar(`/calculadora/observabilidade/simples-nacional/erros?codigo=${encodeURIComponent(codigo)}`),
};
