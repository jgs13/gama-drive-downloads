# Shopee Route conectado ao Gama Drive

O Shopee Route usa a mesma conta Firebase e a mesma licença do Gama Drive. Não existe cadastro separado, senha adicional, link compartilhado permanente ou Firebase novo.

## Como conectar cada celular

1. Entre no Gama Drive usando a conta que possui a licença ativa.
2. Abra **Mais → Shopee Route**.
3. O Gama Drive gera um código temporário de uso único e abre o Shopee Route já autenticado.
4. Repita o processo no outro celular, entrando no Gama Drive com a mesma conta.
5. Depois da conexão, os pacotes, a rota ativa e o histórico são sincronizados automaticamente.

O código de conexão expira em 2 minutos e só pode ser usado uma vez. A sessão do Shopee Route é vinculada ao mesmo UID da conta Gama Drive. O servidor valida a licença ativa em cada operação de sincronização.

## Dados e funcionamento

- Os dados locais existentes são preservados na primeira conexão e mesclados com os dados da conta.
- A sincronização funciona em segundo plano enquanto houver internet.
- Sem internet, as alterações continuam salvas no aparelho e são enviadas quando a conexão voltar.
- Alterações em registros diferentes são mescladas. Se dois aparelhos alterarem o mesmo registro ao mesmo tempo, a sincronização usa a última gravação recebida para aquele registro.
- A sincronização é independente das chaves Geoapify e Google Maps, que continuam locais em cada aparelho.
- O Gama Drive continua mantendo seus próprios lançamentos no armazenamento local. Esta integração sincroniza os dados do Shopee Route.

## Implantação e validação

O backend https://gama-admin.vercel.app/api/client precisa receber as novas ações createShopeeRouteHandoff, redeemShopeeRouteHandoff e syncShopeeRoute. O deploy do backend e a atualização do Gama Drive devem estar disponíveis antes de testar o fluxo completo.

A sincronização deve ser testada com dois celulares usando a mesma conta, incluindo importação, edição, conclusão de entregas, exclusão, modo offline e reconexão. Não considerar a integração pronta para produção antes desses testes.
