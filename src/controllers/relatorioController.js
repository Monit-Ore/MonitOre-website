var relatorioService = require("../services/relatorioService");

async function gerarRelatorio(req, res) {
  try {
    var resultado = await relatorioService.gerarRelatorio(req.body || {});
    res.set("Content-Type", "application/pdf");
    res.set("Content-Disposition", `attachment; filename="${resultado.nomeArquivo}"`);
    res.set("Cache-Control", "no-store");
    return res.end(resultado.pdf);
  } catch (erro) {
    var status = erro.status || 500;
    if (status === 500) {
      console.error("Erro ao gerar relatório de processos:", erro);
    }
    return res.status(status).json({
      mensagem: erro.message || "Não foi possível gerar o relatório.",
    });
  }
}

module.exports = { gerarRelatorio };
