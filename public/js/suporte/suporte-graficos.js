import { estado } from "./suporte-estado.js";

// Sem destruir, cada recarregamento deixaria um gráfico antigo preso no canvas.
function destruirGraficos() {
  [estado.graficoTendencia, estado.graficoSla, estado.graficoCapacidade].forEach((grafico) => {
    if (grafico && typeof grafico.destroy === "function") grafico.destroy();
  });

  estado.graficoTendencia = null;
  estado.graficoSla = null;
  estado.graficoCapacidade = null;
}

function criarGraficos(dados) {
  if (typeof Chart === "undefined") return;

  const css = getComputedStyle(document.documentElement);
  const ler = (nome, padrao) => css.getPropertyValue("--dash-" + nome).trim() || padrao;
  const tema = {
    destaque: ler("destaque", "#ffdc57"),
    atencao: ler("atencao", "#ffd000"),
    critico: ler("critico", "#ff737b"),
    informacao: ler("informacao", "#4199ed"),
    texto: ler("texto", "#f6f7fa"),
    textoSecundario: ler("texto-secundario", "#b4bac7"),
    grade: ler("borda", "#363b48"),
    preenchimentoSla: "rgba(" + ler("atencao-rgb", "255, 208, 0") + ", 0.12)"
  };

  Chart.defaults.color = tema.textoSecundario;
  Chart.defaults.font.family = ler("fonte", "Arial, sans-serif");
  Chart.defaults.font.size = parseFloat(ler("fonte-grafico", "12px"));
  Object.assign(Chart.defaults.plugins.tooltip, {
    backgroundColor: ler("card", "#1c1e25"),
    titleColor: tema.texto,
    bodyColor: tema.texto,
    borderColor: ler("borda-controle", "#4c5362"),
    borderWidth: 1
  });
  criarGraficoTendencia(dados.serie_temporal, tema);
  criarGraficoSla(dados.tendencia_sla, dados.indicadores.cumprimento_sla.meta_percentual, tema);
  criarGraficoCapacidade(dados.capacidade_da_equipe, tema);
}

function criarGraficoTendencia(serie, tema) {
  const datas = serie.map((item) =>
    new Date(item.data + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
  );
  const entradas = serie.map((item) => item.chamados_recebidos);
  const resolvidos = serie.map((item) => item.chamados_resolvidos);

  document.getElementById("total_recebidos").textContent =
    entradas.reduce((a, b) => a + b, 0) + " entradas";
  document.getElementById("total_resolvidos").textContent =
    resolvidos.reduce((a, b) => a + b, 0) + " resoluções";

  estado.graficoTendencia = new Chart(document.getElementById("grafico_tendencia"), {
    type: "line",
    data: {
      labels: datas,
      datasets: [
        {
          label: "Entradas",
          data: entradas,
          borderColor: tema.destaque,
          backgroundColor: tema.destaque,
          borderWidth: 2.5,
          pointBackgroundColor: tema.destaque,
          pointBorderColor: tema.destaque,
          pointRadius: 3,
          pointHoverRadius: 5,
          tension: 0.2
        },
        {
          label: "Resoluções",
          data: resolvidos,
          borderColor: tema.informacao,
          backgroundColor: tema.informacao,
          borderWidth: 2.5,
          pointBackgroundColor: tema.informacao,
          pointBorderColor: tema.informacao,
          pointRadius: 3,
          pointHoverRadius: 5,
          tension: 0.2
        }
      ]
    },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { position: "bottom", labels: { boxWidth: 12, usePointStyle: true, pointStyle: "line" } } },
      scales: {
        x: {
          grid: { color: tema.grade },
          ticks: { color: tema.textoSecundario }
        },
        y: {
          beginAtZero: true,
          grid: { color: tema.grade },
          ticks: { color: tema.textoSecundario }
        }
      }
    }
  });
}

function criarGraficoSla(tendencia, meta, tema) {
  const pontos = tendencia.map((item) =>
    new Date(item.data + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
  );
  const percentuais = tendencia.map((item) => item.percentual);
  const media = Math.round(percentuais.reduce((soma, valor) => soma + valor, 0) / percentuais.length);

  document.getElementById("media_sla").textContent = "Média do período: " + media + "%";

  estado.graficoSla = new Chart(document.getElementById("grafico_sla"), {
    type: "line",
    data: {
      labels: pontos,
      datasets: [
        {
          label: "Cumprimento",
          data: percentuais,
          borderColor: tema.atencao,
          backgroundColor: tema.preenchimentoSla,
          fill: true,
          tension: 0.25,
          pointRadius: 3
        },
        {
          label: "Meta " + meta + "%",
          data: tendencia.map(() => meta),
          borderColor: tema.critico,
          borderDash: [5, 5],
          pointRadius: 0,
          tension: 0
        }
      ]
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { position: "bottom", labels: { boxWidth: 12, usePointStyle: true, pointStyle: "line" } },
        tooltip: {
          callbacks: {
            label: (contexto) => {
              if (contexto.datasetIndex === 1) return "Meta: " + contexto.parsed.y + "%";
              const ponto = tendencia[contexto.dataIndex];
              return "Cumprimento: " + contexto.parsed.y + "% · " +
                ponto.resolvidos_no_prazo + " de " + ponto.total_elegiveis + " chamados";
            }
          }
        }
      },
      scales: {
        x: { grid: { color: tema.grade } },
        y: {
          min: 0,
          max: 100,
          grid: { color: tema.grade },
          ticks: { callback: (valor) => valor + "%" }
        }
      }
    }
  });
}

function criarGraficoCapacidade(equipe, tema) {
  estado.equipeDoGraficoCapacidade = equipe;
  estado.graficoCapacidade = new Chart(document.getElementById("grafico_capacidade"), {
    type: "bar",
    data: {
      labels: equipe.map((item) => item.responsavel),
      datasets: [
        {
          label: "Crítica",
          data: equipe.map((item) => item.chamados_prioridade_critica),
          backgroundColor: tema.critico,
          borderColor: tema.critico,
          borderRadius: 3
        },
        {
          label: "Alta",
          data: equipe.map((item) => item.chamados_prioridade_alta),
          backgroundColor: tema.atencao,
          borderColor: tema.atencao,
          borderRadius: 3
        },
        {
          label: "Demais prioridades",
          data: equipe.map((item) => item.chamados_demais_prioridades),
          backgroundColor: "#87909b",
          borderColor: "#87909b",
          borderRadius: 3
        }
      ]
    },
    options: {
      indexAxis: "y",
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: {
          stacked: true,
          beginAtZero: true,
          grid: { color: tema.grade },
          ticks: { color: tema.textoSecundario }
        },
        y: {
          stacked: true,
          grid: { display: false },
          ticks: {
            color: (context) =>
              equipe[context.index]?.responsavel === "Sem responsável" ? tema.atencao : tema.texto,
            font: { size: 10 }
          }
        }
      }
    }
  });
}

function alternarPrioridadesCriticas() {
  const botao = document.getElementById("botao_so_criticos");
  const mostrarSoAltaECritica = botao.getAttribute("aria-pressed") !== "true";

  botao.setAttribute("aria-pressed", mostrarSoAltaECritica);
  botao.classList.toggle("ativo", mostrarSoAltaECritica);

  const equipeVisivel = mostrarSoAltaECritica
    ? estado.equipeDoGraficoCapacidade.filter((item) =>
        item.chamados_prioridade_critica + item.chamados_prioridade_alta > 0
      )
    : estado.equipeDoGraficoCapacidade;

  estado.graficoCapacidade.data.labels = equipeVisivel.map((item) => item.responsavel);
  estado.graficoCapacidade.data.datasets[0].data = equipeVisivel.map((item) => item.chamados_prioridade_critica);
  estado.graficoCapacidade.data.datasets[1].data = equipeVisivel.map((item) => item.chamados_prioridade_alta);
  estado.graficoCapacidade.data.datasets[2].hidden = mostrarSoAltaECritica;
  estado.graficoCapacidade.update();
}

export {
  destruirGraficos,
  criarGraficos,
  alternarPrioridadesCriticas,
};