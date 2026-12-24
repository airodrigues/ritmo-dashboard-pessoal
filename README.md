# ![Ritmo](./.github/capa.jpg)

O Ritmo reúne o histórico do Garmin Connect, as medições de composição corporal e a previsão do tempo em um painel de acesso individual. A proposta é acompanhar a preparação para uma meia maratona e escolher um bom horário para o próximo treino.

**React · Vite · Recharts · Hono · Cloudflare D1**

## Como os dados chegam ao painel

- [Treinos](worker/garmin.ts) — Integração com o Garmin Connect.
- [Clima](worker/weather.ts) — Consulta à previsão do Open-Meteo.
- [Armazenamento](worker/database.ts) e [acesso](worker/auth.ts) — Organização dos registros e controle de acesso à instalação.

Para explorar o projeto, use dados de teste. Mantenha credenciais e exportações pessoais fora do repositório.

## Desenvolvimento local

Requer Node.js 22.12 ou posterior e npm. No Windows, use `npm.cmd` se o PowerShell bloquear `npm.ps1`.

```sh
npm ci
npm run db:local
npm run senha
npm run dev
```

Abra `http://127.0.0.1:5173/` e entre com a senha do proprietário. Em uma instalação nova, o painel começa em modo demonstração. Atividades e saúde são fictícias nesse modo. As alterações feitas em medições, provas e treinos fictícios ficam no navegador, separadas da base real. O clima usa o Open-Meteo quando disponível. A interface identifica a previsão simulada quando a demonstração usa a alternativa local.

```sh
npm run typecheck
npm test
```

Os testes constroem o Worker, inicializam um D1 descartável e exercitam login, bloqueio anônimo, saída, limite de tentativas, origem das escritas, sincronização com resposta Garmin simulada, pausa e retomada, importação repetida, medições e vínculo de treino. `npm run build` gera o Worker e os assets de produção sem o arquivo de credenciais locais. `npm run preview` prepara uma prévia separada para loopback usando a configuração local.

### Alterar a senha

Rode `npm run senha` no terminal e digite a nova senha duas vezes. A digitação fica oculta. O comando atualiza somente o verificador `RITMO_AUTH` em `.dev.vars`. Reinicie o servidor local se ele não recarregar a configuração. A senha nova invalida as sessões anteriores. Caso queira uma senha inicial aleatória em uma instalação nova, rode `npm run senha -- --inicial`.

O Ritmo tem um único acesso, sem cadastro. A senha é derivada no navegador, e o servidor valida o resultado e limita tentativas. As sessões são guardadas no D1 como identificadores protegidos, expiram após 12 horas e são revogadas pelo botão **Sair**.

## Testar com seu Garmin

1. Se `.dev.vars` ainda não existir, copie `.dev.vars.example` para `.dev.vars` e configure uma senha com `npm run senha`.
2. Defina `DATA_MODE=live`. Informe `GARMIN_PERSONAL_API_KEY` somente nesse arquivo local ignorado pelo Git. A chave deve ser a do [Garmin Connect Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/). Revise os termos aplicáveis ao uso e à retenção dos dados antes de ativar a ingestão real.
3. Reinicie `npm run dev`. Em Configurações, use **Sincronizar agora** para buscar um lote de atividades. As outras fontes avançam pela execução agendada. Confira as datas e métricas retornadas antes de considerar a conexão validada.

O botão manual prioriza atividades dos últimos 30 dias. O cron roda a cada hora e alterna atividades recentes e antigas com resumo diário, sono, HRV e VO₂ máx. geral. Um lote busca até 20 atividades ou uma semana de uma fonte de saúde. O progresso é confirmado com a gravação dos dados. Configure `GARMIN_HISTORY_FROM=AAAA-MM-DD` no ambiente se quiser definir o início da busca histórica. Sem esse valor, o limite de atividades é inferido pela atividade mais antiga retornada e a busca de saúde verifica até um ano antes dela. Confira a cobertura efetiva em **Configurações**.

`SYNC_DAILY_WRITE_BUDGET` controla a estimativa diária de escritas da sincronização, com valor inicial de 1.500. O Worker adia novas execuções se atingir o teto interno ou receber erro de cota. A estimativa cobre as operações de sincronização desse Worker. Consulte as métricas de Workers e D1 para o consumo da conta e confirme com dados representativos que CPU, memória e subrequisições cabem no Free. Se um isolate for encerrado antes de gravar, a reserva vence em dois minutos e a próxima execução reduz o lote e retoma a partir do último checkpoint. [Limites de Workers](https://developers.cloudflare.com/workers/platform/limits/) · [Cotas D1](https://developers.cloudflare.com/d1/platform/pricing/)

## Publicação privada no Cloudflare Workers

1. Caso a CLI ainda esteja desconectada, rode `npx wrangler login`. Crie a base com `npx wrangler d1 create ritmo`. Em `wrangler.jsonc`, substitua o `database_id` de desenvolvimento pelo ID retornado e aplique `npm run db:remote`.
2. Defina o hostname HTTPS desejado e mantenha previews desabilitados. A tela de entrada fica acessível e a API fornece os dados somente após o login do Ritmo. Use `DATA_MODE=live` em `vars` quando a base real estiver pronta.
3. Troque a senha inicial local com `npm run senha`. Rode `npm run deploy` e `npm run senha:cloudflare` para enviar ao Worker o mesmo verificador da senha local, via entrada padrão do Wrangler. Configure a chave Garmin interativamente com `npx wrangler secret put GARMIN_PERSONAL_API_KEY`. Consulte a [documentação de secrets do Worker](https://developers.cloudflare.com/workers/configuration/secrets/).
4. Abra a URL HTTPS, confirme que uma sessão anônima vê a tela de login e que a API recusa consultas aos registros. Entre com a senha local e confira o painel. Ao alterar a senha depois da publicação, rode `npm run senha:cloudflare` novamente para aplicar a mudança também no Worker.

## Importação, exportação e recuperação

- Em **Atividades → Importar CSV**, selecione o CSV exportado da lista de atividades do Garmin Connect e confirme as unidades. A prévia valida datas e campos e o envio grava dez linhas por vez. CSV sem fuso é interpretado em `America/Sao_Paulo`. Consulte o resumo de linhas puladas antes de repetir um arquivo. A identificação estável do Garmin é preservada quando está disponível.
- Em **Composição corporal → Importar Fitdays**, selecione o arquivo original exportado pelo app. A leitura detecta CSV de texto e planilhas Excel, inclusive quando o Fitdays grava Excel com a extensão `.csv`. Confira a prévia e confirme o envio ao D1. O histórico preserva as colunas originais e pode ser filtrado por fonte e período. A tela inclui composição corporal, indicadores da balança, regiões do corpo e séries de impedância. Na lista, abra a data da medição para ver o registro original.
- Reimportar um arquivo idêntico não duplica medições. Se uma entrada manual do Fitdays já usa a mesma data e hora, a importação complementa os campos ausentes e anexa os valores originais. Se uma entrada já importada divergir, o app informa o conflito e conserva o registro salvo. **Nova medição** continua disponível para lançamentos manuais com vírgula decimal.
- Use **Configurações → Exportar JSON** para uma cópia portátil. Para recuperação integral, faça backup SQL regularmente e guarde-o fora da conta Cloudflare em um local privado. Teste o backup em uma base vazia separada antes de usar a restauração em produção.

```sh
npx wrangler d1 export ritmo --remote --output ./backup-ritmo.sql
npx wrangler d1 execute ritmo-recuperacao --remote --file ./backup-ritmo.sql
```

Mantenha os backups fora do repositório. Consulte [Exportação e importação D1](https://developers.cloudflare.com/d1/best-practices/import-export-data/) e [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) para recuperação dentro da janela do plano.

## Escopo desta versão

A primeira versão inclui resumos Garmin e zonas, atividades e detalhes de demonstração, calendário semanal, vinculação de sessões, medições manuais e previsão com janelas sugeridas. A Garmin real precisa ser validada com o secret do proprietário. Importação de FIT, séries GPS, comparação entre ciclos, clima histórico, Finanças e Trabalho pertencem às próximas etapas descritas no [prompt do produto](PROMPT-DASHBOARD-PESSOAL.md).

---

[Mais projetos de Alexandre Iglesias Rodrigues](https://github.com/airodrigues)
