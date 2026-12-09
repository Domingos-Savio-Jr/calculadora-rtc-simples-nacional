// Catálogo extraído do banco oficial da Receita (scripts/gerar-catalogo.py).
// Usado só para listas de seleção e buscas; nenhum cálculo depende dele.

let promessa;

export function carregarCatalogo() {
  promessa ??= fetch('data/catalogo.json')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .catch(() => ({ documentos: [], classificacoes: [], tiposReceitaBruta: [], erros: [] }));
  return promessa;
}

export function vigente(registro, data) {
  if (!data) return true;
  const ini = registro.inicioVigencia ?? '0000-01-01';
  const fim = registro.fimVigencia ?? '9999-12-31';
  return ini <= data && data <= fim;
}

/** Descrição do tipo de receita bruta no vocabulário do documento (NFS-e tem tabela própria). */
export function descricaoTipoReceita(catalogo, tpRBSN, vocabulario) {
  const lista = catalogo.tiposReceitaBruta.filter((t) => t.tpRBSN === tpRBSN);
  return (lista.find((t) => t.vocabulario === vocabulario) ?? lista.find((t) => !t.vocabulario))?.descricao ?? '';
}
