const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const { S3Client } = require("@aws-sdk/client-s3");

test("leitores S3 usam GOLD_S3_BUCKET e o prefixo oficial ouro/", async (t) => {
  const ambiente = { GOLD_S3_BUCKET: "monitore2026", GOLD_S3_PREFIXO: undefined, AWS_REGION: "us-east-1", GOLD_FONTE: "s3" };
  for (const [nome, valor] of Object.entries(ambiente)) {
    const anterior = process.env[nome];
    t.after(() => {
      if (anterior === undefined) delete process.env[nome];
      else process.env[nome] = anterior;
    });
    if (valor === undefined) delete process.env[nome];
    else process.env[nome] = valor;
  }

  const pedidos = [];
  t.mock.method(S3Client.prototype, "send", async function (comando) {
    pedidos.push(comando.input);
    const texto = comando.input.Key?.includes("PANORAMA_") ? "[]" : "{}";
    const body = Readable.from([Buffer.from(texto)]);
    body.transformToString = async () => texto;
    return { Body: body, Contents: [] };
  });

  for (const modulo of ["goldService", "goldTorresService"]) {
    const servico = require(`../src/services/${modulo}`).criarServicoGold();
    await servico.lerUltimo("PC-TESTE");
    await servico.listarChaves("PC-TESTE", "2026-11-28T00:00:00Z", "2026-11-28T23:00:00Z");
    await servico.listarDatasDisponiveis("PC-TESTE");
  }
  await require("../src/services/goldService").buscarJson("dashboard.json");
  await require("../src/services/goldDashboardsService").buscarJson("dashboard.json");
  await require("../src/models/mineradoraModel").buscarMineradoras();
  await require("../src/services/goldService_dashCapacidade").criarLeitorGold()();
  const suporte = require("../src/models/suporteModel");
  await assert.rejects(suporte.buscarCapturaSuporte(), suporte.CapturaNaoEncontradaError);

  assert.equal(pedidos.length, 12);
  for (const pedido of pedidos) {
    assert.equal(pedido.Bucket, "monitore2026");
    assert.ok((pedido.Key || pedido.Prefix).startsWith("ouro/"));
    assert.ok(!(pedido.Key || pedido.Prefix).includes("//"));
  }
  assert.equal(pedidos[0].Key, "ouro/PC-TESTE/latest.json");
  assert.equal(pedidos[1].Prefix, "ouro/PC-TESTE/2026/11/28/");
  assert.equal(pedidos[2].Prefix, "ouro/PC-TESTE/");
});
