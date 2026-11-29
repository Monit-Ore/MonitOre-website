var dashboardProcessosService = {
    async carregarProcessos() {
        return apiService.getJson("/dashboard-processos/processos");
    },

    async gerarRelatorio(inicio, fim) {
        const resposta = await fetch("/dashboard-processos/relatorio", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ inicio, fim }),
        });

        if (!resposta.ok) {
            let mensagem = `Falha ao gerar o relatório (HTTP ${resposta.status}).`;
            try {
                const dados = await resposta.json();
                if (dados && dados.mensagem) mensagem = dados.mensagem;
            } catch (_) {
                // resposta sem corpo JSON
            }
            throw new Error(mensagem);
        }

        return resposta.blob();
    },

    async listarMineradoras(idUsuario) {
        return apiService.getJson(
            `/empresas/mineradoras/${encodeURIComponent(idUsuario || "")}`
        );
    },

    async qtdTorresAtivas(idUsuario, mineradora) {
        const filtroMineradora = mineradora && mineradora !== "-"
            ? `?mineradora=${encodeURIComponent(mineradora)}`
            : "";

        return apiService.getJson(
            `/torres/qtdTorresAtivas/${encodeURIComponent(idUsuario || "")}${filtroMineradora}`
        );
    },

    async listarTorresDisponiveis(idUsuario, mineradora) {
        const filtroMineradora = mineradora && mineradora !== "-"
            ? `?mineradora=${encodeURIComponent(mineradora)}`
            : "";

        return apiService.getJson(
            `/torres/disponiveis/${encodeURIComponent(idUsuario || "")}${filtroMineradora}`
        );
    },
};
