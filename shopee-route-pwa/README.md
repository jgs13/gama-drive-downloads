# Shopee Route PWA

Aplicativo web instalável para organizar entregas Shopee em Anápolis-GO.

## Publicação
O site é publicado separadamente do Gama Drive, a partir da pasta `shopee-route-pwa`, via GitHub Pages.

## Recursos
- Importação de planilha .xlsx com os 10 cabeçalhos Shopee.
- Contagem de pacotes e agrupamento de endereços iguais.
- Inclusão manual com sugestões automáticas de endereço via Geoapify.
- Geocodificação dos endereços selecionados, com bairro, CEP e coordenadas.
- Validação geográfica em Anápolis-GO, sem exibição de mapa.
- Exportação Excel com uma linha por pacote e cabeçalhos Shopee.
- Exportação CSV agrupada para importação no Circuit.
- Dados salvos localmente no aparelho.

## Configuração da pesquisa de endereços
- Crie uma conta gratuita em https://myprojects.geoapify.com/ e copie a API key do projeto.
- Abra Shopee Route, expanda “Configurar pesquisa de endereços”, cole a chave e toque em “Salvar”.
- A chave fica armazenada somente no armazenamento local do navegador/aparelho.
- O plano gratuito informa 3.000 créditos por dia; cada consulta de autocomplete consome 1 crédito. O uso comercial exige atribuição Geoapify e OpenStreetMap.

## Privacidade
A planilha modelo original não é publicada: ela continha dados de entregas reais. O Excel exportado é gerado no próprio navegador, mantendo os cabeçalhos originais e sem incluir dados de clientes no repositório.
