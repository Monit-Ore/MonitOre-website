var express = require("express");
var router = express.Router();
var dashboardProcessosController = require("../controllers/dashboardProcessosController");
var relatorioController = require("../controllers/relatorioController");

router.get("/processos", function (req, res) {
  dashboardProcessosController.carregarProcessos(req, res);
});

router.post("/relatorio", function (req, res) {
  relatorioController.gerarRelatorio(req, res);
});

module.exports = router;
