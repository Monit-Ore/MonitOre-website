# Dashboard Preditiva de Processos (Isaac)

Este documento descreve o funcionamento da página `public/dashboard-processos.html`, desde a chegada da telemetria até os gráficos, previsões e tabela de processos.

## Objetivo e escopo

A dashboard mostra a situação do PC Industrial associado a uma torre e estima a evolução de **CPU, RAM e ocupação de disco** para um horizonte de 2, 6 ou 24 horas. Ela também apresenta informações sobre processos ativos.

Importante: a quantidade de processos não recebe uma previsão futura. O gráfico de processos ativos mostra o histórico de contagens; a tendência na tabela compara períodos anteriores. As previsões de saturação são calculadas para CPU, RAM e disco.

## Visão do fluxo de dados

```mermaid
sequenceDiagram
    autonumber
    participant IPC as PC Industrial
    participant Bronze as S3 / bronze
    participant Limpeza as Lambda de limpeza
    participant Prata as S3 / prata
    participant Tratamento as Lambda de tratamento
    participant MySQL as MySQL
    participant Ouro as S3 / ouro
    participant Navegador as Dashboard no navegador
    participant API as Node.js / Express

    IPC->>Bronze: Envia CSVs de hardware e processos
    Bronze-->>Limpeza: ObjectCreated em bronze/
    Limpeza->>Bronze: Lê captura bruta
    Limpeza->>Prata: Valida e grava CSV limpo
    Prata-->>Tratamento: ObjectCreated em prata/
    Tratamento->>Prata: Lê os CSVs Silver
    Tratamento->>MySQL: Consulta PCs, torres e limites
    MySQL-->>Tratamento: Hostnames e configurações
    Tratamento->>Ouro: Grava JSON por hostname

    Navegador->>API: GET /torres/listarTorres
    API->>MySQL: Lista torres permitidas
    MySQL-->>API: Torres e mineradoras
    API-->>Navegador: Opções para o seletor

    Navegador->>API: GET /preditiva/:idTorre
    API->>MySQL: Busca PC vinculado, permissão e limites
    MySQL-->>API: Dados cadastrais e limites
    API->>Ouro: Lê ouro/<HOSTNAME>/ultimas-24h.json
    Ouro-->>API: Histórico Gold de hardware e processos
    API->>API: Normaliza, agrega e calcula projeções
    API-->>Navegador: KPIs, séries, alertas e grupos de processos
    Navegador->>Navegador: Renderiza cartões, gráficos e tabela
```

As notificações do S3 precisam encaminhar objetos `bronze/` para a Lambda de limpeza e objetos `prata/` para a Lambda de tratamento. A dashboard não executa essas etapas: ela lê os arquivos Gold que o tratamento já publicou.

## Como a previsão é calculada

1. A API identifica a torre selecionada, encontra o PC Industrial associado e verifica a permissão do usuário.
2. O backend lê o JSON Gold do hostname desse PC e usa a janela histórica selecionada.
3. As leituras são agrupadas em buckets temporais. O tamanho depende do histórico:

   | Histórico | Tamanho de cada bucket |
   | --- | ---: |
   | 24 horas | 10 minutos |
   | 12 horas | 5 minutos |
   | 6 horas | 2 minutos |

4. Para CPU, RAM e disco, o serviço ajusta uma regressão linear sobre a parte mais recente da série: pelo menos 12 pontos, ou 25% da série quando isso for maior.
5. O modelo projeta pontos futuros na resolução do bucket, limita os percentuais ao intervalo de 0% a 100% e calcula uma faixa exibida como intervalo de previsão de 95%, baseada na dispersão dos resíduos do ajuste.
6. A API compara as projeções com os limites de atenção e críticos configurados para o PC e calcula se algum limite será cruzado dentro do horizonte.

### O que significa o mínimo de 12 pontos

O mínimo é de **12 buckets de histórico da torre selecionada**, não 12 torres. Ele é necessário para o ajuste da regressão. Por exemplo, com buckets de 10 minutos, 12 buckets correspondem a cerca de duas horas de amostras se não houver lacunas.

O horizonte futuro (2h, 6h ou 24h) não aumenta esse mínimo. Se uma série não tiver pontos suficientes, a dashboard mantém os valores atuais e informa que a projeção está indisponível. O resultado é uma estimativa baseada na tendência recente, não uma garantia de comportamento futuro.

Os limites de alerta vêm do MySQL. Se não houver limites cadastrados, o backend usa estes padrões:

| Recurso | Atenção | Crítico |
| --- | ---: | ---: |
| CPU | 80% | 90% |
| RAM | 80% | 90% |
| Disco | 75% | 90% |

## O que aparece na página

### Seleção da torre e identificação dos dados

- O seletor lista as torres disponíveis para o usuário e mostra a mineradora.
- A torre escolhida é mantida em `sessionStorage` durante a navegação.
- O cabeçalho mostra a torre, o hostname do PC Industrial e o horário da última telemetria.
- O selo “Camada Gold (JSON)” identifica a fonte usada pela API.

### Filtros e atualização

- **Histórico analisado:** 24h, 12h ou 6h. Controla os KPIs de histórico e os buckets usados no gráfico e na contagem de processos.
- **Horizonte de projeção:** 2h, 6h ou 24h. Controla até onde CPU, RAM e disco são projetados.
- **Atualizar:** solicita novamente os dados da torre selecionada.
- **Atualização automática:** ocorre a cada 30 segundos enquanto a aba está visível; ao retornar para a aba, os dados também são recarregados.
- **Configurar limites:** abre a tela de alteração da torre selecionada.

Alterar o recurso nas abas CPU/RAM/Disco apenas troca a série exibida: não faz outra chamada à API. Alterar a torre, o histórico ou o horizonte solicita novos dados.

### Indicadores atuais

Os cartões mostram processos ativos e CPU, RAM e ocupação de disco do PC completo. Para CPU, RAM e disco, são exibidos valor atual, média, pico, limite e classificação operacional. O cartão de processos mostra a quantidade informada pela telemetria de hardware, além de média, pico e variação na janela.

Os números de processos do cartão vêm do total de hardware. A tabela abaixo vem das leituras individuais de processos agrupadas; por isso, os totais podem não coincidir exatamente.

### Cartões de saturação e gráfico principal

- Os cartões de saturação classificam cada recurso como estável, atenção ou crítico e mostram um horário estimado de cruzamento quando aplicável.
- “Excedido” indica que o limite já foi alcançado na medição atual.
- O gráfico principal compara a série observada e a projetada, marca o ponto “Agora”, mostra o limite de atenção e exibe a faixa de previsão.
- Os alertas inferiores aparecem quando CPU, RAM ou disco têm atenção ou saturação crítica prevista. O botão **Investigar** seleciona o recurso correspondente no gráfico.

### Gráfico e tabela de processos

- O gráfico **Processos ativos** usa as contagens históricas de `qtdProcessos` da telemetria de hardware. Ele não extrapola essa quantidade para o futuro.
- A tabela agrupa as leituras mais recentes de processos em quatro grupos: MySQL, Java, Containers Docker e Demais processos.
- As colunas incluem instâncias, CPU, RAM, I/O de disco (quando fornecido pela captura), tendência e ação de análise.
- A tendência compara o consumo médio de CPU entre as duas metades das rodadas disponíveis: variação acima de 10% é crescimento; abaixo de -10% é queda; caso contrário, é estável. É uma comparação histórica, não uma previsão.
- A busca da tabela filtra por nome ou descrição. O seletor de ordenação organiza por CPU, RAM ou I/O de disco.
- **Analisar** preenche a busca com o grupo escolhido.
- A contagem total de instâncias no subtítulo representa o PC completo e não deve diminuir quando a tabela é filtrada.

O pacote de tratamento unificado atualmente mantém por padrão até 24 horas de hardware e até 6 horas de processos, com amostragem de processos a cada aproximadamente 5 minutos. Esses parâmetros podem ser configurados no tratamento.

## Contrato de dados Gold

O backend busca, por padrão, o objeto:

```text
s3://<GOLD_S3_BUCKET>/ouro/<HOSTNAME>/ultimas-24h.json
```

O hostname é normalizado para maiúsculas. A estrutura esperada é semelhante a:

```json
{
  "schemaVersion": 1,
  "origem": "EC2-ETL",
  "geradoEm": "2026-01-01T12:00:00.000Z",
  "hostname": "PC-INDUSTRIAL-01",
  "intervaloSegundos": 60,
  "hardware": [
    {
      "rodada": 1,
      "hostname": "PC-INDUSTRIAL-01",
      "dataHora": "2026-01-01T11:59:00.000Z",
      "cpuTotalPct": 35.2,
      "ramTotalPct": 61.4,
      "ramTotalMb": 8192,
      "discoTotalPct": 48.0,
      "qtdProcessos": 142
    }
  ],
  "processos": [
    {
      "rodada": 1,
      "hostname": "PC-INDUSTRIAL-01",
      "dataHora": "2026-01-01T11:59:00.000Z",
      "pid": 1234,
      "processo": "java",
      "procCpuGlobalPct": 18.5,
      "procRamMb": 1024,
      "procDiscoIoMbs": 1.2
    }
  ]
}
```

`hardware` é necessário para carregar a dashboard e calcular as previsões. `processos` pode estar vazio; nesse caso, a tabela não terá grupos para mostrar. Os valores de processo para I/O de disco são opcionais.

## Configuração da aplicação web

Em produção, a fonte padrão é S3. As variáveis usadas pelo backend são:

| Variável | Uso |
| --- | --- |
| `PREDITIVA_FONTE` | Define `s3` ou `local`. Sem valor, produção usa S3 e desenvolvimento usa arquivos locais. |
| `GOLD_S3_BUCKET` | Bucket onde o JSON Gold está publicado. Obrigatória no modo S3. |
| `GOLD_S3_PREFIXO` | Prefixo das chaves Gold; padrão `ouro/`. |
| `AWS_REGION` | Região AWS; padrão `us-east-1`. |
| `PREDITIVA_PASTA_GOLD` | Diretório local opcional; padrão `data/gold`. O arquivo local segue `<HOSTNAME>/ultimas-24h.json`. |

O servidor Node precisa de credencial/perfil ou IAM Role com permissão de leitura (`s3:GetObject`) no prefixo Gold. Também precisa de acesso ao MySQL para torres, permissões e limites.

O modelo mantém cache por hostname por 30 segundos e rejeita objetos maiores que 25 MiB. A atualização visual a cada 30 segundos não garante dados novos se o tratamento ainda não publicou uma nova captura.

## API utilizada pela página

1. `GET /torres/listarTorres?fkEmpresa=<id>&idUsuario=<id>` carrega as torres que o usuário pode selecionar.
2. `GET /preditiva/:idTorre?historico=24h&horizonte=6h&idUsuario=<id>` carrega os dados da torre, agrega as séries, calcula alertas e projeções e retorna os grupos de processos.

Valores aceitos:

- `historico`: `24h`, `12h` ou `6h`.
- `horizonte`: `2h`, `6h` ou `24h`.

O servidor valida o identificador da torre, o usuário, os parâmetros e a permissão de acesso à torre.

## Estados e erros

- **Carregando:** a página está consultando a API.
- **Sem dados / aguardando Gold:** não há JSON Gold ou não há leituras de hardware.
- **Projeção indisponível:** a série não atingiu o mínimo de 12 buckets.
- **403:** o usuário não tem permissão para a torre.
- **404:** torre ou PC Industrial associado não encontrado.
- **503:** a fonte Gold/S3 está indisponível.
- **Outros erros:** a página apresenta uma mensagem e permite tentar novamente quando aplicável.

O backend ainda calcula se a telemetria está atualizada para determinar o estado online da torre. A página mostra o horário da última leitura, mas não exibe mais o banner visual de “telemetria defasada”.

## Arquivos relacionados

- Página e marcação: [`public/dashboard-processos.html`](../public/dashboard-processos.html)
- Comportamento e renderização: [`public/js/dashboard-isaac.js`](../public/js/dashboard-isaac.js)
- Estilos: [`public/css/dashboard-isaac.css`](../public/css/dashboard-isaac.css)
- Rota: [`src/routes/preditiva-isaac.js`](../src/routes/preditiva-isaac.js)
- Controller: [`src/controllers/preditivaController-isaac.js`](../src/controllers/preditivaController-isaac.js)
- Leitura, validação e cache Gold: [`src/models/preditivaMetricasModel-isaac.js`](../src/models/preditivaMetricasModel-isaac.js)
- Agregação de hardware e processos: [`src/services/agregacaoService-isaac.js`](../src/services/agregacaoService-isaac.js)
- Regressão, faixa de previsão e cruzamentos: [`src/services/previsaoService-isaac.js`](../src/services/previsaoService-isaac.js)

## Observação de interface

O campo superior “Processos críticos” está presente no HTML, mas não está conectado ao JavaScript desta dashboard. A busca funcional é a da tabela “Investigue os processos”, abaixo do gráfico.
