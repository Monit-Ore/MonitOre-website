# Documentação da Dashboard Preditiva de Processos (`dashboard-isaac`)

Este documento descreve a arquitetura ponta a ponta da **Dashboard Preditiva de Processos** (`dashboard-isaac`), desde a captura na torre industrial até o tratamento na ETL (EC2/S3), o consumo pelo backend Node.js, os cálculos de agregação, janelas temporais (`2h`, `6h`, `24h`) e o modelo matemático de previsão e saturação.

---

## 1. Fluxo Completo do Pipeline de Dados

A dashboard funciona em arquitetura **pull** baseada na **Camada Gold** (arquivos JSON tratados pela ETL):

```
[ PC Industrial da Torre ]
         │  captura-isaac.py (coleta hardware + processos a cada ~10s)
         ▼
[ CSVs Brutos (*_CAPTURA_HARDWARE.csv / *_CAPTURA_PROCESSOS.csv) ]
         │  upload_bronze-isaac.py
         ▼
[ AWS S3 - Camada Bronze ]
  bronze/captura/<hardware|processos>/<HOST>/AAAA/MM/DD/<IDENT>_CAPTURA_<TIPO>.csv
         │  etl_pipeline-isaac.py (EC2)
         │  └─ limpeza.py + tratamento-isaac.py (valida PC_Industrial no MySQL)
         ▼
[ AWS S3 - Camada Prata ]  (CSVs tratados: HISTORICO_*, RESUMO_*, ALERTAS...)
         │  atualizar_ouro() em etl_pipeline-isaac.py
         ▼
[ AWS S3 - Camada Gold ]
  ouro/<HOSTNAME_MAIUSCULO>/ultimas-24h.json
         │  Pull sob demanda (com cache de 30s + ETag 304)
         ▼
[ Backend Node.js (MonitOre-website) ]
  ├─ preditivaMetricasModel-isaac.js  (lê Gold S3 ou local + consultas MySQL)
  ├─ agregacaoService-isaac.js       (janelas, buckets e agrupamento de processos)
  ├─ previsaoService-isaac.js        (regressão linear, faixa 95% e saturação)
  └─ preditivaController-isaac.js    (consolida resposta em GET /preditiva/:idTorre)
         │
         ▼
[ Frontend: dashboard-isaac.html + dashboard-isaac.js ]
  (Atualização automática a cada 30s)
```

### Regra de Negócio (Aguardando Camada Gold)
A dashboard **só renderiza gráficos, KPIs e projeções quando existe um JSON válido da camada Gold** para o `hostname` da torre selecionada:
- Se o arquivo `ultimas-24h.json` ainda não existir no S3 (ou na pasta local `PREDITIVA_PASTA_GOLD`), a API responde `200 OK` com `{ semDados: true, aguardandoGold: true }`.
- O frontend exibe a tela informativa *"Aguardando Camada Gold (EC2)"* sem quebrar a interface.

---

## 2. Tratamentos na ETL (`etl_pipeline-isaac.py`)

Antes de chegar ao site, a ETL na EC2 executa as seguintes etapas por ciclo:
1. **Pareamento Bronze**: lista novos arquivos em `bronze/captura/` e pareia hardware + processos pelo par `(host, identificador)`.
2. **Limpeza e Tratamento**: executa `limpeza.py` e `tratamento-isaac.py`, validando se o `PC_INDUSTRIAL` está cadastrado na tabela `PC_Industrial` do MySQL.
3. **Gravação na Prata**: salva os CSVs tratados (`*_HISTORICO_HARDWARE.csv`, `*_HISTORICO_PROCESSOS.csv`, etc.) em `prata/`.
4. **Consolidação da Camada Gold (`ouro/<HOSTNAME>/ultimas-24h.json`)**:
   - Faz **merge** com o JSON anterior da torre e deduplica por `(dataHora)` no hardware e `(dataHora, pid)` nos processos.
   - Converte datas de `America/Sao_Paulo` para **UTC ISO-8601** (`Z`).
   - Mantém janela móvel de **24 horas** para métricas de hardware (`HORAS_OURO=24`) e **6 horas** para processos (`HORAS_PROCESSOS_OURO=6`), decimando processos a cada **~5 minutos** (`PASSO_PROCESSOS_MIN=5`) para manter o JSON leve.
   - Remove registros inválidos e o processo `System Idle Process` (`PID 0`), pois representa o inverso do uso de CPU (tempo ocioso).
   - Renumera as `rodada`s continuamente e garante `hostname` em **MAIÚSCULAS** na chave do S3.
5. **Idempotência**: só move os CSVs de `bronze/captura/` para `bronze/processado/` após gravar Prata e Ouro com sucesso.

---

## 3. Como Funcionam os Tratamentos no Backend (`agregacaoService-isaac.js`)

### A) Janela de Histórico Analisado (`historico`: `24h`, `12h`, `6h`) e Buckets
O usuário escolhe no filtro **"Histórico analisado"** quanto tempo para trás deseja inspecionar a partir da última leitura disponível. Para evitar gráficos poluídos (já que a captura gera pontos a cada ~10 segundos), o backend agrupa as leituras em **buckets temporais** calculando a **média aritmética** de CPU, RAM, Disco e quantidade de processos em cada intervalo:

| Histórico (`historico`) | Janela analisada | Tamanho do bucket | Quantidade aproximada de pontos | Propósito |
| :--- | :--- | :--- | :--- | :--- |
| **`24h`** *(padrão)* | 1.440 min (24 horas) | **10 minutos** | ~144 pontos | Visão macro do comportamento diário da torre, suavizando picos passageiros. |
| **`12h`** | 720 min (12 horas) | **5 minutos** | ~144 pontos | Visão intermediária de turno/período com maior resolução. |
| **`6h`** | 360 min (6 horas) | **2 minutos** | ~180 pontos | Visão de curto prazo com alta granularidade para investigar incidentes recentes. |

> **Propósito dos buckets:** suavizar oscilações instantâneas de segundos, manter o gráfico legível e entregar uma série regular para o algoritmo de regressão linear.

### B) KPIs e Conversões
- **Processos ativos**: valor atual, média do período, pico e variação percentual (`(atual - média) / média * 100`).
- **CPU / RAM / Disco**: valor atual, média e pico no período selecionado, classificados contra os limites (`atencao` e `critico`) configurados para aquele `PC_Industrial` no MySQL.
- **RAM em GB**: converte `ramTotalMb` para GB (`usadoGb`) e estima a memória total física da máquina (`totalGb = ramTotalMb / (ramTotalPct / 100) / 1024`).

### C) Agrupamento e Tendência dos Processos (`agregarProcessosPorGrupo`)
Na última rodada disponível, os processos ativos são consolidados por aplicação:
- `mysqld` (`/mysql/i`) — Banco de dados
- `Java · motor de extração` (`/^java/i`) — Processamento
- `Containers Docker` (`/docker|containerd/i`) — Serviços de integração
- `Demais processos` — Sistema e aplicações

Para cada grupo, calcula-se o total de instâncias únicas (`PID`), soma de CPU global (`%`), soma de RAM (`GB`) e I/O de disco (`MB/s`). A **tendência** compara a média de CPU do grupo na **primeira metade** das rodadas contra a **segunda metade**:
- Variação `> +10%` → **`crescimento`**
- Variação `< -10%` → **`queda`**
- Entre `-10%` e `+10%` → **`estavel`**

### D) Frescor da Telemetria (Online vs Defasada)
O controller calcula a idade da última leitura (`agora - ultimaDataHora`). Se ultrapassar `max(3 * intervaloSegundos, 180s)`, marca `dadosDefasados = true` e o frontend exibe o banner de **Telemetria defasada** e atualiza o status da torre para offline.

---

## 4. Como Funcionam as Predições e a Janela de Horizonte (`2h`, `6h`, `24h`)

Toda a lógica preditiva fica em `src/services/previsaoService-isaac.js` (`gerarProjecaoEResultados`), aplicada separadamente para **CPU**, **RAM** e **Disco**.

### Passo 1 — Mínimo de Pontos
A projeção exige pelo menos **12 buckets** observados (`minimoPontos = 12`). Se houver menos de 12 pontos, a função retorna `status: "dados_insuficientes"` e o gráfico exibe apenas os dados observados sem linha de projeção.

### Passo 2 — Recorte Recente (Últimos 25% da Janela)
Em vez de ajustar uma reta sobre 24h inteiras (o que mascararia um crescimento que começou nas últimas horas), o algoritmo seleciona apenas a **fatia final de 25% da série** (respeitando o mínimo de 12 pontos):
```js
n = Math.min(m, Math.max(12, Math.floor(m * 0.25)))
```
Isso faz a previsão reagir rapidamente à tendência **atual** de carga.

### Passo 3 — Regressão Linear Simples (Mínimos Quadrados)
Sobre essa fatia de `n` pontos, calcula-se a reta `y = a + b · x`, onde:
- **`b` (inclinação)**: taxa média de crescimento ou queda por bucket.
- **`a` (intercepto)**: nível base da reta.
- **`desvioPadraoResiduos`**: dispersão dos pontos observados em torno da reta (`sqrt(somaResiduos² / max(1, n - 2))`).

### Passo 4 — Janela de Horizonte de Projeção (`2h`, `6h`, `24h`) e Seu Propósito
O seletor **"Horizonte de projeção"** (`2h`, `6h` ou `24h`) define **quanto tempo no futuro** a partir do ponto **"Agora"** (`indiceAgora`) o modelo vai extrapolar a tendência atual e procurar por saturação:

| Horizonte (`horizonte`) | Duração futura | Passos futuros (com bucket de 10 min) | Propósito operacional |
| :--- | :--- | :--- | :--- |
| **`2h`** | 120 minutos | 12 pontos | **Resposta imediata**: identificar se a máquina vai saturar ainda no curto prazo/turno atual para agir rápido. |
| **`6h`** *(padrão)* | 360 minutos | 36 pontos | **Planejamento operacional**: equilíbrio ideal entre confiabilidade da regressão linear e antecedência para manutenção preventiva. |
| **`24h`** | 1.440 minutos | 144 pontos | **Tendência de longo prazo**: estimar se um crescimento contínuo (ex.: vazamento de memória ou acúmulo de carga) atingirá o limite ao longo do dia. |

A quantidade de pontos futuros gerados é `kPassos = Math.max(1, Math.round(horizonteMinutos / intervaloMinutos))`, sempre ancorada no último valor observado (`Agora`) e limitada entre `0%` e `100%` (`clampar`).

### Passo 5 — Intervalo de Previsão de 95%
Para expressar a incerteza da estimativa no gráfico (faixa sombreada), cada ponto futuro recebe:
- **Faixa Superior**: `clamp(yPred + 1.96 * desvioPadraoResiduos, 0, 100)`
- **Faixa Inferior**: `clamp(yPred - 1.96 * desvioPadraoResiduos, 0, 100)`

### Passo 6 — Previsão de Saturação (Cards "Antecipe a saturação")
Para cada recurso (CPU, RAM e Disco), o algoritmo verifica:
1. Se o valor atual já é `>= limiteCritico` ou `>= limiteAtencao`, marca **`"já excedido"`** (`0 min`).
2. Se a tendência for crescente (`inclinacao > 1e-7`), resolve quando a reta cruza cada limite:
   `deltaPassos = ((limite - intercepto) / inclinacao) - (n - 1)`
   `minutosCalc = Math.round(deltaPassos * intervaloMinutos)`
3. Se `0 < minutosCalc <= horizonteMinutos`, calcula o **horário exato previsto** em `America/Sao_Paulo` (`HH:mm`) e classifica o estado do card:
   - **`critico`**: cruzará o limite crítico dentro do horizonte escolhido.
   - **`atencao`**: cruzará o limite de atenção dentro do horizonte escolhido.
   - **`estavel`**: não atinge os limites dentro do horizonte (ou está em queda/estável).

---

## 5. Cache, S3 e Otimizações (`preditivaMetricasModel-isaac.js`)

- **Cache em memória (TTL 30s)**: evita leituras repetidas ao S3 ou disco a cada requisição.
- **ETag (`IfNoneMatch`) no S3**: quando o cache expira, envia o `ETag` salvo; se o JSON no S3 não mudou, o S3 responde `304 Not Modified` sem trafegar o arquivo novamente.
- **Deduplicação em voo (`promessasEmVoo`)**: múltiplas requisições simultâneas para o mesmo `hostname` compartilham a mesma leitura.
- **Limite de segurança**: arquivos acima de **25 MB** são rejeitados para proteger a memória do servidor Node.js.

---

## 6. Endpoint da API

### Consulta de Dados Preditivos
- **Método**: `GET`
- **Rota**: `/preditiva/:idTorre?historico=24h|12h|6h&horizonte=2h|6h|24h&idUsuario=1`
- **Respostas**:
  - **200 OK (com dados)**: retorna `fonte`, `torre`, `dadosDefasados`, `kpis`, `saturacao`, `series` e `processos`.
  - **200 OK (sem Gold)**: retorna `{ semDados: true, aguardandoGold: true, mensagem, torre, fonte }`.
  - **400 Bad Request**: `idTorre`, `idUsuario`, `historico` ou `horizonte` inválidos.
  - **403 Forbidden**: usuário sem permissão para a torre (validado no MySQL).
  - **404 Not Found**: torre ou `PC_Industrial` vinculado não encontrado no MySQL.
  - **503 Service Unavailable**: falha ao acessar a fonte Gold (S3 ou pasta local).

---

## 7. Variáveis de Ambiente

Configure no `.env` (produção) ou `.env.dev` (desenvolvimento):

| Variável | Descrição | Padrão / Exemplo |
| :--- | :--- | :--- |
| `PREDITIVA_FONTE` | Fonte da telemetria Gold (`s3` ou `local`) | `s3` em produção, `local` em dev |
| `PREDITIVA_PASTA_GOLD` | Pasta local com `<HOSTNAME>/ultimas-24h.json` | `./fixtures-isaac/gold-dev` |
| `S3_BUCKET_OURO` | Bucket S3 da camada Gold (modo `s3`) | *(obrigatório no modo `s3`)* |
| `S3_PREFIXO_OURO` | Prefixo do objeto no S3 | `ouro/` |
| `AWS_REGION` | Região AWS do bucket | `us-east-1` |
| `DB_HOST` | Host do MySQL | `localhost` |
| `DB_PORT` | Porta do MySQL | `3306` |
| `DB_DATABASE` | Schema do MySQL | `monitore` |
| `DB_USER` | Usuário do MySQL | *(definir no `.env`)* |
| `DB_PASSWORD` | Senha do MySQL | *(definir no `.env`)* |

---

## 8. Como Testar e Executar

1. **Testes unitários dos serviços preditivos**:
   ```bash
   node test-isaac/preditivaServices-isaac.test.js
   ```
2. **Iniciar o servidor web**:
   ```bash
   npm run dev
   ```
   Acesse no navegador: `http://localhost:3333/dashboard-isaac.html`.
