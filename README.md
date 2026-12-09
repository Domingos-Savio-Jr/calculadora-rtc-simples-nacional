# SimplesRTC: CBS e IBS do Simples Nacional para contadores

Interface web para calcular a **CBS** e o **IBS** (Reforma Tributária do Consumo, LC 214/2025) em operações de empresas do **Simples Nacional**. O cálculo é feito pela **Calculadora de Tributos oficial da Receita Federal**.

Este repositório é um fork de [ReceitaFederal/calculadora-rtc-simples-nacional](https://github.com/ReceitaFederal/calculadora-rtc-simples-nacional). A API oficial (Java/Spring Boot) continua intacta. O que o fork acrescenta é um site para o contador usar no dia a dia, sem montar JSON nem abrir o Swagger.

> Projeto desenvolvido como desafio de portfólio da [DIO](https://www.dio.me/).

![Tela de cálculo do SimplesRTC](docs/img/calcular.png)

## Princípio: o cálculo é 100% oficial

O site **não refaz nenhuma conta**. Ele:

1. monta a requisição no contrato da API oficial (`POST /calculadora/observabilidade/simples-nacional/nao-assistido`);
2. envia para a calculadora da Receita;
3. exibe a resposta como veio: base de cálculo, alíquota aplicada, valores de CBS e IBS, valores pendentes/suspensos, memória de cálculo e erros de validação (`VSN-xxx`).

A única transformação feita no navegador é converter a digitação brasileira (`1.234,56`) para o formato decimal do contrato (`1234.56`). Arredondamento, validação e regras ficam com a API oficial.

## Funcionalidades

| Aba | O que faz | Fonte dos dados |
|---|---|---|
| **Calcular** | Formulário em 3 etapas (operação, alíquotas efetivas do PGDAS-D, itens). Mostra o total dividido entre CBS e IBS, o detalhe por item, a regra de alíquota aplicada e a memória de cálculo. Permite copiar o resumo, baixar o JSON e imprimir. | API oficial |
| **Atividades** | Códigos `cAtivSN` vigentes na data, com anexo, fator "r" e documentos fiscais aceitos. | API oficial |
| **Classificações** | Busca de `cClassTrib` por código ou descrição, com CST, NCM/NBS exigido e tipo de receita bruta (`tpRBSN`). | Banco oficial |
| **Códigos de erro** | Significado de cada código `VSN-xxx`. | API oficial |
| **Histórico** | Últimos 50 cálculos salvos no navegador, para reabrir ou conferir. | Local (navegador) |
| **Configurações** | Endereço da API e status da conexão (versão da calculadora e do banco). | API oficial |

Documentos atendidos: NF-e, NFC-e, CT-e, CT-e OS, BP-e, BP-e TM e NFCom (família **CRT**), além da **NFS-e**, cada um com seus próprios campos de regime.

## Como rodar

### Opção 1: Docker Compose (recomendada)

Requer Docker. O build gera o banco SQLite oficial com os scripts Flyway publicados pela Receita.

```bash
git clone https://github.com/Domingos-Savio-Jr/calculadora-rtc-simples-nacional.git
cd calculadora-rtc-simples-nacional
docker compose up --build
```

- Site: <http://localhost:8080>
- API oficial: <http://localhost:8082/api> (Swagger em `/api/swagger-ui.html`)

### Opção 2: sem Docker

Requer Java 25 e Python 3.

```bash
# 1. Banco oficial (scripts do repositório calculadora-rtc-regime-regular)
git clone --depth 1 https://github.com/ReceitaFederal/calculadora-rtc-regime-regular.git /tmp/regime-regular
cp -r /tmp/regime-regular/flyway .
mkdir -p calculadora/db
./mvnw flyway:migrate -Dflyway.configFiles=./flyway/flyway-pro.conf --batch-mode

# 2. API oficial (porta 8082)
./mvnw clean package -DskipTests
java -Dspring.profiles.active=offline -jar target/api-simples-nacional.jar

# 3. Site (porta 4200, já liberada no CORS padrão da API)
cd web && python3 -m http.server 4200
```

Acesse <http://localhost:4200>.

### Atualizar o catálogo de classificações

Quando a Receita publicar uma nova versão do banco, regenere o catálogo usado nas listas de seleção (com a API rodando):

```bash
python3 scripts/gerar-catalogo.py
```

O script lê o banco em modo somente leitura e aplica o mesmo filtro do repositório oficial (`ClassificacaoTributariaSimplesRepository`: só o grupo da CBS).

## Estrutura do que foi adicionado

```
web/
  index.html            abas e formulário
  css/estilo.css        identidade visual (CBS em azul, IBS em âmbar)
  js/api.js             cliente da API oficial
  js/calcular.js        monta a requisição e exibe a resposta
  js/consultas.js       atividades, classificações, erros, configurações
  js/historico.js       histórico local
  data/catalogo.json    gerado do banco oficial
  nginx.conf            proxy /api → API (Docker Compose)
scripts/gerar-catalogo.py
Dockerfile              API oficial + banco gerado no build
docker-compose.yml      API + site
.github/workflows/pages.yml   publica web/ no GitHub Pages
```

O código Java da Receita não foi alterado.

## Limites (herdados da calculadora oficial)

- O cálculo no Simples Nacional vale para fatos geradores a partir de **01/01/2027**.
- A calculadora **não substitui o PGDAS-D**: as alíquotas efetivas de CBS e IBS do período, que dependem da receita bruta dos últimos 12 meses (RBT12), precisam ser copiadas dele.
- Veja o [ROADMAP](ROADMAP.md) oficial para as próximas entregas da Receita.

## Próximos passos

- [ ] Hospedar a API para uso sem instalação (com autenticação e controle de acesso).
- [ ] Cadastro de clientes do escritório com a linha de alíquotas de cada mês.
- [ ] Importação de XML de NF-e/NFS-e para preencher os itens.
- [ ] Testes com contadores e ajuste de usabilidade.

## Créditos e licença

- Calculadora, regras e banco de dados: **Receita Federal do Brasil / Serpro**, licença MIT. A documentação original está em [docs/README-receita.md](docs/README-receita.md).
- Interface web (pasta `web/`, `scripts/`, Docker): Domingos Sávio da Silva Júnior, também sob licença MIT.

Os resultados vêm da calculadora oficial, mas este projeto não é um produto da Receita Federal. Confira sempre com a legislação vigente e com o PGDAS-D.
