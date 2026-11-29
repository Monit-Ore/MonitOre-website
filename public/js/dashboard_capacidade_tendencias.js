// Fluxo para lembrar na apresentação: API -> torres -> cartões e tabela -> filtro.
// Os valores analíticos chegam calculados da Gold; aqui fazemos contagens e apresentação.
// Converte caracteres especiais em texto seguro antes de inseri-los no HTML.
function escaparHtml(valor) {
  const entidades = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return valor.replace(/[&<>"']/g, (caractere) => entidades[caractere]);
}

function linkDashboardTorre(idTorre) {
  return `./dashboard_torre.html?idTorre=${encodeURIComponent(idTorre)}`;
}

// Reconstrói a tela a partir das torres que o usuário tem permissão para consultar.
function renderizarDashboard(torres, ultimaAtualizacao, mensagemIndisponivel = "") {
  const panoramaAtual = torres;
  // A API envia a data em ISO; a tela mostra dia e hora no fuso de São Paulo.
  const formatoData = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  });
  const atualizacao = document.getElementById("ultima-atualizacao");
  atualizacao.dateTime = ultimaAtualizacao ?? "";
  atualizacao.textContent = ultimaAtualizacao ? formatoData.format(new Date(ultimaAtualizacao)) : "Aguardando leituras";
  const temLeituras = panoramaAtual.some((torre) => ["normal", "atencao", "critico"].includes(torre.situacao));

  const rotulosSituacao = {
    normal: ["Normal", "normal", "fa-circle-check"],
    atencao: ["Em atenção agora", "alerta", "fa-triangle-exclamation"],
    critico: ["Crítico agora", "critico", "fa-circle-exclamation"],
    atencao_prevista: ["Atenção prevista", "prevista", "fa-clock"],
    critico_previsto: ["Crítico previsto", "critica_prevista", "fa-clock"],
    crescimento: ["Crescimento preocupante", "alerta", "fa-arrow-trend-up"],
    pressao: ["Sob pressão", "alerta", "fa-triangle-exclamation"],
    sem_dados: ["Sem dados", "normal sem_monitoramento", "fa-circle-question"],
  };
  // Posições menores aparecem primeiro. Isso ordena eventos; não calcula seu status.
  const ordemSituacoes = ["critico", "atencao", "critico_previsto", "atencao_prevista", "crescimento", "pressao"];
  const formatoNumero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  // Os números já chegam em escala de 0 a 100: 75 vira 75%, sem multiplicar por 100.
  const percentual = (valor) => `${formatoNumero.format(valor)}%`;
  const comSinal = (valor) => `${valor > 0 ? "+" : ""}${formatoNumero.format(valor)}`;
  const prazo = (dias) => `${dias} ${dias === 1 ? "dia" : "dias"}`;

  function classePrevisao(nivel) {
    return nivel === "critico" ? "critico_previsto" : "atencao_prevista";
  }

  function rotuloEvento(evento) {
    const [texto] = rotulosSituacao[evento.tipo];
    return evento.dias ? `${texto} · ${prazo(evento.dias)}` : texto;
  }

  function tagSituacao(evento) {
    const [, classe, icone] = rotulosSituacao[evento.tipo];
    return `<span class="tag_status ${classe}"><i class="fa-solid ${icone}" aria-hidden="true"></i>${rotuloEvento(evento)}</span>`;
  }

  // Desempate: gravidade -> menor prazo -> menor distância do limite -> crescimento.
  function compararPrioridades(a, b) {
    const tipo = a.eventos[0]?.tipo;
    const diferencaDeGravidade = ordemSituacoes.indexOf(tipo) - ordemSituacoes.indexOf(b.eventos[0]?.tipo);
    if (diferencaDeGravidade) return diferencaDeGravidade;

    const previsao = tipo === "atencao" ? "critico_previsto" : tipo;
    const prazoDe = (item) => item.eventos.find((evento) => evento.tipo === previsao)?.dias ?? horizontePrevisao + 1;
    const limite = tipo === "atencao_prevista" ? "atencao" : "critico";
    // Distância em p.p. = limite - consumo atual. Ex.: 90 - 85 = 5 p.p.
    const distancia = (item) => item[limite] - item.atual;
    return prazoDe(a) - prazoDe(b) || distancia(a) - distancia(b) || Number(b.crescente) - Number(a.crescente);
  }

  // flatMap reúne os componentes de todas as torres em uma lista para a tabela.
  // Um componente pode reunir vários eventos: atenção agora e crítico previsto, por exemplo.
  // EXIBIR_TABELA e PRIORIDADE vêm da Gold; o navegador respeita essas decisões.
  const componentesPrioritarios = panoramaAtual.flatMap((torre) => torre.componentes.map((item) => {
    const eventos = (item.previsoes ?? []).map((previsao) => ({ ...previsao, tipo: classePrevisao(previsao.nivel) }));
    if (item.situacao === "atencao" || item.situacao === "critico") eventos.push({ tipo: item.situacao });
    if (item.crescente) eventos.push({ tipo: "crescimento" });
    if (item.sobPressao) eventos.push({ tipo: "pressao" });
    eventos.sort((a, b) => ordemSituacoes.indexOf(a.tipo) - ordemSituacoes.indexOf(b.tipo));
    return { ...item, idTorre: torre.id_torre, torre: torre.nome, eventos };
  })).filter((item) => item.exibirTabela).sort((a, b) =>
    (a.prioridade ?? 99) - (b.prioridade ?? 99) || compararPrioridades(a, b));

  // Nos cartões, coloca primeiro previsão crítica, depois atenção prevista e crescimento.
  function prioridadeNoMapa(torre) {
    if (torre.criticoPrevisto) return 0;
    if (torre.atencaoPrevista) return 1;
    return torre.crescente ? 2 : 3;
  }

  // Monta o cartão de uma torre. Set remove nomes repetidos no resumo dos recursos.
  function cartaoTorre(torre) {
    const [, classe] = rotulosSituacao[torre.situacao];
    const componentes = torre.componentes.filter((item) =>
      item.exibirTabela);
    const detalhe = [...new Set(componentes.map((item) => item.nome))].join(" · ");
    const alertasComponentes = torre.componentes.flatMap((item) => {
      const alertas = [];
      if (item.situacao === "critico" || item.situacao === "atencao") {
        alertas.push({
          texto: `${item.nome} · ${rotulosSituacao[item.situacao][0]}`,
          classe: item.situacao === "critico" ? "texto_critico" : "texto_atencao",
        });
      }
      for (const evento of item.previsoes ?? []) {
        alertas.push({
          texto: `${item.nome} · ${rotuloEvento({ ...evento, tipo: classePrevisao(evento.nivel) })}`,
          classe: evento.nivel === "critico" ? "texto_critico" : "texto_atencao",
        });
      }
      return alertas;
    });
    const resumo = [torre.nome, ...alertasComponentes.map((alerta) => alerta.texto)].join(" · ");
    return `<li><a href="${linkDashboardTorre(torre.id_torre)}" class="torre_status ${classe}" title="${escaparHtml(resumo)}">
      <span class="torre_linha">
        <span class="torre_nome">${escaparHtml(torre.nome)}</span>
        <span class="indicadores_torre" aria-hidden="true">
          ${torre.atencaoPrevista ? '<i class="fa-regular fa-clock texto_atencao" title="Atenção prevista"></i>' : ""}
          ${torre.criticoPrevisto ? '<i class="fa-regular fa-clock texto_critico" title="Crítico previsto"></i>' : ""}
          ${torre.crescente ? '<i class="fa-solid fa-arrow-trend-up"></i>' : ""}
        </span>
      </span>
      ${detalhe ? `<span class="torre_detalhe">${escaparHtml(detalhe)}</span>` : ""}
      <span class="torre_atualizacao">Última leitura <time datetime="${escaparHtml(torre.ultimaLeitura ?? "")}">${torre.ultimaLeitura ? formatoData.format(new Date(torre.ultimaLeitura)) : "Aguardando leituras"}</time></span>
    </a></li>`;
  }

  const mapaTorres = document.getElementById("mapa-torres");
  const torresOrdenadas = [...panoramaAtual].sort((a, b) => prioridadeNoMapa(a) - prioridadeNoMapa(b));
  const mensagensSemAlertas = {
    critico: "Nenhuma torre com alerta crítico no momento.",
    atencao: "Nenhuma torre em atenção no momento.",
    previsao: "Nenhuma torre com previsão de alerta nos próximos 15 dias.",
  };
  // Cada KPI é a quantidade de torres filtradas (torres.length), não de componentes.
  // Críticas: situação atual = crítico. Em atenção: situação atual = atenção.
  // Com previsão: atençãoPrevista OU criticoPrevisto; duas previsões contam uma torre.
  // Uma torre crítica/em atenção também pode estar no grupo de previsão: não some os KPIs
  // para obter o total geral. Sem leituras ou durante erro, o cartão pode mostrar "—".
  mapaTorres.innerHTML = [
    ["critico", "Críticas", "fa-circle-exclamation"],
    ["atencao", "em atenção", "fa-triangle-exclamation"],
    ["previsao", "com previsão de alerta", "fa-clock"],
  ].flatMap(([grupo, titulo, icone]) => {
    const torres = torresOrdenadas.filter((torre) => grupo === "previsao"
      ? torre.atencaoPrevista || torre.criticoPrevisto
      : torre.situacao === grupo);
    const mensagemSemTorres = mensagemIndisponivel || (temLeituras
      ? mensagensSemAlertas[grupo]
      : "Aguardando leituras para exibir as torres desta categoria.");
    return `<article class="grupo_torres indicador_situacao" data-grupo="${grupo}">
      <h2 id="titulo-torres-${grupo}"><i class="fa-solid ${icone}" aria-hidden="true"></i> Torres ${titulo.toLowerCase()}</h2>
      <p class="total_situacao">${!mensagemIndisponivel && (temLeituras || !panoramaAtual.length) ? torres.length : "—"}</p>
      <div class="rolagem_mapa_torres" tabindex="0" role="region" aria-labelledby="titulo-torres-${grupo}">
        ${torres.length ? `<ul class="mapa_torres">${torres.map(cartaoTorre).join("")}</ul>` : `<p class="situacao_vazia">${escaparHtml(mensagemSemTorres)}</p>`}
      </div>
    </article>`;
  }).join("");

  const filtroSituacao = document.getElementById("filtro-situacao");
  const listaPrioridades = document.getElementById("lista-prioridades");
  const regiaoPrioridades = document.getElementById("regiao-prioridades");

  // null = previsão indisponível; [] = nenhum novo limite previsto na janela.
  // Dias vêm prontos da Gold. Uma leitura já crítica não tem próximo nível de alerta.
  function celulaPrevisoes(item) {
    if (item.situacao === "critico") return "Já em crítico — sem próximo nível de alerta.";
    if (item.previsoes === null) return "Previsão indisponível";
    const eventosFuturos = item.eventos.filter((evento) => evento.dias);
    return eventosFuturos.length
      ? `<div class="previsoes_prioridade">${eventosFuturos.map(tagSituacao).join("")}</div>`
      : "Nenhum novo limite previsto em 15 dias.";
  }

  function linhaPrioridade(item) {
    // VARIACAO_PP = média da semana atual - média das quatro semanas anteriores.
    // Ex.: 70% - 60% = +10 p.p. (pontos percentuais). A tela só formata o resultado.
    // As médias são produzidas pelo tratamento externo, não por esta função.
    const variacao = Number.isFinite(item.variacao) ? `${comSinal(item.variacao)} p.p.` : "—";
    return `<tr>
      <th scope="row"><a href="${linkDashboardTorre(item.idTorre)}" class="nome_torre_prioridade">${escaparHtml(item.torre)}</a>
        <span class="sub_item">${escaparHtml(item.nome)}${item.pc ? " · " + escaparHtml(item.pc) : ""}</span></th>
      <td>${variacao}</td>
      <td><span class="texto_atencao">Atenção: ${percentual(item.atencao)}</span>
        <span class="sub_item texto_critico">Crítico: ${percentual(item.critico)}</span></td>
      <td>${tagSituacao({ tipo: item.situacao })}<span class="sub_item">${leituraValida(item.atual) ? percentual(item.atual) + " na última leitura" : "Sem leitura disponível"}</span>
        ${item.crescente ? '<span class="sub_item texto_atencao">Crescimento preocupante</span>' : ""}
        ${item.sobPressao ? '<span class="sub_item texto_atencao">Sob pressão</span>' : ""}</td>
      <td>${celulaPrevisoes(item)}</td>
    </tr>`;
  }

  // O filtro mantém componentes com o evento escolhido, sem recalcular os indicadores.
  function prioridadesFiltradas() {
    const situacao = filtroSituacao.value;
    const componentesFiltrados = componentesPrioritarios.filter((item) =>
      situacao === "todas" || item.eventos.some((evento) => evento.tipo === situacao));
    // A torre com o componente mais prioritário vem primeiro, seguida de seus demais alertas.
    // Agrupa por ID: torres com o mesmo nome continuam separadas, inclusive ao filtrar.
    const porTorre = new Map();
    for (const item of componentesFiltrados) {
      if (!porTorre.has(item.idTorre)) porTorre.set(item.idTorre, []);
      porTorre.get(item.idTorre).push(item);
    }
    return [...porTorre.values()].flat();
  }

  // Atualiza apenas as linhas da tabela e volta a rolagem ao início após filtrar.
  function renderizarPrioridades() {
    const encontradas = prioridadesFiltradas();
    const mensagem = mensagemIndisponivel || (temLeituras
      ? filtroSituacao.value === "todas"
        ? "Nenhum alerta para exibir no momento."
        : "Nenhum alerta corresponde ao filtro selecionado neste momento."
      : "Aguardando leituras para exibir os alertas.");
    listaPrioridades.innerHTML = encontradas.length ? encontradas.map(linhaPrioridade).join("") :
      `<tr><td colspan="5" class="sem_prioridades">${escaparHtml(mensagem)}</td></tr>`;
    regiaoPrioridades.scrollTop = 0;
  }

  filtroSituacao.onchange = renderizarPrioridades;
  renderizarPrioridades();

}

// Menu controlado por global.js.
// Dados de identificação para o menu; a autorização real da API usa a sessão do servidor.
const nomeUsuario = sessionStorage.getItem("NOME_USUARIO")?.trim();
const cargoUsuario = sessionStorage.getItem("CARGO_USUARIO")?.trim();

if (nomeUsuario) {
  document.getElementById("nome_usuario").textContent = nomeUsuario;
  document.getElementById("cargo_usuario").textContent = cargoUsuario || "";
  document.getElementById("avatar_usuario").textContent = nomeUsuario
    .split(/\s+/)
    .slice(0, 2)
    .map((parte) => parte[0].toUpperCase())
    .join("");
}

document.getElementById("botao_sair").addEventListener("click", () => {
  sessionStorage.clear();
  window.location.href = "./login.html";
});

// Faz uma consulta ao abrir a página. Não há atualização periódica neste arquivo.
// A rota completa combina /dashboard (app.js) com /capacidade (arquivo de rotas).
async function carregarDashboard() {
  const estado = document.getElementById("estado-dashboard");
  renderizarDashboard([], null, "Carregando torres…");
  try {
    const resposta = await fetch("/dashboard/capacidade", { cache: "no-store" });
    if (resposta.status === 401) {
      renderizarDashboard([], null, "Entre novamente para carregar as torres.");
      estado.textContent = "";
      estado.hidden = true;
      return;
    }
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error(dados.mensagem || "Falha ao consultar a dashboard");
    renderizarDashboard(dados.torres, dados.ultimaAtualizacao);
    estado.textContent = dados.torres.length
      ? dados.torres.length + " torres disponíveis. " + (dados.mensagem || "")
      : "Nenhuma torre disponível para seu usuário.";
  } catch (erro) {
    renderizarDashboard([], null, "Não foi possível carregar as torres.");
    console.error("Erro ao carregar a dashboard:", erro);
    estado.textContent = erro.message;
  }
}

carregarDashboard();

// Ocultar/mostrar os cartões muda só a visibilidade; os dados continuam os mesmos.
const botaoKpis = document.getElementById("alternar-kpis");
const indicadoresOperacionais = document.getElementById("indicadores-operacionais");

botaoKpis.addEventListener("click", () => {
  indicadoresOperacionais.hidden = !indicadoresOperacionais.hidden;
  botaoKpis.setAttribute("aria-expanded", String(!indicadoresOperacionais.hidden));
  botaoKpis.textContent = indicadoresOperacionais.hidden ? "Visualizar KPIs" : "Ocultar KPIs";
});
