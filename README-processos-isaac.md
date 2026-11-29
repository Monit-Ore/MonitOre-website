# Dashboard de Processos Preditiva - Isaac

Este documento explica o estado atual e o funcionamento ponta a ponta da dashboard de processos em [public/dashboard-processos.html](public/dashboard-processos.html).

A tela chama-se **Dashboard Preditiva de Processos** e utiliza telemetria de CPU, RAM, disco e processos de um PC Industrial. Os dados passam por coleta, tratamento, armazenamento, agregação temporal, cálculo preditivo e renderização no navegador.

## Estado atual do projeto

### Implementado

- Seleção de torre e validação de acesso do usuário.
- Consulta da telemetria pela API `/preditiva/:idTorre`.
- Leitura da camada Gold local ou no Amazon S3.
- Cache em memória por hostname com validade de 30 segundos.
- Filtro de histórico de 24 h, 12 h ou 6 h.
- Horizonte de projeção de 2 h, 6 h ou 24 h.
- KPIs atuais de processos, CPU, RAM e disco.
- Média, pico e variação no período observado.
- Agrupamento dos processos em MySQL, Java, Docker e demais processos.
- Tendência dos grupos de processos.
- Regressão linear para CPU, RAM e disco.
- Faixa de incerteza de 95% na projeção.
- Detecção de telemetria defasada.
- Atualização manual e atualização automática a cada 30 segundos.
- Estados informativos para carregamento, ausência de dados, acesso negado e fonte indisponível.
- Fixtures locais com cenários de operação normal, pico, crítica, defasagem e ausência de dados.
- Configuração dos limites operacionais no cadastro/edição da torre.

### Parcial ou dependente de infraestrutura externa

- A captura real no PC Industrial depende do agente/coletor externo configurado na torre.
- A consolidação completa Bronze -> Prata -> Gold depende da ETL executada em EC2/S3.
- A leitura em produção depende de `S3_BUCKET_OURO`, credenciais AWS e da chave `ouro/<HOSTNAME>/ultimas-24h.json`.
- Os limites padrão são usados enquanto não houver limites cadastrados no MySQL:
  - CPU: atenção em 80% e crítico em 90%.
  - RAM: atenção em 80% e crítico em 90%.
  - Disco: atenção em 75% e crítico em 90%.
- A memória do disco usada pela RAM é calculada a partir dos dados disponíveis; não há volume de disco em GB quando o Gold fornece apenas porcentagem.

### Limitações conhecidas

- O modelo linear é uma estimativa de tendência e não prevê causas técnicas específicas.
- Um crescimento que começou há pouco tempo pode parecer variável durante a fase inicial.
- Séries com menos de 12 pontos não possuem projeção.
- O histórico é limitado ao que existe no arquivo Gold recebido pelo backend.
- Processos do Windows e Linux podem ter nomes diferentes e podem ser classificados no grupo “Demais processos”.
- O gráfico de processos usa quantidade por buckets de hardware; ele não projeta individualmente cada PID.

## Visão geral do pipeline

```text
PC Industrial
  -> agente de captura lê hardware e processos
  -> arquivos/leituras brutos são enviados pela infraestrutura de coleta
  -> EC2 executa limpeza e tratamento
  -> dados passam pelas camadas Bronze e Prata
  -> JSON consolidado é publicado na camada Gold
  -> Node.js consulta o arquivo Gold
  -> MySQL fornece cadastro da torre, PC e limites
  -> backend valida acesso, agrega e projeta os dados
  -> dashboard-processos.html renderiza KPIs, gráficos e processos
```

Em desenvolvimento, a fonte local configurada para a dashboard é `data/gold/<HOSTNAME>/ultimas-24h.json`. As fixtures sintéticas em `fixtures-isaac/gold-dev/` não são carregadas por padrão; use-as somente se quiser testar explicitamente os cenários de demonstração.

## 1. Captura e produção da telemetria

O agente de telemetria deve coletar os seguintes componentes:

| Componente | Métricas usadas pela dashboard |
| --- | --- |
| Hardware geral | CPU total, RAM total em porcentagem e MB, disco total em porcentagem, quantidade de processos |
| Processos | PID, nome, rodada, CPU global, CPU absoluta, RAM em porcentagem e MB e I/O de disco |

Cada hardware é associado a uma rodada temporal e a um hostname. O hostname identifica o arquivo Gold da torre e deve coincidir com o cadastro em `PC_Industrial`.

O script [scripts-isaac/gerar-telemetria.js](scripts-isaac/gerar-telemetria.js) gera telemetria sintética para desenvolvimento. Ele cria cenários como CPU subindo, RAM crítica, disco enchendo, pico intermitente, PC offline e ausência de dados.

O script [scripts-isaac/ajustar-estados-fixtures.js](scripts-isaac/ajustar-estados-fixtures.js) permite alterar os cenários das fixtures. Já [scripts-isaac/validar-gold.js](scripts-isaac/validar-gold.js) valida os arquivos Gold existentes.

## 2. Camadas Gold e tratamento antes do backend

A fonte principal pode ser um arquivo local ou um objeto do S3.

```text
ouro/<HOSTNAME>/ultimas-24h.json
```

O objeto possui, em geral, esta estrutura:

```json
{
  "schemaVersion": 1,
  "origem": "EC2-ETL",
  "geradoEm": "2026-11-27T03:25:57.552Z",
  "hostname": "PC-VALE-01",
  "intervaloSegundos": 60,
  "hardware": [],
  "processos": []
}
```

O tratamento de aquisição começa em [src/models/preditivaMetricasModel-isaac.js](src/models/preditivaMetricasModel-isaac.js):

1. Busca o nome do hostname pela torre informada.
2. Lê o JSON da pasta local ou do bucket S3.
3. Rejeita arquivos maiores que 25 MB.
4. Aceita campos em `camelCase` ou em formatos antigos em maiúsculas.
5. Converte valores numéricos escritos em texto ou separados por vírgula.
6. Converte timestamps para objetos `Date` em UTC.
7. Valida CPU, RAM e disco entre 0% e 100%.
8. Remove registros sem timestamp, hostname incompatível, métrica inválida ou processo sem nome.
9. Assume o hostname da própria chave/pasta quando ele não vem no registro.
10. Deduplica hardware e processos para evitar repetições.
11. Ordena a telemetria em ordem cronológica.
12. Mantém um cache por hostname por 30 segundos.

No S3, uma segunda leitura dentro do cache evita nova requisição. Após o cache expirar, o backend envia o ETag anterior. A resposta `304 Not Modified` reaproveita os dados já carregados sem baixar o JSON novamente.

Requisições simultâneas para o mesmo hostname compartilham uma única leitura em voo.

## 3. Acesso, torre e limites

O controller [src/controllers/preditivaController-isaac.js](src/controllers/preditivaController-isaac.js) recebe:

```text
GET /preditiva/:idTorre?historico=24h&horizonte=6h&idUsuario=123
```

O backend executa esta sequência:

1. Valida `idTorre`, `idUsuario`, `historico` e `horizonte`.
2. Consulta o MySQL para obter torre, mineradora, hostname e PC Industrial.
3. Valida o permissionamento individual ou administrativo do usuário.
4. Consulta os limites configurados para CPU, RAM e disco.
5. Busca o arquivo Gold correspondente ao hostname.
6. Agrega o hardware no intervalo solicitado.
7. Agrupa os processos da última rodada.
8. Gera as projeções.
9. Calcula se os dados estão defasados.
10. Retorna um único objeto consolidado ao frontend.

Os limites podem ser encontrados na tabela `limite_alerta`. Os nomes dos componentes são relacionados às tabelas de CPU, RAM e disco. Se não houver cadastro, o backend mantém os limites padrão descritos acima.

## 4. Agregação do histórico

O serviço [src/services/agregacaoService-isaac.js](src/services/agregacaoService-isaac.js) transforma leituras individuais em buckets legíveis.

| Histórico selecionado | Janela observada | Intervalo do bucket | Aproximação de pontos |
| --- | ---: | ---: | ---: |
| `24h` | 1440 minutos | 10 minutos | 144 |
| `12h` | 720 minutos | 5 minutos | 144 |
| `6h` | 360 minutos | 2 minutos | 180 |

A média da CPU, RAM, disco e quantidade de processos é calculada dentro de cada bucket. Isso reduz oscilações de segundos, torna o gráfico regular e fornece dados suficientes para a regressão.

A partir da janela, o backend calcula:

- Valor atual da última leitura.
- Média real do período.
- Pico real do período.
- Variação percentual dos processos em relação à média.
- RAM usada em GB.
- RAM total estimada em GB.

Exemplo da conversão de RAM:

```text
RAM usada em GB = RAM usada em MB / 1024
RAM total em GB = (RAM usada em MB / RAM usada em %) / 1024
```

Os KPIs recebem este estado:

| Estado | Regra |
| --- | --- |
| Normal | Valor abaixo do limite de atenção |
| Atenção | Valor igual ou acima da atenção e abaixo do crítico |
| Crítico | Valor igual ou acima do crítico |

## 5. Agrupamento dos processos

Os processos da última rodada são agrupados por aplicação:

| Grupo | Identificação |
| --- | --- |
| `mysqld` | Nome contém `mysql` |
| Java | Nome começa com `java` |
| Containers Docker | Nome contém `docker` ou `containerd` |
| Demais processos | Tudo que não corresponde aos grupos anteriores |

Para cada grupo, o backend soma:

- Instâncias únicas por PID.
- CPU global atual.
- RAM atual em GB.
- I/O de disco em MB/s, quando disponível.

A tendência usa a divisão das rodadas em duas metades:

```text
variação = (média da segunda metade - média da primeira metade)
           / média da primeira metade
```

| Variação | Tendência |
| --- | --- |
| Maior que +10% | Crescimento |
| Menor que -10% | Queda |
| Entre -10% e +10% | Estável |

O PID identifica instâncias. Quando o PID não existe, o nome do processo é usado como identificador de fallback.

## 6. Previsão de CPU, RAM e disco

O modelo [src/services/previsaoService-isaac.js](src/services/previsaoService-isaac.js) usa regressão linear simples.

### Preparação da série

1. A série precisa ter pelo menos 12 buckets.
2. Usa-se 25% da série observada, limitado a pelo menos 12 pontos.
3. Calcula-se uma reta `y = a + b*x`.
4. `b` representa a inclinação da tendência.
5. Os resíduos representam o quanto os pontos reais se afastam da reta.

```text
desvio dos resíduos =
raiz quadrada(
  soma(resíduo real - valor previsto ao quadrado)
  / graus de liberdade
)
```

### Horizonte

O último ponto observado é tratado como `Agora`.

| Horizonte | Pontos futuros, com buckets de 10 minutos |
| --- | ---: |
| `2h` | 12 |
| `6h` | 36 |
| `24h` | 144 |

Cada ponto futuro é calculado pela reta ajustada e limitado entre 0% e 100%.

### Faixa de previsão

A faixa sombreada usa aproximadamente 95% de confiança visual:

```text
limite superior = previsão + 1,96 * desvio dos resíduos
limite inferior = previsão - 1,96 * desvio dos resíduos
```

Os limites são novamente ajustados entre 0% e 100%. Esta faixa expressa incerteza do modelo linear; ela não é garantia de que o valor real ficará dentro dela.

### Cálculo de saturação

Para cada recurso, o backend verifica:

1. Se o valor atual já passou do crítico.
2. Se o valor atual já passou da atenção.
3. Se a inclinação é positiva.
4. Em que ponto futuro a reta cruza o limite de atenção.
5. Em que ponto futuro a reta cruza o limite crítico.
6. Se esse cruzamento ocorre dentro do horizonte escolhido.

Quando o recurso já está acima de um limite, o resultado é marcado como `já excedido`, com zero minutos até a saturação.

O card final pode ficar em:

- `estável`: nenhum limite será atingido no horizonte.
- `atenção`: cruzará a atenção no horizonte.
- `crítico`: cruzará o crítico no horizonte.

## 7. Frescor da telemetria

A última leitura da Gold é comparada com a hora atual do servidor.

```text
limite de defasagem = máximo(3 * intervaloGold, 180 segundos)
```

Quando a diferença ultrapassa esse limite:

- O frontend mostra “Telemetria defasada”.
- A última captura válida continua sendo exibida.
- A torre é marcada como offline no objeto retornado pela API.

A decisão considera o status cadastrado da torre e o frescor da última leitura.

## 8. Funcionamento do frontend

[public/js/dashboard-isaac.js](public/js/dashboard-isaac.js) controla toda a tela.

### Inicialização

Ao carregar a página, o script:

1. Valida a sessão no `sessionStorage`.
2. Carrega o perfil do usuário.
3. Lista as torres disponíveis.
4. Recupera a torre selecionada anteriormente.
5. Solicita os dados preditivos.
6. Agenda atualização automática a cada 30 segundos.

A seleção de outra torre salva o ID no `sessionStorage` e chama a API novamente.

### Renderização

A tela é dividida em:

- Estado atual do PC: processos ativos, CPU, RAM e disco.
- Antecipe a saturação: previsão por recurso.
- Consumo observado e projeção: gráfico principal por CPU, RAM ou disco.
- Processos ativos: quantidade projetada no mesmo eixo futuro.
- Investigue os processos: grupos ativos, instâncias, CPU, RAM, I/O e tendência.
- Banners de ação: orientações derivadas dos estados críticos/atentos.

O gráfico usa Chart.js. A linha vertical identifica `Agora`; a linha tracejada mostra a projeção; a faixa sombreada representa a banda de 95%; e a linha horizontal representa o limite de atenção.

Os processos podem ser buscados por nome e ordenados por CPU, RAM ou disco. Esses controles alteram apenas a visualização da tabela.

## 9. Respostas da API

| Status | Significado |
| --- | --- |
| `200` com dados | Retorna KPIs, saturação, séries e processos |
| `200 semDados` | Gold ainda não existe ou não possui hardware válido |
| `400` | ID ou filtros inválidos |
| `403` | Usuário sem permissão para a torre |
| `404` | Torre ou PC Industrial não encontrado |
| `500` | Erro interno não relacionado à fonte |
| `503` | S3/local indisponível ou configuração inválida |

Uma resposta com dados contém:

- `fonte`: tipo, bucket/pasta, chave, ETag, data de geração e versão.
- `torre`: ID, nome, mineradora, hostname e frescor.
- `dadosDefasados`: indica telemetria antiga.
- `kpis`: processos, CPU, RAM e disco.
- `saturacao`: resultado preditivo dos três recursos.
- `series`: observado, projeção, faixa superior e inferior.
- `processos`: grupos consolidados da última rodada.

## 10. Configuração

Exemplo de `.env.dev`:

```env
APP_PORT=3333
APP_HOST=localhost
PREDITIVA_FONTE=local
PREDITIVA_PASTA_GOLD=./data/gold
DB_HOST=localhost
DB_PORT=3306
DB_DATABASE=monitore
DB_USER=seu_usuario
DB_PASSWORD=sua_senha
```

Exemplo de `.env` em produção:

```env
PREDITIVA_FONTE=s3
S3_BUCKET_OURO=nome-do-bucket
S3_PREFIXO_OURO=ouro/
AWS_REGION=us-east-1
```

No modo local, o backend procura:

```text
PREDITIVA_PASTA_GOLD/<HOSTNAME>/ultimas-24h.json
```

Para a dashboard sair do estado “Aguardando Camada Gold”, coloque o JSON real da torre selecionada em `data/gold/<HOSTNAME>/ultimas-24h.json` (ou configure `PREDITIVA_PASTA_GOLD` para a pasta onde a ETL o publicar) e reinicie o servidor Node.js. O arquivo precisa conter registros válidos de `hardware`; sem eles, a API retorna `semDados` e a interface mantém os gráficos ocultos.

No modo S3, procura:

```text
<S3_BUCKET_OURO>/<S3_PREFIXO_OURO>/<HOSTNAME>/ultimas-24h.json
```

## 11. Execução e testes

Inicie o servidor:

```bash
npm run dev
```

A dashboard fica em:

```text
http://localhost:3333/dashboard-processos.html
```

Para gerar fixtures Gold sintéticas:

```bash
node scripts-isaac/gerar-telemetria.js
```

Para validar fixtures:

```bash
node scripts-isaac/validar-gold.js
```

Para executar a suíte específica da funcionalidade:

```bash
node test-isaac/preditivaServices-isaac.test.js
```

Os testes de rotas gerais podem ser executados com:

```bash
npm test
```

## 12. Arquivos principais

| Arquivo | Responsabilidade |
| --- | --- |
| [public/dashboard-processos.html](public/dashboard-processos.html) | Estrutura da interface |
| [public/js/dashboard-isaac.js](public/js/dashboard-isaac.js) | Sessão, filtros, API, Chart.js e renderização |
| [public/css/dashboard-isaac.css](public/css/dashboard-isaac.css) | Estilos da dashboard |
| [src/routes/preditiva-isaac.js](src/routes/preditiva-isaac.js) | Rota HTTP |
| [src/controllers/preditivaController-isaac.js](src/controllers/preditivaController-isaac.js) | Validação e consolidação |
| [src/models/preditivaMetricasModel-isaac.js](src/models/preditivaMetricasModel-isaac.js) | MySQL, Gold, S3, cache e normalização |
| [src/services/agregacaoService-isaac.js](src/services/agregacaoService-isaac.js) | Buckets, KPIs e grupos de processos |
| [src/services/previsaoService-isaac.js](src/services/previsaoService-isaac.js) | Regressão, faixa e saturação |
| [fixtures-isaac/gold-dev](fixtures-isaac/gold-dev) | Dados locais de demonstração |
| [scripts-isaac/gerar-telemetria.js](scripts-isaac/gerar-telemetria.js) | Geração de cenários sintéticos |
