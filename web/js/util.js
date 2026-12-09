// Utilitários de exibição. Nada aqui calcula tributo: só formata o que a API devolve
// e normaliza a digitação do usuário (vírgula decimal) antes do envio.

const moedaBR = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** Formata um valor monetário recebido da API (texto "1234.56" ou número). */
export function moeda(valor) {
  if (valor === null || valor === undefined || valor === '') return '—';
  const n = Number(valor);
  return Number.isFinite(n) ? moedaBR.format(n) : String(valor);
}

/** Formata uma alíquota em pontos percentuais recebida da API, preservando as casas enviadas. */
export function percentual(valor) {
  if (valor === null || valor === undefined || valor === '') return '—';
  const texto = String(valor);
  const [inteiro, decimais = ''] = texto.split('.');
  return `${Number(inteiro).toLocaleString('pt-BR')}${decimais ? ',' + decimais : ''}%`;
}

/**
 * Converte a digitação brasileira ("1.234,56") no formato decimal do contrato ("1234.56").
 * Não arredonda nem valida: a validação é da API oficial.
 */
export function decimalParaApi(texto) {
  const v = String(texto ?? '').trim().replace(/\s|R\$/g, '');
  if (!v) return '';
  return v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v;
}

/** Converte "1234.56" (contrato) para "1.234,56" na edição. */
export function decimalParaTela(texto) {
  if (texto === null || texto === undefined || texto === '') return '';
  const [i, d] = String(texto).split('.');
  return Number(i).toLocaleString('pt-BR') + (d !== undefined ? ',' + d : '');
}

export function dataBR(iso) {
  if (!iso) return '—';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

export function esc(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function baixarArquivo(nome, conteudo, tipo = 'application/json') {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nome });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

// Rótulos legíveis para os códigos da API (o código original continua visível ao lado).
export const ROTULOS = {
  regime: {
    SN_PLENO: 'IBS e CBS pelo Simples Nacional',
    SN_SUBLIMITE: 'Excesso de sublimite: CBS pelo Simples, IBS fora',
    PENDENTE: 'Opção pelo Simples pendente',
    PENDENTE_SUBLIMITE: 'Opção pendente, com excesso de sublimite',
    SOMENTE_RECEITA: 'IBS e CBS pelo regime regular (só a receita é informada)',
  },
  estado: {
    CALCULADO: 'Calculado',
    NAO_CALCULADO: 'Não calculado',
    NAO_IMPLEMENTADO: 'Não implementado',
    INCONSISTENCIA_ENTRADA: 'Erro na entrada',
    FALHA_TECNICA: 'Falha técnica',
  },
  tipoAliquota: {
    SEM_ALIQUOTA: 'sem alíquota',
    PAR_UNICO: 'par único do anexo',
    SEM_REDISTRIBUICAO: 'par sem redistribuição do ISS',
    COM_REDISTRIBUICAO: 'par com redistribuição do ISS',
  },
  regra: {
    DOCUMENTO: 'definida pelo documento fiscal',
    ATIVIDADE_NAO_TRIBUTADA: 'atividade não tributada',
    ANEXO_SEM_ISS: 'anexo sem ISS',
    ISS_FORA_DO_SIMPLES: 'ISS apurado fora do Simples',
    ATIVIDADE_SEM_ISS: 'atividade sem ISS',
    ISS_NAO_INCIDE: 'ISS não incide',
    ISENCAO_MUNICIPAL: 'isenção municipal',
    ISS_RETIDO: 'ISS retido',
    PADRAO: 'regra padrão',
  },
  campo: {
    id: 'Identificação', versao: 'Versão', data: 'Data do fato gerador', tpDoc: 'Documento fiscal',
    CRT: 'Regime do emitente (CRT)', tpRegimeIBSCBS: 'Regime do IBS e da CBS', tpEnteGov: 'Compra governamental',
    opSimpNac: 'Situação no Simples', regApIBSCBSSN: 'Apuração do IBS e da CBS', regApTribSN: 'Apuração dos federais e ISS',
    aliquotasEfetivas: 'Alíquotas efetivas', fatorR: 'Fator “r”', impedimentoSublimite: 'Impedimento por sublimite',
    pCBSSN: 'CBS %', pIBSSN: 'IBS %', semRedistribuicaoISS: 'sem redistribuição do ISS',
    itens: 'Itens', numero: 'Número', cAtivSN: 'Atividade', cClassTrib: 'cClassTrib', ncm: 'NCM', nbs: 'NBS',
    baseCalculo: 'Base de cálculo', valorImpostoSeletivo: 'Imposto Seletivo', tribISSQN: 'Tributação do ISSQN',
    tpRetISSQN: 'Retenção do ISSQN', tpBM: 'Benefício municipal',
  },
};

/** "#/itens/0/baseCalculo" → "Item 1 › Base de cálculo" */
export function ponteiroLegivel(ponteiro) {
  if (!ponteiro) return '';
  const partes = ponteiro.replace(/^#\/?/, '').split('/').filter(Boolean);
  const out = [];
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i];
    if (p === 'itens' && /^\d+$/.test(partes[i + 1] ?? '')) { out.push(`Item ${Number(partes[++i]) + 1}`); continue; }
    if (/^anexo/.test(p)) { out.push(`Anexo ${p.replace('anexo', '')}`); continue; }
    out.push(ROTULOS.campo[p] ?? p);
  }
  return out.join(' › ');
}
