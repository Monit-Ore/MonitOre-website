// Cache local e temporário do processo Node. Não exige Redis nem banco.
// Para que serve: evita reler o mesmo latest.json e a mesma dashboard em poucos segundos.
// some ao reiniciar o Node; chaves são agrupadas em janelas de 5 min pelo controller.
const itens = new Map();  // declara a constante itens com o valor indicado.
const LIMITE_ITENS = 200;  // declara a constante LIMITE_ITENS com o valor indicado.

function obter(chave) {  // define obter: devolve o valor em memória se ainda não expirou.
  const item = itens.get(chave);  // declara a constante item com o valor indicado.
  if (!item) return null;  // se a condição for verdadeira, executa o bloco abaixo.

  if (item.expiraEm <= Date.now()) {  // se a condição for verdadeira, executa o bloco abaixo.
    itens.delete(chave);  // executa: itens.delete(chave);.
    return null;  // devolve o valor indicado para quem chamou.
  }  // fecha o bloco iniciado nas linhas anteriores.

  return item.valor;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function guardar(chave, valor, duracaoMs) {  // define guardar: guarda o valor com validade e limita o cache a 200 itens.
  // Evita crescimento indefinido em um servidor que fica muito tempo ligado.
  if (itens.size >= LIMITE_ITENS) {  // se a condição for verdadeira, executa o bloco abaixo.
    const primeiraChave = itens.keys().next().value;  // declara a constante primeiraChave com o valor indicado.
    if (primeiraChave !== undefined) itens.delete(primeiraChave);  // se a condição for verdadeira, executa o bloco abaixo.
  }  // fecha o bloco iniciado nas linhas anteriores.

  itens.delete(chave);  // executa: itens.delete(chave);.
  itens.set(chave, {  // executa: itens.set(chave, {.
    valor,  // executa: valor,.
    expiraEm: Date.now() + duracaoMs,  // executa: expiraEm: Date.now() + duracaoMs,.
  });  // fecha o bloco iniciado nas linhas anteriores.
  return valor;  // devolve o valor indicado para quem chamou.
}  // fecha o bloco iniciado nas linhas anteriores.

function limpar() {  // define limpar: esvazia o cache (usado em testes).
  itens.clear();  // executa: itens.clear();.
}  // fecha o bloco iniciado nas linhas anteriores.

module.exports = { obter, guardar, limpar };  // executa: module.exports = { obter, guardar, limpar };.
