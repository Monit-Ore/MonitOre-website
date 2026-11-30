var childProcess = require("child_process");
var fs = require("fs/promises");
var os = require("os");
var path = require("path");
var goldService = require("./goldService");

var ARQUIVO_HISTORICO = "historico_processos.json";
var PADRAO_DATA = /^\d{4}-\d{2}-\d{2}$/;
var TIMEOUT_PADRAO_MS = 120000;

function erroComStatus(mensagem, status) {
  var erro = new Error(mensagem);
  erro.status = status;
  return erro;
}

function validarData(valor, nome) {
  var texto = String(valor ?? "").trim();
  if (!PADRAO_DATA.test(texto)) {
    throw erroComStatus(`${nome} deve estar no formato AAAA-MM-DD.`, 400);
  }

  var data = new Date(`${texto}T00:00:00Z`);
  if (Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== texto) {
    throw erroComStatus(`${nome} não é uma data válida.`, 400);
  }
  return texto;
}

function validarPeriodo(inicio, fim) {
  var inicioValido = validarData(inicio, "Data início");
  var fimValido = validarData(fim, "Data fim");
  if (inicioValido > fimValido) {
    throw erroComStatus("A data início não pode ser maior que a data fim.", 400);
  }
  return { inicio: inicioValido, fim: fimValido };
}

function caminhoJar() {
  return process.env.RELATORIO_JAR ||
    path.resolve(__dirname, "..", "..", "..", "MonitOre-Java-Relatorios", "target", "MonitOre-Relatorios.jar");
}

function comandoJava() {
  return process.env.JAVA_CMD || "java";
}

function timeoutMs() {
  var valor = Number(process.env.RELATORIO_TIMEOUT_MS);
  return Number.isFinite(valor) && valor > 0 ? valor : TIMEOUT_PADRAO_MS;
}

function executarJar(comando, argumentos) {
  return new Promise(function (resolve, reject) {
    childProcess.execFile(
      comando,
      argumentos,
      { timeout: timeoutMs(), maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      function (erro, stdout, stderr) {
        if (!erro) return resolve(String(stdout || ""));

        var detalhes = String(stderr || stdout || "").trim();
        if (erro.code === "ENOENT") {
          return reject(erroComStatus(
            "Java não encontrado. Instale o JDK/JRE ou configure JAVA_CMD no .env.",
            503,
          ));
        }
        if (erro.killed || erro.code === "ETIMEDOUT") {
          return reject(erroComStatus(
            "O gerador de relatórios demorou demais para responder.",
            504,
          ));
        }
        console.error("Falha ao executar o gerador Java de relatórios:", detalhes || erro);
        reject(erroComStatus(
          "Não foi possível gerar o PDF com o gerador Java: " +
            (detalhes.split(/\r?\n/).pop() || erro.message),
          503,
        ));
      },
    );
  });
}

/**
 * Gera o PDF chamando o MonitOre-Java-Relatorios. O Node entrega ao jar o
 * historico_processos.json da mesma camada Gold usada pelo dashboard; o Java
 * filtra as leituras pelo período e monta o PDF.
 */
async function gerarRelatorio(corpo) {
  var periodo = validarPeriodo(corpo && corpo.inicio, corpo && corpo.fim);
  var jar = caminhoJar();

  try {
    await fs.access(jar);
  } catch {
    throw erroComStatus(
      "Gerador de relatórios não instalado. Configure RELATORIO_JAR com o caminho do MonitOre-Relatorios.jar.",
      503,
    );
  }

  var historico = await goldService.buscarJson(ARQUIVO_HISTORICO);
  var diretorio = await fs.mkdtemp(path.join(os.tmpdir(), "monitore-relatorio-"));
  var nomeArquivo = `relatorio-processos_${periodo.inicio}_a_${periodo.fim}.pdf`;
  var entrada = path.join(diretorio, ARQUIVO_HISTORICO);
  var saida = path.join(diretorio, nomeArquivo);

  try {
    await fs.writeFile(entrada, JSON.stringify(historico), "utf8");
    await executarJar(comandoJava(), [
      "-jar",
      jar,
      `--inicio=${periodo.inicio}`,
      `--fim=${periodo.fim}`,
      `--entrada=${entrada}`,
      `--saida=${saida}`,
    ]);

    var pdf = await fs.readFile(saida);
    if (pdf.length === 0 || pdf.subarray(0, 4).toString("ascii") !== "%PDF") {
      throw erroComStatus("O gerador Java não produziu um PDF válido.", 503);
    }
    return { pdf: pdf, nomeArquivo: nomeArquivo };
  } finally {
    await fs.rm(diretorio, { recursive: true, force: true }).catch(function (erro) {
      console.warn("Não foi possível limpar arquivos temporários do relatório:", erro.message);
    });
  }
}

module.exports = { gerarRelatorio, validarPeriodo };
