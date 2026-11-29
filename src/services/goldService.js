// Para que serve: é o único lugar que sabe ONDE e COMO buscar dados no bucket S3.
// Monta as chaves gold/{hostname}/..., lista só os dias do intervalo, lê latest.json
// e entrega lotes das capturas mais recentes para o carregamento progressivo.
var {  // declara a variável usada nos cálculos abaixo.
  GetObjectCommand,  // executa: GetObjectCommand,.
  ListObjectsV2Command,  // executa: ListObjectsV2Command,.
  S3Client,  // executa: S3Client,.
} = require("@aws-sdk/client-s3");  // executa: } = require("@aws-sdk/client-s3");.

const LIMITE_CONCORRENCIA = 10;  // declara a constante LIMITE_CONCORRENCIA com o valor indicado.
const REGEX_TIMESTAMP = /_(\d{8}-\d{6})(?:_[^/]+)?\.json$/i;  // declara a constante REGEX_TIMESTAMP com o valor indicado.
const CAMADA_GOLD = "gold";  // declara a constante CAMADA_GOLD com o valor indicado.

function validarCamada(camada) {  // define validarCamada: valida bronze/silver/gold antes de montar a chave.
  var valor = String(camada ?? CAMADA_GOLD).trim().toLowerCase();  // declara a variável valor com o valor indicado.

  if (!["bronze", "silver", "gold"].includes(valor)) {  // se a condição for verdadeira, executa o bloco abaixo.
    throw new Error("Camada inválida.");  // lança erro e interrompe o fluxo.
  }  // fecha o bloco iniciado nas linhas anteriores.

  return valor;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function validarHostname(hostname) {  // define validarHostname: evita hostname vazio ou com barra (injeção de prefixo).
  var valor = String(hostname ?? "").trim();  // declara a variável valor com o valor indicado.
  if (!valor || /[\\/]/.test(valor)) {  // se a condição for verdadeira, executa o bloco abaixo.
    throw new Error("Hostname inválido.");  // lança erro e interrompe o fluxo.
  }  // fecha o bloco iniciado nas linhas anteriores.
  return valor;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function partesDataUtc(data) {  // define partesDataUtc: converte a data para AAAA/MM/DD em UTC e guarda o timestamp.
  var instante = data instanceof Date ? data : new Date(data);  // declara a variável instante com o valor indicado.
  if (Number.isNaN(instante.getTime())) {  // se a condição for verdadeira, executa o bloco abaixo.
    throw new Error("Data inválida.");  // lança erro e interrompe o fluxo.
  }  // fecha o bloco iniciado nas linhas anteriores.
  return {  // devolve o valor indicado para quem chamou.
    ano: String(instante.getUTCFullYear()).padStart(4, "0"),  // executa: ano: String(instante.getUTCFullYear()).padStart(4, "0"),.
    mes: String(instante.getUTCMonth() + 1).padStart(2, "0"),  // executa: mes: String(instante.getUTCMonth() + 1).padStart(2, "0"),.
    dia: String(instante.getUTCDate()).padStart(2, "0"),  // executa: dia: String(instante.getUTCDate()).padStart(2, "0"),.
    timestamp: instante.getTime(),  // executa: timestamp: instante.getTime(),.
  };  // fecha o bloco iniciado nas linhas anteriores.
}  // fecha o bloco iniciado nas linhas anteriores.

// Único lugar que monta prefixos/chaves dentro do bucket.
function prefixoPorDia(hostname, data, camada = CAMADA_GOLD) {  // define prefixoPorDia: monta o prefixo gold/{hostname}/AAAA/MM/DD usado na listagem do bucket.
  var partes = partesDataUtc(data);  // declara a variável partes com o valor indicado.
  return `${validarCamada(camada)}/${validarHostname(hostname)}/${partes.ano}/${partes.mes}/${partes.dia}`;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function chaveLatest(hostname) {  // define chaveLatest: monta a chave gold/{hostname}/latest.json (captura atual).
  return `${validarCamada(CAMADA_GOLD)}/${validarHostname(hostname)}/latest.json`;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function timestampDoNome(chave) {  // define timestampDoNome: extrai AAAAMMDD-HHMMSS do nome do JSON para filtrar o intervalo.
  var encontrado = String(chave).match(REGEX_TIMESTAMP);  // declara a variável encontrado com o valor indicado.
  if (!encontrado) return null;  // se a condição for verdadeira, executa o bloco abaixo.

  var valor = encontrado[1];  // declara a variável valor com o valor indicado.
  var iso = `${valor.slice(0, 4)}-${valor.slice(4, 6)}-${valor.slice(6, 8)}T${valor.slice(9, 11)}:${valor.slice(11, 13)}:${valor.slice(13, 15)}Z`;  // declara a variável iso com o valor indicado.
  var timestamp = Date.parse(iso);  // declara a variável timestamp com o valor indicado.

  return Number.isNaN(timestamp) ? null : timestamp;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function criarServicoGold(opcoes = {}) {  // define criarServicoGold: fábrica do serviço que lê o bucket S3.
  var bucket = opcoes.bucket ?? process.env.S3_BUCKET;  // declara a variável bucket com o valor indicado.
  var client = opcoes.client ?? new S3Client({ region: process.env.AWS_REGION });  // declara a variável client com o valor indicado.

  function conferirBucket() {  // define conferirBucket: garante que S3_BUCKET foi configurado antes de qualquer leitura.
    if (!bucket) {  // se a condição for verdadeira, executa o bloco abaixo.
      throw new Error("S3_BUCKET não configurado.");  // lança erro e interrompe o fluxo.
    }  // fecha o bloco iniciado nas linhas anteriores.
    return bucket;  // devolve o valor indicado para quem chamou.
  }  // fecha o bloco iniciado nas linhas anteriores.

  async function lerObjeto(chave) {  // define lerObjeto: lê um objeto do S3 e normaliza o corpo para texto.
    var resposta = await client.send(  // declara a variável resposta com o valor indicado.
      new GetObjectCommand({ Bucket: conferirBucket(), Key: chave }),  // executa: new GetObjectCommand({ Bucket: conferirBucket(), Key: chave }),.
    );  // executa: );.
    var corpo = resposta.Body;  // declara a variável corpo com o valor indicado.

    if (corpo && typeof corpo.transformToString === "function") {  // se a condição for verdadeira, executa o bloco abaixo.
      return await corpo.transformToString();  // devolve o valor indicado para quem chamou.
    }  // fecha o bloco iniciado nas linhas anteriores.
    if (corpo && typeof corpo.on === "function") {  // se a condição for verdadeira, executa o bloco abaixo.
      var pedacos = [];  // declara a variável pedacos com o valor indicado.
      for await (var pedaco of corpo) pedacos.push(pedaco);  // executa: for await (var pedaco of corpo) pedacos.push(pedaco);.
      return Buffer.concat(pedacos).toString("utf8");  // devolve o valor indicado para quem chamou.
    }  // fecha o bloco iniciado nas linhas anteriores.
    return String(corpo ?? "");  // devolve o valor indicado para quem chamou.
  }  // fecha o bloco iniciado nas linhas anteriores.

  async function lerUltimo(hostname) {  // define lerUltimo: lê uma única vez o latest.json (status atual da torre).
    var chave = chaveLatest(hostname);  // declara a variável chave com o valor indicado.

    try {  // executa: try {.
      return JSON.parse(await lerObjeto(chave));  // devolve o valor indicado para quem chamou.
    } catch (erro) {  // executa: } catch (erro) {.
      if (  // se a condição for verdadeira, executa o bloco abaixo.
        erro?.name === "NoSuchKey" ||  // executa: erro?.name === "NoSuchKey" ||.
        erro?.name === "NotFound" ||  // executa: erro?.name === "NotFound" ||.
        erro?.$metadata?.httpStatusCode === 404  // executa: erro?.$metadata?.httpStatusCode === 404.
      ) {  // executa: ) {.
        return null;  // devolve o valor indicado para quem chamou.
      }  // fecha o bloco iniciado nas linhas anteriores.
      throw erro;  // lança erro e interrompe o fluxo.
    }  // fecha o bloco iniciado nas linhas anteriores.
  }  // fecha o bloco iniciado nas linhas anteriores.

  async function listarChaves(hostname, inicio, fim) {  // define listarChaves: lista só os prefixos de dia do intervalo e filtra pelo timestamp do nome.
    var inicioMs = partesDataUtc(inicio).timestamp;  // declara a variável inicioMs com o valor indicado.
    var fimMs = partesDataUtc(fim).timestamp;  // declara a variável fimMs com o valor indicado.

    if (inicioMs >= fimMs) {  // se a condição for verdadeira, executa o bloco abaixo.
      throw new Error("Intervalo inválido: inicio deve ser menor que fim.");  // lança erro e interrompe o fluxo.
    }  // fecha o bloco iniciado nas linhas anteriores.

    var atual = new Date(inicioMs);  // declara a variável atual com o valor indicado.
    var ultimoDia = new Date(fimMs);  // declara a variável ultimoDia com o valor indicado.
    var chaves = [];  // declara a variável chaves com o valor indicado.

    while (atual <= ultimoDia) {  // repete o bloco enquanto a condição valer.
      var prefixo = `${prefixoPorDia(hostname, atual)}/`;  // declara a variável prefixo com o valor indicado.
      var continuacao;  // declara a variável continuacao com o valor indicado.

      do {  // executa: do {.
        var resposta = await client.send(  // declara a variável resposta com o valor indicado.
          new ListObjectsV2Command({  // executa: new ListObjectsV2Command({.
            Bucket: conferirBucket(),  // executa: Bucket: conferirBucket(),.
            Prefix: prefixo,  // executa: Prefix: prefixo,.
            ContinuationToken: continuacao,  // executa: ContinuationToken: continuacao,.
          }),  // fecha o bloco iniciado nas linhas anteriores.
        );  // executa: );.

        for (var objeto of resposta.Contents ?? []) {  // repete o bloco para cada item do laço.
          var chave = objeto.Key;  // declara a variável chave com o valor indicado.
          var timestamp = timestampDoNome(chave);  // declara a variável timestamp com o valor indicado.

          if (timestamp !== null && timestamp >= inicioMs && timestamp <= fimMs) {  // se a condição for verdadeira, executa o bloco abaixo.
            chaves.push({ chave, timestamp });  // executa: chaves.push({ chave, timestamp });.
          }  // fecha o bloco iniciado nas linhas anteriores.
        }  // fecha o bloco iniciado nas linhas anteriores.

        continuacao = resposta.NextContinuationToken;  // executa: continuacao = resposta.NextContinuationToken;.
      } while (continuacao);  // executa: } while (continuacao);.

      atual = new Date(  // executa: atual = new Date(.
        Date.UTC(atual.getUTCFullYear(), atual.getUTCMonth(), atual.getUTCDate() + 1),  // executa: Date.UTC(atual.getUTCFullYear(), atual.getUTCMonth(), atual.getUTCDate() + 1),.
      );  // executa: );.
    }  // fecha o bloco iniciado nas linhas anteriores.

    chaves.sort((a, b) => a.timestamp - b.timestamp);  // executa: chaves.sort((a, b) => a.timestamp - b.timestamp);.
    return chaves.map((item) => item.chave);  // devolve o valor indicado para quem chamou.
  }  // fecha o bloco iniciado nas linhas anteriores.

  async function listarDatasDisponiveis(hostname) {  // define listarDatasDisponiveis: descobre quais dias existem de verdade em gold/{hostname}/.
    const hostnameValido = validarHostname(hostname);  // declara a constante hostnameValido com o valor indicado.
    const prefixo = `${CAMADA_GOLD}/${hostnameValido}/`;  // declara a constante prefixo com o valor indicado.
    const datas = new Set();  // declara a constante datas com o valor indicado.
    let continuacao;  // declara a variável continuacao com o valor indicado.

    do {  // executa: do {.
      const resposta = await client.send(  // declara a constante resposta com o valor indicado.
        new ListObjectsV2Command({  // executa: new ListObjectsV2Command({.
          Bucket: conferirBucket(),  // executa: Bucket: conferirBucket(),.
          Prefix: prefixo,  // executa: Prefix: prefixo,.
          ContinuationToken: continuacao,  // executa: ContinuationToken: continuacao,.
        }),  // fecha o bloco iniciado nas linhas anteriores.
      );  // executa: );.

      for (const objeto of resposta.Contents ?? []) {  // repete o bloco para cada item do laço.
        const partes = String(objeto.Key ?? "").split("/");  // declara a constante partes com o valor indicado.
        if (  // se a condição for verdadeira, executa o bloco abaixo.
          partes.length >= 6 &&  // executa: partes.length >= 6 &&.
          timestampDoNome(objeto.Key) !== null &&  // executa: timestampDoNome(objeto.Key) !== null &&.
          partes[0] === CAMADA_GOLD &&  // executa: partes[0] === CAMADA_GOLD &&.
          partes[1] === hostnameValido &&  // executa: partes[1] === hostnameValido &&.
          /^\d{4}$/.test(partes[2]) &&  // executa: /^\d{4}$/.test(partes[2]) &&.
          /^(0[1-9]|1[0-2])$/.test(partes[3]) &&  // executa: /^(0[1-9]|1[0-2])$/.test(partes[3]) &&.
          /^(0[1-9]|[12]\d|3[01])$/.test(partes[4])  // executa: /^(0[1-9]|[12]\d|3[01])$/.test(partes[4]).
        ) {  // executa: ) {.
          const data = `${partes[2]}-${partes[3]}-${partes[4]}`;  // declara a constante data com o valor indicado.
          if (!Number.isNaN(Date.parse(`${data}T00:00:00Z`))) datas.add(data);  // se a condição for verdadeira, executa o bloco abaixo.
        }  // fecha o bloco iniciado nas linhas anteriores.
      }  // fecha o bloco iniciado nas linhas anteriores.

      continuacao = resposta.NextContinuationToken;  // executa: continuacao = resposta.NextContinuationToken;.
    } while (continuacao);  // executa: } while (continuacao);.

    return [...datas].sort();  // devolve o valor indicado para quem chamou.
  }  // fecha o bloco iniciado nas linhas anteriores.

  async function lerPorIntervalo(hostname, inicio, fim) {  // define lerPorIntervalo: lê as chaves em lotes de 10 com concorrência limitada.
    var chaves = await listarChaves(hostname, inicio, fim);  // declara a variável chaves com o valor indicado.
    var resultados = new Array(chaves.length);  // declara a variável resultados com o valor indicado.

    for (var indice = 0; indice < chaves.length; indice += LIMITE_CONCORRENCIA) {  // repete o bloco para cada item do laço.
      var lote = chaves.slice(indice, indice + LIMITE_CONCORRENCIA);  // declara a variável lote com o valor indicado.
      var conteudos = await Promise.all(  // declara a variável conteudos com o valor indicado.
        lote.map(async (chave, posicao) => ({  // executa: lote.map(async (chave, posicao) => ({.
          posicao: indice + posicao,  // executa: posicao: indice + posicao,.
          dados: JSON.parse(await lerObjeto(chave)),  // executa: dados: JSON.parse(await lerObjeto(chave)),.
        })),  // executa: })),.
      );  // executa: );.

      conteudos.forEach((item) => {  // executa: conteudos.forEach((item) => {.
        resultados[item.posicao] = item.dados;  // executa: resultados[item.posicao] = item.dados;.
      });  // fecha o bloco iniciado nas linhas anteriores.
    }  // fecha o bloco iniciado nas linhas anteriores.

    return resultados;  // devolve o valor indicado para quem chamou.
  }  // fecha o bloco iniciado nas linhas anteriores.

  // Uma única listagem; envia primeiro as capturas mais recentes.
  // Não é cache: os registros vivem apenas durante esta requisição.
  async function lerProgressivamente(hostname, inicio, fim, receberLote, cancelado = () => false) {  // define lerProgressivamente: envia as capturas mais recentes primeiro, em lotes, para a tela.
    const chaves = (await listarChaves(hostname, inicio, fim)).reverse();  // declara a constante chaves com o valor indicado.
    const registros = [];  // declara a constante registros com o valor indicado.
    const tamanhoPrimeiroLote = 8;  // declara a constante tamanhoPrimeiroLote com o valor indicado.
    const tamanhoLote = 20;  // declara a constante tamanhoLote com o valor indicado.
    if (!chaves.length && !cancelado()) await receberLote([], 0, 0);  // se a condição for verdadeira, executa o bloco abaixo.

    for (let indice = 0; indice < chaves.length && !cancelado(); ) {  // repete o bloco para cada item do laço.
      // O primeiro lote é menor para a tela receber dados históricos antes.
      const tamanho = indice === 0 ? tamanhoPrimeiroLote : tamanhoLote;  // declara a constante tamanho com o valor indicado.
      const lote = chaves.slice(indice, indice + tamanho);  // declara a constante lote com o valor indicado.
      indice += tamanho;  // executa: indice += tamanho;.
      for (let posicao = 0; posicao < lote.length && !cancelado(); posicao += LIMITE_CONCORRENCIA) {  // repete o bloco para cada item do laço.
        const dados = await Promise.all(  // declara a constante dados com o valor indicado.
          lote.slice(posicao, posicao + LIMITE_CONCORRENCIA)  // executa: lote.slice(posicao, posicao + LIMITE_CONCORRENCIA).
            .map(async (chave) => JSON.parse(await lerObjeto(chave))),  // transforma cada item da lista.
        );  // executa: );.
        registros.push(...dados);  // executa: registros.push(...dados);.
      }  // fecha o bloco iniciado nas linhas anteriores.
      if (!cancelado()) {  // se a condição for verdadeira, executa o bloco abaixo.
        // A agregação existente espera ordem cronológica.
        await receberLote(  // aguarda a operação assíncrona antes de continuar.
          [...registros].sort((a, b) => Date.parse(a.capturadoEm) - Date.parse(b.capturadoEm)),  // executa: [...registros].sort((a, b) => Date.parse(a.capturadoEm) - Date.parse(b.capturadoEm)),.
          registros.length,  // executa: registros.length,.
          chaves.length,  // executa: chaves.length,.
        );  // executa: );.
      }  // fecha o bloco iniciado nas linhas anteriores.
    }  // fecha o bloco iniciado nas linhas anteriores.
  }  // fecha o bloco iniciado nas linhas anteriores.

  return {  // devolve o valor indicado para quem chamou.
    prefixoPorDia,  // executa: prefixoPorDia,.
    chaveLatest,  // executa: chaveLatest,.
    lerUltimo,  // executa: lerUltimo,.
    listarChaves,  // executa: listarChaves,.
    listarDatasDisponiveis,  // executa: listarDatasDisponiveis,.
    lerPorIntervalo,  // executa: lerPorIntervalo,.
    lerProgressivamente,  // executa: lerProgressivamente,.
  };  // fecha o bloco iniciado nas linhas anteriores.
}  // fecha o bloco iniciado nas linhas anteriores.

var path = require("path");
var fs = require("fs/promises");
var { S3Client, GetObjectCommand } = require("@aws-sdk/client-s3");

var clienteS3 = new S3Client({
  region: process.env.S3_REGION || process.env.AWS_REGION || "us-east-1",
});

function configuracaoGold() {
  return {
    bucket: process.env.MONITORE_BUCKET || process.env.S3_BUCKET || "",
    prefixo: (process.env.S3_PREFIX_GOLD || "gold").replace(/^\/+|\/+$/g, ""),
  };
}

function validarArquivo(arquivo) {
  if (!arquivo) return null;

  var nome = path.basename(arquivo);
  if (nome !== arquivo || !nome.endsWith(".json") || nome.startsWith(".")) {
    return null;
  }
  return nome;
}

async function converterTexto(stream) {
  return await new Promise(function (resolve, reject) {
    const chunks = [];
    stream.on("data", function (chunk) { chunks.push(chunk); });
    stream.on("error", reject);
    stream.on("end", function () {
      resolve(Buffer.concat(chunks).toString("utf-8"));
    });
  });
}

async function lerDoLocal(arquivo) {
  var caminho = path.join(__dirname, "..", "..", "public", "gold", arquivo);

  try {
    return await fs.readFile(caminho, "utf8");
  } catch (erro) {
    if (erro.code === "ENOENT") {
      var falha = new Error("Arquivo gold não encontrado: " + arquivo);
      falha.status = 404;
      throw falha;
    }
    throw erro;
  }
}

async function lerDoS3(arquivo, bucket, prefixo) {
  var chave = prefixo ? `${prefixo}/${arquivo}` : arquivo;

  try {
    var resposta = await clienteS3.send(new GetObjectCommand({
      Bucket: bucket,
      Key: chave,
    }));
    return await converterTexto(resposta.Body);
  } catch (erro) {
    console.error("Erro ao buscar gold no S3:", chave, erro?.name || erro);
    var falha = new Error("Arquivo gold não encontrado no S3: " + arquivo);
    falha.status = 404;
    falha.chave = chave;
    throw falha;
  }
}

async function buscarJson(arquivo) {
  var nome = validarArquivo(arquivo);
  if (!nome) {
    var invalido = new Error("Arquivo inválido");
    invalido.status = 400;
    throw invalido;
  }

  var config = configuracaoGold();
  var conteudo = config.bucket
    ? await lerDoS3(nome, config.bucket, config.prefixo)
    : await lerDoLocal(nome);

  try {
    return JSON.parse(conteudo.replace(/^\uFEFF/, ""));
  } catch (erro) {
    console.error("Erro ao interpretar JSON gold:", nome, erro);
    var falha = new Error("Arquivo gold inválido: " + nome);
    falha.status = 500;
    throw falha;
  }
}

// [DASH DADOS] exporta juntos a leitura por hostname (dashboard da torre) e
// a leitura por arquivo (dash de processos/rota /gold) sem sobrescrever nenhuma.
module.exports = {
  criarServicoGold,
  prefixoPorDia,
  chaveLatest,
  buscarJson,
  validarArquivo,
  converterTexto,
};
