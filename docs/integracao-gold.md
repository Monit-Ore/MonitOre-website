# Integração da camada Gold

Fluxo: tratamento.py → JSONs da Gold → backend Node → GET /dashboard/capacidade → Panorama Operacional.
Não há billing. O tratamento continua responsável por médias, variação em pontos percentuais,
status, crescimento, pressão, prioridade e previsões. O navegador apenas apresenta esses resultados.

## Configuração

Instale as dependências com `npm install`. Acrescente as variáveis de
`config/gold.env.example` ao `.env.dev`, que é carregado pela configuração atual de `app.js`.
Não substitua as configurações existentes do MySQL e da sessão.

Para S3, configure `GOLD_FONTE=s3`, `AWS_REGION` com a região real do bucket,
`GOLD_S3_BUCKET=monitore2026` e `GOLD_S3_PREFIXO=ouro/`.
O prefixo não deve conter o nome do bucket nem `s3://`.

O bucket precisa conter os dois arquivos completos gerados na mesma execução do tratamento:

- `PANORAMA_TORRES.json`
- `PANORAMA_ANALISE_COMPONENTES.json`

Os arquivos ficam em `s3://monitore2026/ouro/`. O backend usa o SDK oficial da AWS e as credenciais
do ambiente (perfil AWS, role da instância ou variáveis de ambiente). O bucket pode continuar
privado. A identidade do backend precisa de `s3:GetObject` apenas para esses objetos.
Não é necessário acesso público, CORS no bucket, `ListBucket` ou permissão de escrita para a dashboard.

Exemplo de política de leitura para o prefixo oficial:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": "s3:GetObject",
    "Resource": [
      "arn:aws:s3:::monitore2026/ouro/PANORAMA_TORRES.json",
      "arn:aws:s3:::monitore2026/ouro/PANORAMA_ANALISE_COMPONENTES.json"
    ]
  }]
}
```

Objetos criptografados com chave KMS própria
também exigem permissão de descriptografia nessa chave.

Para testar com os arquivos locais, configure:

```dotenv
GOLD_FONTE=local
GOLD_PASTA_LOCAL=D:/FACULDADE/PI/MonitOre-python/ouro
GOLD_FUSO=-03:00
```

Reinicie o Node após mudar as variáveis. Entre no site e abra o Panorama Operacional.
Cada atualização da página consulta os dois arquivos novamente; não há polling automático.
O tratamento fornecido grava os arquivos locais: esta integração apenas lê o S3 e não os publica.
O envio ao bucket deve fazer parte da execução do pipeline ou ser feito manualmente.

## Contrato e acesso

As duas entradas são arrays JSON tipados, com números, booleanos e `null`, conforme o
`tratamento.py` fornecido. O backend cruza `ID_TORRE`, `ID_PC` e `COMPONENTE` com os cadastros
autorizados no MySQL. Nomes dos componentes cadastrados são normalizados para CPU, RAM e DISCO.
Nomes de torres e PCs exibidos vêm do cadastro autorizado. Torres com monitoramento desativado
não recebem leituras da Gold. Em torres com vários PCs, cada recurso mantém a identificação do PC;
os indicadores contam torres únicas e usam a situação mais grave dos resumos dos PCs cadastrados.

`VARIACAO_PP` é exibida diretamente: média da semana atual menos média das quatro semanas anteriores.
`null` aparece como `—`, sem inventar histórico. `EXIBIR_TABELA` e `PRIORIDADE` controlam a tabela;
os filtros incluem crescimento preocupante e pressão. Datas sem offset são interpretadas
com `GOLD_FUSO` e retornadas à página em ISO com fuso explícito.

Sem sessão, a API responde 401; sem torres autorizadas, retorna lista vazia sem consultar a Gold.
Arquivo ausente, JSON inválido ou falha no S3 responde 503 com mensagem de indisponibilidade.
Não há fallback automático para arquivos locais ou dados simulados.

Publique os arquivos da mesma execução juntos antes de atualizar a página. Como o formato atual
não inclui um identificador de execução, ainda não é possível garantir que dois objetos baixados
durante uma publicação simultânea pertençam à mesma execução. Para atualização contínua, a evolução
indicada é publicar em uma pasta por execução e trocar um manifesto após concluir os dois uploads.

## Guia de estudo da Panorama Operacional

Tela considerada: `public/dashboard_capacidade_tendencias.html`, com o título
**Panorama Operacional**. Este guia descreve o código disponível neste repositório.

### Como os dados chegam à tela

1. `app.js` recebe `GET /dashboard/capacidade` e encaminha à rota da capacidade.
2. O controller verifica a sessão e pede ao model as torres autorizadas no MySQL.
3. O serviço Gold lê os dois JSONs e cruza torre, PC e componente com o cadastro.
4. O JavaScript da página recebe o JSON da API, conta as torres dos cartões e monta a tabela.
5. O filtro de situação altera as linhas da tabela. O botão de KPIs altera a visibilidade dos cartões.

### De onde vem cada valor

| Valor na tela | Como é obtido | Exemplo para lembrar |
| --- | --- | --- |
| Torres críticas | Quantidade de torres cujo `situacao` é `critico` | Três torres críticas = 3, mesmo com vários componentes críticos em cada uma |
| Torres em atenção | Quantidade de torres cujo `situacao` é `atencao` | Uma torre crítica não entra nesta contagem |
| Torres com previsão de alerta | Quantidade de torres com `atencaoPrevista` OU `criticoPrevisto` | Uma torre com as duas previsões conta só uma vez neste cartão |
| Consumo na última leitura | Campo `ULTIMO_CONSUMO_PCT` da Gold | 72,5 chega na escala percentual e aparece como 72,5% |
| Limite de atenção | `LIMITE_ATENCAO_PCT` da Gold; se ausente/nulo, limite do cadastro MySQL | 75 aparece como 75% |
| Limite crítico | `LIMITE_CRITICO_PCT` da Gold; se ausente/nulo, limite do cadastro MySQL | 90 aparece como 90% |
| Alta ou queda do consumo | `VARIACAO_PP`: média da semana atual menos média das quatro semanas anteriores | 70% - 60% = +10 p.p.; 55% - 60% = -5 p.p. |
| Situação atual do componente | `STATUS_ATUAL`, recebido da Gold | O site converte `ATENCAO` em `atencao` para escolher o rótulo |
| Situação atual da torre | Pior situação dos resumos dos PCs cadastrados, nesta ordem: crítico, atenção, sem dados, normal | Um PC crítico torna crítica a torre; não há média de status |
| Previsão e prazo | Flags `PREVISAO_ATENCAO_15D` / `PREVISAO_CRITICO_15D` e campos `DIAS_EXIBICAO_*` | Flag verdadeira com prazo 4 mostra o alerta previsto em 4 dias |
| Crescimento preocupante | Flag `CRESCIMENTO_PREOCUPANTE` da Gold | O site mostra o rótulo quando recebe `true` |
| Sob pressão | Flag `SOB_PRESSAO` da Gold | O site mostra o rótulo quando recebe `true` |
| Última leitura da torre | Data mais recente entre seus componentes | Leituras às 10h e 11h resultam em 11h |
| Última atualização da dashboard | Data mais recente entre as últimas leituras das torres | É a hora do dado, não a hora em que a página foi aberta |

**Os três cartões não são grupos exclusivos:** uma torre em atenção agora pode também
ter previsão de atingir crítico. Por isso, somar os cartões não fornece o total de torres.
Sem dados, `—` indica indisponibilidade e não consumo zero.

A média aritmética é calculada somando os valores e dividindo pela quantidade:
`media = soma das leituras / quantidade de leituras`. Por exemplo, as leituras
60%, 70% e 80% têm média de 70%. A diferença em pontos percentuais é a subtração
das médias, sem dividir pela média anterior. Uma variação relativa usaria outra
conta: `(70 - 60) / 60 * 100 = aproximadamente 16,67%`; essa não é a medida da coluna em p.p.

O contrato documenta a comparação entre a semana atual e as quatro semanas anteriores.
O `tratamento.py` não está neste workspace: não é possível confirmar aqui quais
leituras entram em cada janela, se existem ponderações, como faltas são tratadas,
qual algoritmo calcula os dias previstos, nem os critérios exatos de crescimento,
pressão, dados suficientes, limites de status e prioridade. As contas e regras
exatas desses resultados precisam ser conferidas no tratamento que gera os JSONs.
Não se deve atribuir à previsão uma fórmula de regressão ou uma taxa sem verificar esse arquivo.

A tabela inclui somente componentes com `EXIBIR_TABELA = true` e ordena primeiro
por `PRIORIDADE` crescente, usando 99 quando ela não veio. Nos empates, considera
gravidade do evento, menor prazo, menor distância do limite e crescimento.
A distância usada para desempatar é `limite - consumo atual`: 90% - 85% = 5 p.p.
O filtro procura o evento escolhido entre os eventos de cada componente.

### Arquivos diretamente responsáveis pela dashboard

Todos os caminhos abaixo são relativos à raiz `MonitOre-website`.

| Arquivo | Responsabilidade |
| --- | --- |
| `public/dashboard_capacidade_tendencias.html` | Estrutura da página, cartões, filtro e colunas da tabela |
| `public/css/dashboard_capacidade_tendencias.css` | Aparência e adaptação da tela a diferentes larguras |
| `public/js/dashboard_capacidade_dados.js` | Horizonte de 15 dias e validação de leitura entre 0 e 100 |
| `public/js/dashboard_capacidade_tendencias.js` | Consulta à API, contagens, ordenação, cartões, tabela e eventos |
| `src/routes/dashboardCapacidade.js` | Rota GET `/capacidade`, dentro de `/dashboard` |
| `src/controllers/dashboardCapacidadeController.js` | Coordena sessão, cadastro, Gold e respostas de erro |
| `src/models/dashboardCapacidadeModel.js` | Consulta torres permitidas, PCs, componentes e limites no MySQL |
| `src/services/goldService_dashCapacidade.js` | Lê e valida os JSONs, cruza os cadastros e monta o panorama |

### Arquivos compartilhados e de apoio relacionados

- `app.js`: inicialização do servidor, sessão, proteção e registro da rota.
- `package.json` e `package-lock.json`: dependências e comandos do projeto.
- `public/css/global.css`: estilos e estrutura compartilhada.
- `public/css/dashboard-tokens.css`: cores, fontes e medidas compartilhadas.
- `public/js/global.js`: comportamento compartilhado do menu e da interface.
- `public/js/permissao.js`: consulta a sessão e controla acesso à página no navegador.
- `public/js/sidebar-menu.js`: gera os links do menu lateral.
- `src/middleware/autorizacao.js`: protege páginas e endpoints no servidor.
- `src/routes/usuarios.js`, `src/controllers/usuarioController.js` e
  `src/models/usuarioModel.js`: fluxo compartilhado de usuário/sessão.
- `src/database/config.js`: conexão e execução de consultas MySQL.
- `src/database/script-tabelas.sql`: definição das tabelas do banco.
- `config/gold.env.example`: exemplo das variáveis para leitura da Gold.
- `.env.dev` ou `.env`: configuração de execução selecionada no `app.js`, quando presente.
- `docs/integracao-gold.md`: integração, fórmulas confirmadas e este mapa de arquivos.
- `README.md`: instruções gerais do projeto.
- `public/imgs/LogoHeader.svg`, `public/imgs/logo-sidebar.svg`,
  `public/imgs/favicon.svg` e `public/imgs/side bar - monitore.png`: imagens usadas pela tela.

Os JSONs externos `PANORAMA_TORRES.json` e `PANORAMA_ANALISE_COMPONENTES.json`
são entradas essenciais, lidas do S3 ou da pasta local configurada. O produtor
`tratamento.py` é citado pela integração, mas não foi encontrado neste workspace.
Font Awesome e Google Fonts são recursos externos de ícones e fontes.
As outras dashboards do projeto não participam do fluxo específico desta tela.

### Material de apresentação já existente fora do site

- `../apresentacao/Fala Panorama Operacional.html`
- `../apresentacao/Fala Panorama Operacional.docx`
- `../apresentacao/apoio/`: imagens e scripts de apoio do roteiro; não são executados pela dashboard.

## Verificações da integração

O comando de testes mencionado originalmente nesta integração é
`node --test test/gold.test.js`, mas esse arquivo não está presente neste checkout.
O acesso real exige objetos, região e credenciais configurados.

Referência: [GetObject no SDK oficial da AWS](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/javascript_s3_code_examples.html).
