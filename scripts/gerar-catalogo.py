#!/usr/bin/env python3
"""
Gera web/data/catalogo.json a partir do banco OFICIAL da Receita Federal
(calculadora/db/calculadora-pro.db, aberto em modo somente leitura) e da API
oficial em execução (descrições dos códigos de erro VSN).

O catálogo serve APENAS para alimentar listas de seleção e buscas da interface.
Nenhum valor de tributo é calculado a partir dele: todo cálculo é feito pela API.

Uso (na raiz do projeto, com a API rodando em modo offline):
    python3 scripts/gerar-catalogo.py [--db calculadora/db/calculadora-pro.db]
                                      [--api http://localhost:8082/api]
"""
import argparse
import json
import re
import sqlite3
import sys
import urllib.request
from datetime import date
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent


def ler_banco(caminho_db: Path) -> dict:
    con = sqlite3.connect(f"file:{caminho_db}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row

    versao = con.execute(
        "SELECT version, description, installed_on FROM flyway_schema_history "
        "WHERE success = 1 ORDER BY installed_rank DESC LIMIT 1"
    ).fetchone()

    documentos = [
        {
            "tpDoc": str(r["TPDF_TIPO"]),
            "sigla": r["TPDF_SIGLA"],
            "descricao": r["TPDF_DESCRICAO"],
            "vocabulario": r["TDCS_VOCABULARIO_REGIME"],
            "maximoItens": r["TDCS_MAXIMO_ITENS"],
            "admiteIS": bool(r["TDCS_IN_ADMITE_IS"]),
            "inicioVigencia": r["TDCS_INICIO_VIGENCIA"],
            "fimVigencia": r["TDCS_FIM_VIGENCIA"],
        }
        for r in con.execute(
            "SELECT d.TPDF_TIPO, d.TPDF_SIGLA, d.TPDF_DESCRICAO, c.TDCS_VOCABULARIO_REGIME, "
            "c.TDCS_MAXIMO_ITENS, c.TDCS_IN_ADMITE_IS, c.TDCS_INICIO_VIGENCIA, c.TDCS_FIM_VIGENCIA "
            "FROM TIPO_DFE_CALCULO_SIMPLES_NACIONAL c JOIN TIPO_DFE d ON d.TPDF_ID = c.TDCS_TPDF_ID "
            "ORDER BY CAST(d.TPDF_TIPO AS INTEGER)"
        )
    ]

    tipos_receita = [
        {
            "tpRBSN": r["TRBS_CD"],
            "descricao": r["TRBS_DESCRICAO"],
            "vocabulario": r["TRBS_VOCABULARIO_REGIME"],
            "inicioVigencia": r["TRBS_INICIO_VIGENCIA"],
            "fimVigencia": r["TRBS_FIM_VIGENCIA"],
        }
        for r in con.execute(
            "SELECT * FROM TIPO_RECEITA_BRUTA_SIMPLES_NACIONAL ORDER BY TRBS_CD, TRBS_VOCABULARIO_REGIME"
        )
    ]

    docs_por_classificacao: dict[int, list[str]] = {}
    for r in con.execute(
        "SELECT t.TDCL_CLTR_ID, d.TPDF_TIPO FROM TIPO_DFE_CLASSIFICACAO t "
        "JOIN TIPO_DFE d ON d.TPDF_ID = t.TDCL_TPDF_ID WHERE t.TDCL_FIM_VIGENCIA IS NULL"
    ):
        docs_por_classificacao.setdefault(r["TDCL_CLTR_ID"], []).append(str(r["TPDF_TIPO"]))

    classificacoes = [
        {
            "cClassTrib": r["CLTR_CD"],
            "descricao": r["CLTR_DESCRICAO"],
            "cst": r["SITR_CD"],
            "cstDescricao": r["SITR_DESCRICAO"],
            "nomenclatura": r["CLTR_NOMENCLATURA"],
            "tpRBSN": r["CLTR_TPRBSN"],
            "documentos": sorted(docs_por_classificacao.get(r["CLTR_ID"], []), key=int),
            "inicioVigencia": r["CLTR_INICIO_VIGENCIA"],
            "fimVigencia": r["CLTR_FIM_VIGENCIA"],
        }
        for r in con.execute(
            "SELECT c.*, s.SITR_CD, s.SITR_DESCRICAO FROM CLASSIFICACAO_TRIBUTARIA c "
            "LEFT JOIN SITUACAO_TRIBUTARIA s ON s.SITR_ID = c.CLTR_SITR_ID "
            # Mesmo filtro do ClassificacaoTributariaSimplesRepository oficial: só o grupo da CBS (tributo 2),
            # o que exclui as classificações do Imposto Seletivo que reutilizam os mesmos códigos.
            "WHERE c.CLTR_SITR_ID IN (SELECT TRST_SITR_ID FROM TRIBUTO_SITUACAO_TRIBUTARIA WHERE TRST_TBTO_ID = 2) "
            "ORDER BY c.CLTR_CD, c.CLTR_INICIO_VIGENCIA DESC"
        )
    ]
    con.close()
    return {
        "versaoBanco": dict(versao) if versao else None,
        "documentos": documentos,
        "tiposReceitaBruta": tipos_receita,
        "classificacoes": classificacoes,
    }


def ler_erros(api: str) -> list[dict]:
    fonte = RAIZ / "src/main/java/br/gov/serpro/rtc/api/simplesnacional/exceptionhandler/enumeration/CodigoValidacaoSimples.java"
    codigos = sorted(set(re.findall(r"VSN-\d{3}", fonte.read_text(encoding="utf-8"))))
    erros = []
    for codigo in codigos:
        url = f"{api}/calculadora/observabilidade/simples-nacional/erros?codigo={codigo}"
        try:
            with urllib.request.urlopen(url, timeout=10) as resp:
                erros.append(json.load(resp))
        except Exception as exc:  # código sem descrição publicada pela API
            print(f"  aviso: {codigo} não retornado pela API ({exc})", file=sys.stderr)
    return erros


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--db", default=str(RAIZ / "calculadora/db/calculadora-pro.db"))
    parser.add_argument("--api", default="http://localhost:8082/api")
    parser.add_argument("--saida", default=str(RAIZ / "web/data/catalogo.json"))
    args = parser.parse_args()

    catalogo = {"geradoEm": date.today().isoformat(), "fonte": "Banco e API oficiais da Receita Federal"}
    catalogo.update(ler_banco(Path(args.db)))
    catalogo["erros"] = ler_erros(args.api.rstrip("/"))

    saida = Path(args.saida)
    saida.parent.mkdir(parents=True, exist_ok=True)
    saida.write_text(json.dumps(catalogo, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Catálogo gravado em {saida}: {len(catalogo['classificacoes'])} classificações, "
          f"{len(catalogo['documentos'])} documentos, {len(catalogo['erros'])} códigos de erro.")


if __name__ == "__main__":
    main()
