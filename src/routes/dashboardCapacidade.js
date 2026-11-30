var express = require("express");
var router = express.Router();
var dashboardCapacidadeController = require("../controllers/dashboardCapacidadeController");

// app.js registra este router em /dashboard: endereço final GET /dashboard/capacidade.
router.get("/capacidade", function (req, res) {
  dashboardCapacidadeController.buscarPanorama(req, res);
});

module.exports = router;
