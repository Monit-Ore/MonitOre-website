# Relatório de processos com o gerador Java

O botão **Gerar Relatório** do `dashboard_proc_geral.html` abre o modal de datas e,
ao confirmar, baixa um PDF produzido pelo projeto `MonitOre-Java-Relatorios`.
O período informado (data início e data fim, inclusive) filtra as leituras do
`historico_processos.json` da camada Gold antes da montagem do PDF.

## Fluxo

```
Navegador (datas)
  -> POST /dashboard-processos/relatorio  { inicio, fim }
  -> relatorioService lê historico_processos.json (S3 ou public/gold)
  -> escreve JSON temporário e executa:
       java -jar MonitOre-Relatorios.jar --inicio=... --fim=... --entrada=... --saida=...
  -> Java filtra por data, gera o PDF e sai
  -> Node devolve application/pdf com Content-Disposition: attachment
  -> arquivos temporários são removidos
```

A rota exige sessão de administrador (o middleware já protege `/dashboard-processos/*`).
Datas fora do padrão `AAAA-MM-DD`, período invertido, jar ausente ou falha do Java
retornam JSON com `mensagem` e status HTTP adequado (400, 503 ou 504).

## Build do jar

No diretório do projeto Java:

```bash
mvn clean package
```

O arquivo executável fica em `target/MonitOre-Relatorios.jar` (contém todas as
dependências e o `Main-Class`). Teste rápido:

```bash
java -jar target/MonitOre-Relatorios.jar --ajuda
java -jar target/MonitOre-Relatorios.jar \
  --inicio=2026-11-01 --fim=2026-11-30 \
  --entrada=/caminho/historico_processos.json \
  --saida=/caminho/relatorio.pdf
```

## Configuração do site

Acrescente ao `.env` da instância:

```dotenv
JAVA_CMD=java
RELATORIO_JAR=/opt/monitore/MonitOre-Relatorios.jar
RELATORIO_TIMEOUT_MS=120000
```

- `JAVA_CMD`: comando/binário do Java. Pode ser o caminho completo do `java`,
  útil quando ele não está no `PATH` do serviço.
- `RELATORIO_JAR`: caminho do jar. Se omitido, em desenvolvimento o site usa
  `../MonitOre-Java-Relatorios/target/MonitOre-Relatorios.jar`.
- `RELATORIO_TIMEOUT_MS`: tempo máximo de geração (padrão: 120000 ms).

O histórico continua vindo da mesma configuração Gold já usada pelo site
(`MONITORE_BUCKET` / `S3_BUCKET` e `S3_PREFIX_GOLD`). Sem bucket configurado, a
leitura usa `public/gold/historico_processos.json` local.

## Instância

1. Instale Java 21 (JRE é suficiente para executar o jar) no servidor.
2. Copie `MonitOre-Relatorios.jar` para um diretório estável, por exemplo
   `/opt/monitore/`.
3. Configure as variáveis acima e reinicie o Node.
4. O processo do Node precisa ter permissão de leitura/execução no jar e de
   escrita no diretório temporário do sistema (`os.tmpdir()`).

O jar também funciona de forma autônoma, sem o Node: basta omitir `--entrada`.
Nesse modo ele lê `historico_processos.json` diretamente do S3 usando
`MONITORE_BUCKET` (ou `S3_BUCKET`), `S3_PREFIX_GOLD` e as credenciais padrão da
AWS da instância:

```bash
java -jar MonitOre-Relatorios.jar \
  --inicio=2026-11-01 --fim=2026-11-30 \
  --saida=/opt/monitore/relatorios/relatorio-novembro.pdf
```
