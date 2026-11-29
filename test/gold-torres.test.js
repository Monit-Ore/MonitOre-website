const { test } = require("node:test");
const assert = require("node:assert/strict");
const goldTorresService = require("../src/services/goldTorresService");
const goldDashboardsService = require("../src/services/goldDashboardsService");

test("serviços Gold disponibilizam as funções de torres e dashboards separadamente", () => {
  for (const nome of ["criarServicoGold", "prefixoPorDia", "chaveLatest"]) {
    assert.equal(typeof goldTorresService[nome], "function", nome);
  }
  for (const nome of ["buscarJson", "validarArquivo", "converterTexto"]) {
    assert.equal(typeof goldDashboardsService[nome], "function", nome);
  }
});

test("status da torre lê latest.json do hostname cadastrado e usa a maior gravidade", async (t) => {
  const model = require("../src/models/torresModel");
  const controller = require("../src/controllers/torresController");
  const chamadas = [];
  const registro = {
    capturadoEm: "2026-11-28T12:00:00Z",
    componentesMonitorados: [{ status: "Normal" }, { status: "Crítico" }, { status: "Atenção" }],
  };
  const servico = goldTorresService.criarServicoGold({
    bucket: "bucket-teste",
    client: { async send(comando) {
      chamadas.push(comando.input);
      return { Body: { transformToString: async () => JSON.stringify(registro) } };
    } },
  });
  const buscarHostname = t.mock.method(model, "buscarHostnamePorTorre", async () => "PC-ANGLO-TESTE");
  t.mock.method(require("../src/services/goldService"), "criarServicoGold", () => servico);
  let codigo;
  let resposta;
  await controller.buscarStatusDaTorre({ params: { idTorre: "1" }, query: { fkEmpresa: "2" } }, {
    status(valor) { codigo = valor; return this; },
    json(valor) { resposta = valor; },
  });
  assert.equal(codigo, 200);
  assert.deepEqual(buscarHostname.mock.calls[0].arguments, [1, 2]);
  assert.deepEqual(chamadas, [{ Bucket: "bucket-teste", Key: "ouro/PC-ANGLO-TESTE/latest.json" }]);
  assert.deepEqual(resposta, { status: "Crítico", capturadoEm: registro.capturadoEm });
});
