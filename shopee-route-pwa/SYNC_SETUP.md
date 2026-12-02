# Configuração da sincronização do Shopee Route

1. Crie um projeto Firebase dedicado ao Shopee Route (não reutilize o projeto de licenças do Gama Drive).
2. Em **Authentication → Sign-in method**, habilite **Anonymous**.
3. Crie um **Realtime Database** e copie a URL do banco.
4. Em **Configurações do projeto → Seus apps**, registre um aplicativo Web e copie a configuração SDK.
5. No Realtime Database → **Rules**, publique o conteúdo de `database.rules.json` desta pasta.

## Conectar os aparelhos
1. No primeiro celular, abra **Trabalhar em dois celulares** e expanda **Configurar conexão Firebase**.
2. Cole o JSON de configuração Web e toque em **Salvar configuração**.
3. Toque em **Gerar link para compartilhar esta rota** e envie o link ao segundo celular.
4. Abra o link no segundo celular. Ele carrega a rota e recebe as alterações em tempo real.

O link contém a configuração Web (pública) e uma chave aleatória de 256 bits no fragmento da URL. O fragmento não é enviado ao servidor do site. **Qualquer pessoa com o link poderá ler e alterar a rota**; não o publique. Para revogar o acesso, exclua `sharedRoutes/{chave}` no Realtime Database.

O progresso e as alterações são mantidos localmente offline e enviados quando a conexão voltar. Alterações em registros diferentes são mescladas por identificador. Se duas pessoas alterarem o mesmo registro ao mesmo tempo, prevalece a última gravação. Chaves Geoapify/Google Maps permanecem locais em cada aparelho.
