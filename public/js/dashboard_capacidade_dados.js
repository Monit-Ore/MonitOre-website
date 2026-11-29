// As análises e previsões são calculadas pelo tratamento na camada Gold.
// Este arquivo só define o horizonte apresentado e verifica leituras para exibição.
// 15 é a janela máxima de previsão em dias; não é uma taxa de crescimento.
const horizontePrevisao = 15;
// Uma leitura válida precisa ser um número finito entre 0% e 100%, inclusive.
// null significa ausência de leitura; não deve ser apresentado como consumo zero.
function leituraValida(valor) {
  return Number.isFinite(valor) && valor >= 0 && valor <= 100;
}