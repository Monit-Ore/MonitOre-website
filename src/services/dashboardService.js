// Para que serve: transforma os JSONs brutos lidos do bucket nas séries dos gráficos.
// Decide a granularidade (bruto/5min/1h/1dia), agrupa janelas, conta alertas e monta
// o payload que /torres/:idTorre/dashboard devolve (inclusive modo progressivo).
const LIMITE_PONTOS = 300;  // declara a constante LIMITE_PONTOS com o valor indicado.
const CHAVES = ["cpu", "ram", "disco"];  // declara a constante CHAVES com o valor indicado.
const CAMPOS_METADADO = ["label", "cor", "corLimite", "alerta", "critico"];  // declara a constante CAMPOS_METADADO com o valor indicado.

function normalizarTexto(valor) {  // define normalizarTexto: remove acentos e deixa maiúsculo para comparar nomes.
  return String(valor ?? "")  // devolve o valor indicado para quem chamou.
    .normalize("NFD")  // executa: .normalize("NFD").
    .replace(/[\u0300-\u036f]/g, "")  // executa: .replace(/[\u0300-\u036f]/g, "").
    .trim()  // executa: .trim().
    .toUpperCase();  // executa: .toUpperCase();.
}  // fecha o bloco iniciado nas linhas anteriores.

function chaveComponente(nome) {  // define chaveComponente: mapeia CPU/RAM/DISCO (e sinônimos) para as chaves do gráfico.
  const texto = normalizarTexto(nome);  // declara a constante texto com o valor indicado.

  if (texto.includes("CPU")) return "cpu";  // se a condição for verdadeira, executa o bloco abaixo.
  if (texto.includes("RAM") || texto.includes("MEM")) return "ram";  // se a condição for verdadeira, executa o bloco abaixo.
  if (texto.includes("DISCO") || texto.includes("DISK")) return "disco";  // se a condição for verdadeira, executa o bloco abaixo.

  return null;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function nivelStatus(valor) {  // define nivelStatus: transforma Normal/Alerta/Crítico em 1/2/3 para escolher o pior.
  const texto = normalizarTexto(valor);  // declara a constante texto com o valor indicado.

  if (texto.includes("CRIT")) return 3;  // se a condição for verdadeira, executa o bloco abaixo.
  if (texto.includes("ALERT") || texto.includes("ATEN")) return 2;  // se a condição for verdadeira, executa o bloco abaixo.
  if (texto.includes("NORMAL")) return 1;  // se a condição for verdadeira, executa o bloco abaixo.

  return 0;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function granularidadeDe(duracaoMs) {  // define granularidadeDe: escolhe bruto/5min/1h/1dia conforme o tamanho do intervalo.
  if (duracaoMs <= 60 * 60 * 1000) return { nome: "bruto", largura: 0 };  // se a condição for verdadeira, executa o bloco abaixo.
  if (duracaoMs <= 24 * 60 * 60 * 1000) return { nome: "5min", largura: 5 * 60 * 1000 };  // se a condição for verdadeira, executa o bloco abaixo.
  if (duracaoMs <= 7 * 24 * 60 * 60 * 1000) return { nome: "1h", largura: 60 * 60 * 1000 };  // se a condição for verdadeira, executa o bloco abaixo.
  return { nome: "1dia", largura: 24 * 60 * 60 * 1000 };  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function horaUtc(timestamp) {  // define horaUtc: extrai HH:MM do timestamp em UTC.
  return new Date(timestamp).toISOString().slice(11, 16);  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function dataIso(timestamp) {  // define dataIso: extrai AAAA-MM-DD do timestamp em UTC.
  return new Date(timestamp).toISOString().slice(0, 10);  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function dataBr(timestamp) {  // define dataBr: formata DD/MM/AAAA para exibição.
  const iso = dataIso(timestamp);  // declara a constante iso com o valor indicado.
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function numero(valor) {  // define numero: converte para número com duas casas ou null.
  const convertido = Number(valor);  // declara a constante convertido com o valor indicado.
  return Number.isFinite(convertido) ? Math.round(convertido * 100) / 100 : null;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function metadadosDe(registro) {  // define metadadosDe: copia label/cor/limites do latest para as séries.
  const origem = registro?.componentes || {};  // declara a constante origem com o valor indicado.
  const resultado = {};  // declara a constante resultado com o valor indicado.

  CHAVES.forEach((chave) => {  // executa: CHAVES.forEach((chave) => {.
    const item = origem[chave];  // declara a constante item com o valor indicado.
    if (!item || typeof item !== "object") return;  // se a condição for verdadeira, executa o bloco abaixo.

    resultado[chave] = {};  // executa: resultado[chave] = {};.
    CAMPOS_METADADO.forEach((campo) => {  // executa: CAMPOS_METADADO.forEach((campo) => {.
      if (item[campo] !== undefined) resultado[chave][campo] = item[campo];  // se a condição for verdadeira, executa o bloco abaixo.
    });  // fecha o bloco iniciado nas linhas anteriores.
  });  // fecha o bloco iniciado nas linhas anteriores.

  return resultado;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function agrupar(registros, inicioMs, fimMs, configuracao = null) {  // define agrupar: agrupa capturas em janelas e acumula média/pico/pior status por componente.
  // `configuracao` permite fixar a largura (ex.: 5 min para alertas/histórico),
  // independente da granularidade escolhida para o gráfico de desempenho.
  const { nome, largura } = configuracao || granularidadeDe(fimMs - inicioMs);  // declara a variável usada nos cálculos abaixo.
  const janelas = new Map();  // declara a constante janelas com o valor indicado.

  registros.forEach((registro) => {  // executa: registros.forEach((registro) => {.
    const timestamp = Date.parse(registro?.capturadoEm);  // declara a constante timestamp com o valor indicado.
    if (Number.isNaN(timestamp) || timestamp < inicioMs || timestamp > fimMs) return;  // se a condição for verdadeira, executa o bloco abaixo.

    const inicioJanela = largura === 0  // declara a constante inicioJanela com o valor indicado.
      ? timestamp  // executa: ? timestamp.
      : Math.floor(timestamp / largura) * largura;  // executa: : Math.floor(timestamp / largura) * largura;.

    if (!janelas.has(inicioJanela)) {  // se a condição for verdadeira, executa o bloco abaixo.
      janelas.set(inicioJanela, {  // executa: janelas.set(inicioJanela, {.
        timestamp: inicioJanela,  // executa: timestamp: inicioJanela,.
        fim: inicioJanela + (largura || 1),  // executa: fim: inicioJanela + (largura || 1),.
        totalAmostras: 0,  // executa: totalAmostras: 0,.
        componentes: new Map(),  // executa: componentes: new Map(),.
      });  // fecha o bloco iniciado nas linhas anteriores.
    }  // fecha o bloco iniciado nas linhas anteriores.

    const janela = janelas.get(inicioJanela);  // declara a constante janela com o valor indicado.
    janela.totalAmostras += 1;  // executa: janela.totalAmostras += 1;.

    const componentesAtuais = registro.componentesMonitorados;  // valor atual; usado por /dados e fallback.
    const componentes = Array.isArray(registro.amostrasMonitoradas) && registro.amostrasMonitoradas.length  // gold com 50 rodadas.
      ? registro.amostrasMonitoradas  // usa todas as rodadas para média/pico, não só a última.
      : componentesAtuais;  // compatibilidade com gold antigo/tratamento.py.
    if (!Array.isArray(componentes)) return;  // se não há amostras, segue sem componentes.

    componentes.forEach((item) => {  // percorre uma amostra por componente/rodada.
      const chave = chaveComponente(item.componente);  // declara a constante chave com o valor indicado.
      if (!chave) return;  // se a condição for verdadeira, executa o bloco abaixo.

      const valor = numero(item.valor);  // declara a constante valor com o valor indicado.
      if (!janela.componentes.has(chave)) {  // se a condição for verdadeira, executa o bloco abaixo.
        janela.componentes.set(chave, {  // executa: janela.componentes.set(chave, {.
          soma: 0,  // executa: soma: 0,.
          quantidade: 0,  // executa: quantidade: 0,.
          maximo: null,  // executa: maximo: null,.
          horaMaximo: null,  // executa: horaMaximo: null,.
          piorStatus: "sem dados",  // executa: piorStatus: "sem dados",.
          nivel: 0,  // executa: nivel: 0,.
        });  // fecha o bloco iniciado nas linhas anteriores.
      }  // fecha o bloco iniciado nas linhas anteriores.

      const acumulado = janela.componentes.get(chave);  // declara a constante acumulado com o valor indicado.
      if (valor !== null) {  // se a condição for verdadeira, executa o bloco abaixo.
        acumulado.soma += valor;  // executa: acumulado.soma += valor;.
        acumulado.quantidade += 1;  // executa: acumulado.quantidade += 1;.
        if (acumulado.maximo === null || valor > acumulado.maximo) {  // se a condição for verdadeira, executa o bloco abaixo.
          acumulado.maximo = valor;  // executa: acumulado.maximo = valor;.
          acumulado.horaMaximo = horaUtc(timestamp);  // executa: acumulado.horaMaximo = horaUtc(timestamp);.
        }  // fecha o bloco iniciado nas linhas anteriores.
      }  // fecha o bloco iniciado nas linhas anteriores.

      const nivel = nivelStatus(item.status);  // declara a constante nivel com o valor indicado.
      if (nivel > acumulado.nivel) {  // se a condição for verdadeira, executa o bloco abaixo.
        acumulado.nivel = nivel;  // executa: acumulado.nivel = nivel;.
        acumulado.piorStatus = item.status;  // executa: acumulado.piorStatus = item.status;.
      }  // fecha o bloco iniciado nas linhas anteriores.
    });  // fecha o bloco iniciado nas linhas anteriores.
  });  // fecha o bloco iniciado nas linhas anteriores.

  return { nome, janelas: [...janelas.values()].sort((a, b) => a.timestamp - b.timestamp) };  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function converterComponentes(janelas, metadados = {}, granularidade = "") {  // define converterComponentes: transforma as janelas nos arrays serie/pico/horaPico/amostras.
  const resultado = {};  // declara a constante resultado com o valor indicado.

  CHAVES.forEach((chave) => {  // executa: CHAVES.forEach((chave) => {.
    resultado[chave] = {  // executa: resultado[chave] = {.
      label: metadados[chave]?.label ?? chave.toUpperCase(),  // executa: label: metadados[chave]?.label ?? chave.toUpperCase(),.
      serie: [],  // executa: serie: [],.
      pico: [],  // executa: pico: [],.
      horaPico: [],  // executa: horaPico: [],.
      amostras: []  // executa: amostras: [].
    };  // fecha o bloco iniciado nas linhas anteriores.

    CAMPOS_METADADO.filter((campo) => campo !== "label").forEach((campo) => {  // executa: CAMPOS_METADADO.filter((campo) => campo !== "label").forEach((campo) => {.
      if (metadados[chave]?.[campo] !== undefined) {  // se a condição for verdadeira, executa o bloco abaixo.
        resultado[chave][campo] = metadados[chave][campo];  // executa: resultado[chave][campo] = metadados[chave][campo];.
      }  // fecha o bloco iniciado nas linhas anteriores.
    });  // fecha o bloco iniciado nas linhas anteriores.
  });  // fecha o bloco iniciado nas linhas anteriores.

  janelas.forEach((janela) => {  // executa: janelas.forEach((janela) => {.
    CHAVES.forEach((chave) => {  // executa: CHAVES.forEach((chave) => {.
      const acumulado = janela.componentes.get(chave);  // declara a constante acumulado com o valor indicado.
      const destino = resultado[chave];  // declara a constante destino com o valor indicado.

      destino.serie.push(  // executa: destino.serie.push(.
        acumulado && acumulado.quantidade  // executa: acumulado && acumulado.quantidade.
          ? numero(acumulado.soma / acumulado.quantidade)  // executa: ? numero(acumulado.soma / acumulado.quantidade).
          : null,  // executa: : null,.
      );  // executa: );.
      destino.pico.push(acumulado ? acumulado.maximo : null);  // executa: destino.pico.push(acumulado ? acumulado.maximo : null);.
      destino.horaPico.push(acumulado ? acumulado.horaMaximo : null);  // executa: destino.horaPico.push(acumulado ? acumulado.horaMaximo : null);.
      destino.amostras.push(acumulado ? acumulado.quantidade : 0);  // executa: destino.amostras.push(acumulado ? acumulado.quantidade : 0);.
    });  // fecha o bloco iniciado nas linhas anteriores.
  });  // fecha o bloco iniciado nas linhas anteriores.

  return resultado;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function janelasPorHora(janelas, metadados, granularidade) {  // define janelasPorHora: reagrupa as janelas por hora para o filtro local.
  const horas = new Map();  // declara a constante horas com o valor indicado.

  janelas.forEach((janela) => {  // executa: janelas.forEach((janela) => {.
    const hora = horaUtc(janela.timestamp).slice(0, 2);  // declara a constante hora com o valor indicado.
    if (!horas.has(hora)) horas.set(hora, []);  // se a condição for verdadeira, executa o bloco abaixo.
    horas.get(hora).push(janela);  // executa: horas.get(hora).push(janela);.
  });  // fecha o bloco iniciado nas linhas anteriores.

  const resultado = {};  // declara a constante resultado com o valor indicado.
  horas.forEach((lista, hora) => {  // executa: horas.forEach((lista, hora) => {.
    resultado[hora] = {  // executa: resultado[hora] = {.
      horarios: lista.map((janela) => horaUtc(janela.timestamp)),  // executa: horarios: lista.map((janela) => horaUtc(janela.timestamp)),.
      horas: [hora],  // executa: horas: [hora],.
      componentes: converterComponentes(lista, metadados, granularidade),  // executa: componentes: converterComponentes(lista, metadados, granularidade),.
      granularidade,  // executa: granularidade,.
      inicio: new Date(lista[0].timestamp).toISOString(),  // executa: inicio: new Date(lista[0].timestamp).toISOString(),.
      fim: new Date(lista[lista.length - 1].fim).toISOString(),  // executa: fim: new Date(lista[lista.length - 1].fim).toISOString(),.
      totalAmostras: lista.reduce((total, janela) => total + janela.totalAmostras, 0)  // executa: totalAmostras: lista.reduce((total, janela) => total + janela.totalAmostras, 0).
    };  // fecha o bloco iniciado nas linhas anteriores.
  });  // fecha o bloco iniciado nas linhas anteriores.

  return resultado;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function montarHistorico(janelas, mineradora, metadados) {  // define montarHistorico: gera as linhas de alerta/crítico da tabela.
  const linhas = [];  // declara a constante linhas com o valor indicado.

  janelas.forEach((janela) => {  // executa: janelas.forEach((janela) => {.
    janela.componentes.forEach((acumulado, chave) => {  // executa: janela.componentes.forEach((acumulado, chave) => {.
      if (acumulado.nivel < 2) return;  // se a condição for verdadeira, executa o bloco abaixo.

      linhas.push({  // executa: linhas.push({.
        timestamp: janela.timestamp,  // executa: timestamp: janela.timestamp,.
        dataHora: `${dataBr(janela.timestamp)} ${horaUtc(janela.timestamp)}`,  // executa: dataHora: `${dataBr(janela.timestamp)} ${horaUtc(janela.timestamp)}`,.
        mineradora: mineradora ?? "",  // executa: mineradora: mineradora ?? "",.
        componente: (metadados[chave]?.label ?? chave).toUpperCase(),  // executa: componente: (metadados[chave]?.label ?? chave).toUpperCase(),.
        valor: acumulado.maximo,  // executa: valor: acumulado.maximo,.
        alerta: metadados[chave]?.alerta ?? null,  // executa: alerta: metadados[chave]?.alerta ?? null,.
        critico: metadados[chave]?.critico ?? null,  // executa: critico: metadados[chave]?.critico ?? null,.
        status: acumulado.piorStatus  // executa: status: acumulado.piorStatus.
      });  // fecha o bloco iniciado nas linhas anteriores.
    });  // fecha o bloco iniciado nas linhas anteriores.
  });  // fecha o bloco iniciado nas linhas anteriores.

  return linhas  // devolve o valor indicado para quem chamou.
    .sort((a, b) => b.timestamp - a.timestamp)  // ordena a lista conforme o critério.
    .map(({ timestamp, ...linha }) => linha);  // transforma cada item da lista.
}  // fecha o bloco iniciado nas linhas anteriores.

// Conta, por componente, quantas capturas do dia estão em alerta/crítico.
// O dia é o do arquivo mais recente (capturadoEm), não o filtro da dashboard.
function contarAlertasDoDia(registros, base = {}, diaIso = "") {  // define contarAlertasDoDia: conta alertas do dia do latest (barras superiores).
  const totais = { cpu: 0, ram: 0, disco: 0 };  // declara a constante totais com o valor indicado.
  const dia = diaIso || dataIso(Date.now());  // declara a constante dia com o valor indicado.

  (Array.isArray(registros) ? registros : []).forEach((registro) => {  // executa: (Array.isArray(registros) ? registros : []).forEach((registro) => {.
    const componentes = Array.isArray(registro?.componentesMonitorados)  // declara a constante componentes com o valor indicado.
      ? registro.componentesMonitorados  // executa: ? registro.componentesMonitorados.
      : [];  // executa: : [];.

    CHAVES.forEach((chave) => {  // executa: CHAVES.forEach((chave) => {.
      const item = componentes.find(  // declara a constante item com o valor indicado.
        (componente) => chaveComponente(componente?.componente) === chave,  // executa: (componente) => chaveComponente(componente?.componente) === chave,.
      );  // executa: );.
      if (nivelStatus(item?.status) >= 2) totais[chave] += 1;  // se a condição for verdadeira, executa o bloco abaixo.
    });  // fecha o bloco iniciado nas linhas anteriores.
  });  // fecha o bloco iniciado nas linhas anteriores.

  return {  // devolve o valor indicado para quem chamou.
    dataIso: dia,  // executa: dataIso: dia,.
    data: dataBr(`${dia}T00:00:00.000Z`),  // executa: data: dataBr(`${dia}T00:00:00.000Z`),.
    totais: CHAVES.map((chave) => totais[chave]),  // executa: totais: CHAVES.map((chave) => totais[chave]),.
    ...(Array.isArray(base?.limites) ? { limites: base.limites } : {}),  // executa: ...(Array.isArray(base?.limites) ? { limites: base.limites } : {}),.
    ...(base?.cor ? { cor: base.cor } : {}),  // executa: ...(base?.cor ? { cor: base.cor } : {}),.
    periodo: "dia do arquivo mais recente",  // executa: periodo: "dia do arquivo mais recente",.
    inicio: `${dia}T00:00:00.000Z`,  // executa: inicio: `${dia}T00:00:00.000Z`,.
    fim: `${dia}T23:59:59.999Z`,  // executa: fim: `${dia}T23:59:59.999Z`,.
  };  // fecha o bloco iniciado nas linhas anteriores.
}  // fecha o bloco iniciado nas linhas anteriores.

function agregarDashboard(registros, inicio, fim) {  // define agregarDashboard: monta o payload completo: séries, desempenho, alertas e histórico.
  const inicioMs = Date.parse(inicio);  // declara a constante inicioMs com o valor indicado.
  const fimMs = Date.parse(fim);  // declara a constante fimMs com o valor indicado.
  const { nome, janelas } = agrupar(registros, inicioMs, fimMs);  // desempenho: granularidade depende do intervalo.
  // [DASH ALERTAS] Alertas e histórico usam sempre janelas de 5 min. Assim a
  // contagem não muda só porque o intervalo caiu em 1h ou 1dia.
  const { janelas: janelasAlerta } = agrupar(registros, inicioMs, fimMs, { nome: "5min", largura: 5 * 60 * 1000 });
  const metadados = metadadosDe(  // declara a constante metadados com o valor indicado.
    registros.find((item) => item?.capturadoEm && !Number.isNaN(Date.parse(item.capturadoEm)))  // executa: registros.find((item) => item?.capturadoEm && !Number.isNaN(Date.parse(item.capturadoEm))).
  );  // executa: );.

  let truncado = false;  // declara a variável truncado com o valor indicado.
  let janelasExibidas = janelas;  // declara a variável janelasExibidas com o valor indicado.

  if (janelas.length > LIMITE_PONTOS) {  // se a condição for verdadeira, executa o bloco abaixo.
    truncado = true;  // executa: truncado = true;.
    const passo = Math.ceil(janelas.length / LIMITE_PONTOS);  // declara a constante passo com o valor indicado.
    janelasExibidas = janelas.filter((_, indice) => indice % passo === 0);  // executa: janelasExibidas = janelas.filter((_, indice) => indice % passo === 0);.
  }  // fecha o bloco iniciado nas linhas anteriores.

  const primeiro = registros.find(  // declara a constante primeiro com o valor indicado.
    (item) => item?.capturadoEm && !Number.isNaN(Date.parse(item.capturadoEm))  // executa: (item) => item?.capturadoEm && !Number.isNaN(Date.parse(item.capturadoEm)).
  );  // executa: );.
  const mineradora = primeiro?.torre?.mineradora ?? "";  // declara a constante mineradora com o valor indicado.
  const porDia = new Map();  // declara a constante porDia com o valor indicado.

  janelasExibidas.forEach((janela) => {  // executa: janelasExibidas.forEach((janela) => {.
    const chave = dataIso(janela.timestamp);  // declara a constante chave com o valor indicado.
    if (!porDia.has(chave)) porDia.set(chave, []);  // se a condição for verdadeira, executa o bloco abaixo.
    porDia.get(chave).push(janela);  // executa: porDia.get(chave).push(janela);.
  });  // fecha o bloco iniciado nas linhas anteriores.

  const desempenhoPorDia = [...porDia.entries()].map(([iso, lista]) => ({  // declara a constante desempenhoPorDia com o valor indicado.
    data: dataBr(lista[0].timestamp),  // executa: data: dataBr(lista[0].timestamp),.
    dataIso: iso,  // executa: dataIso: iso,.
    horarios: lista.map((janela) => horaUtc(janela.timestamp)),  // executa: horarios: lista.map((janela) => horaUtc(janela.timestamp)),.
    horas: [...new Set(lista.map((janela) => horaUtc(janela.timestamp).slice(0, 2)))],  // executa: horas: [...new Set(lista.map((janela) => horaUtc(janela.timestamp).slice(0, 2)))],.
    janelasPorHora: janelasPorHora(lista, metadados, nome),  // executa: janelasPorHora: janelasPorHora(lista, metadados, nome),.
    componentes: converterComponentes(lista, metadados, nome),  // executa: componentes: converterComponentes(lista, metadados, nome),.
    granularidade: nome,  // executa: granularidade: nome,.
    exemplo: false,  // executa: exemplo: false,.
    inicio: new Date(lista[0].timestamp).toISOString(),  // executa: inicio: new Date(lista[0].timestamp).toISOString(),.
    fim: new Date(lista[lista.length - 1].fim).toISOString(),  // executa: fim: new Date(lista[lista.length - 1].fim).toISOString(),.
    totalAmostras: lista.reduce((total, janela) => total + janela.totalAmostras, 0)  // executa: totalAmostras: lista.reduce((total, janela) => total + janela.totalAmostras, 0).
  }));  // executa: }));.

  // [DASH ALERTAS] Alertas/histórico vêm das janelas fixas de 5 min, não das
  // janelas (possivelmente truncadas) usadas só pelo gráfico de desempenho.
  const porDiaAlerta = new Map();  // agrupa as janelas de alerta por data ISO.
  janelasAlerta.forEach((janela) => {  // percorre todas as janelas de 5 min.
    const chave = dataIso(janela.timestamp);  // data ISO da janela.
    if (!porDiaAlerta.has(chave)) porDiaAlerta.set(chave, []);  // cria o dia quando necessário.
    porDiaAlerta.get(chave).push(janela);  // acumula a janela no dia.
  });  // fecha o forEach.

  const datasOrdenadas = [...porDiaAlerta.keys()].sort();  // dias com capturas no intervalo.
  const datas = datasOrdenadas.map((iso) => dataBr(`${iso}T00:00:00.000Z`));  // datas para o eixo do gráfico.
  const serieAlertas = { cpu: [], ram: [], disco: [] };  // contagem por dia/componente.
  const totaisAlertas = { cpu: 0, ram: 0, disco: 0 };  // contagem total do intervalo.

  janelasAlerta.forEach((janela) => {  // soma os totais do intervalo inteiro.
    CHAVES.forEach((chave) => {  // CPU/RAM/Disco.
      if ((janela.componentes.get(chave)?.nivel ?? 0) >= 2) totaisAlertas[chave] += 1;  // janela em alerta/crítico.
    });  // fecha o forEach de chaves.
  });  // fecha o forEach de janelas.

  datasOrdenadas.forEach((iso) => {  // monta a série dia a dia.
    const janelasDoDia = porDiaAlerta.get(iso);  // janelas do dia.
    CHAVES.forEach((chave) => {  // CPU/RAM/Disco.
      serieAlertas[chave].push(  // acrescenta a contagem do dia.
        janelasDoDia.filter((janela) => (janela.componentes.get(chave)?.nivel ?? 0) >= 2).length,  // janelas em alerta/crítico.
      );  // fecha push.
    });  // fecha o forEach de chaves.
  });  // fecha o forEach de dias.

  const ultimoTimestamp = janelasExibidas.length  // declara a constante ultimoTimestamp com o valor indicado.
    ? janelasExibidas[janelasExibidas.length - 1].timestamp  // executa: ? janelasExibidas[janelasExibidas.length - 1].timestamp.
    : null;  // executa: : null;.

  return {  // devolve o valor indicado para quem chamou.
    geradoEm: ultimoTimestamp ? new Date(ultimoTimestamp).toISOString() : null,  // executa: geradoEm: ultimoTimestamp ? new Date(ultimoTimestamp).toISOString() : null,.
    identificador: primeiro?.identificador ?? null,  // executa: identificador: primeiro?.identificador ?? null,.
    hostname: primeiro?.hostname ?? primeiro?.torre?.hostname ?? null,  // executa: hostname: primeiro?.hostname ?? primeiro?.torre?.hostname ?? null,.
    torre: primeiro?.torre ?? null,  // executa: torre: primeiro?.torre ?? null,.
    horarios: janelasExibidas.map((janela) => horaUtc(janela.timestamp)),  // executa: horarios: janelasExibidas.map((janela) => horaUtc(janela.timestamp)),.
    componentes: converterComponentes(janelasExibidas, metadados, nome),  // executa: componentes: converterComponentes(janelasExibidas, metadados, nome),.
    desempenhoPorDia,  // executa: desempenhoPorDia,.
    barrasAlertas: {  // executa: barrasAlertas: {.
      totais: CHAVES.map((chave) => totaisAlertas[chave]),  // executa: totais: CHAVES.map((chave) => totaisAlertas[chave]),.
      ...(Array.isArray(primeiro?.barrasAlertas?.limites)  // executa: ...(Array.isArray(primeiro?.barrasAlertas?.limites).
        ? { limites: primeiro.barrasAlertas.limites }  // executa: ? { limites: primeiro.barrasAlertas.limites }.
        : {}),  // executa: : {}),.
      periodo: `${dataBr(inicioMs)} a ${dataBr(fimMs)}`,  // executa: periodo: `${dataBr(inicioMs)} a ${dataBr(fimMs)}`,.
      inicio: new Date(inicioMs).toISOString(),  // executa: inicio: new Date(inicioMs).toISOString(),.
      fim: new Date(fimMs).toISOString()  // executa: fim: new Date(fimMs).toISOString().
    },  // fecha o bloco iniciado nas linhas anteriores.
    alertasDiarios: {  // executa: alertasDiarios: {.
      datas,  // executa: datas,.
      exemplo: datas.map(() => false),  // executa: exemplo: datas.map(() => false),.
      serie: serieAlertas,  // executa: serie: serieAlertas,.
      ...(primeiro?.alertasDiarios?.limites  // executa: ...(primeiro?.alertasDiarios?.limites.
        ? { limites: primeiro.alertasDiarios.limites }  // executa: ? { limites: primeiro.alertasDiarios.limites }.
        : {}),  // executa: : {}),.
      ...(primeiro?.alertasDiarios?.cores  // executa: ...(primeiro?.alertasDiarios?.cores.
        ? { cores: primeiro.alertasDiarios.cores }  // executa: ? { cores: primeiro.alertasDiarios.cores }.
        : {})  // executa: : {}).
    },  // fecha o bloco iniciado nas linhas anteriores.
    historico: montarHistorico(janelasAlerta, mineradora, metadados),  // histórico completo, sem depender da granularidade do gráfico.
    granularidade: nome,  // executa: granularidade: nome,.
    truncado  // executa: truncado.
  };  // fecha o bloco iniciado nas linhas anteriores.
}  // fecha o bloco iniciado nas linhas anteriores.

module.exports = { agregarDashboard, contarAlertasDoDia };  // executa: module.exports = { agregarDashboard, contarAlertasDoDia };.
