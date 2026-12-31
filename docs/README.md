# @assinafy/sdk — Manual completo

*Português · [Read in English](README.en.md) · [Visão geral](../README.md)*

SDK oficial em TypeScript para a [API Assinafy](https://api.assinafy.com.br/v1/docs) — plataforma
brasileira de assinatura eletrônica de documentos.

Mapeia as 175 operações do documento OpenAPI oficial (170 com métodos no SDK; a troca da sessão
incorporada e quatro rotas de login/senha pertencem ao app da Assinafy):
contas, aplicações OAuth 2.1,
usuários, documentos, assignments, envelopes, assinatura incorporada, times, signatários, fluxos do lado
do signatário, gestão do ciclo de vida de contratos (CLM), templates, tags,
campos, webhooks, identidade visual, identidade da conta, uso do plano, política de notificações, estatísticas e o fluxo de alto nível
`uploadAndRequestSignatures`. Cinco rotas adicionais de gestão de templates usadas por integrações
existentes e dois helpers de URL de navegador são mantidos por compatibilidade.

O mapa operação a operação está em [API_COVERAGE.md](API_COVERAGE.md); as variações de
requisição e resposta aceitas pelo SDK, em [COMPATIBILITY.md](COMPATIBILITY.md).

## Sumário

Este documento vai da instalação ao fluxo completo de assinatura e, depois, ao detalhe de cada
recurso. Leia na ordem na primeira vez; use como referência depois.

**Preparação** — [Requisitos](#requisitos) · [Instalação](#instalação) ·
[Início rápido](#início-rápido) · [Autenticação](#autenticação) ·
[Aplicações OAuth](#aplicações-oauth) · [Configuração](#configuração)
([limite de requisições](#limite-de-requisições), [fábricas](#fábricas)) ·
[Cobertura de endpoints](#cobertura-de-endpoints)

**O fluxo ponta a ponta** — [Ciclo de vida do documento](#ciclo-de-vida-do-documento):
[seleção do workspace](#1-selecione-o-workspace) → [envio do PDF](#2-envie-o-pdf) →
[signatários](#3-crie-ou-reaproveite-os-signatários-por-e-mail) →
[orçamento e pedido de assinatura](#4-orce-depois-peça-as-assinaturas) →
[o lado do signatário](#5-conclua-o-fluxo-do-signatário-por-e-mail) →
[conclusão e artefatos](#6-acompanhe-a-conclusão-e-baixe-os-artefatos)

**Detalhe por recurso** — [Referência de recursos](#referência-de-recursos):
[documentos](#documentos) · [signatários](#signatários) · [assignments](#assignments) ·
[retenção de documentos](#retenção-de-documentos) · [gestão do ciclo de vida de contratos](#gestão-do-ciclo-de-vida-de-contratos-clm) ·
[ramos pagos de assinatura](#ramos-pagos-de-assinatura) · [envelopes](#envelopes) ·
[assinatura incorporada](#assinatura-incorporada) · [templates](#templates) · [tags](#tags) ·
[workspaces](#workspaces) · [times](#times) · [definições de campo](#definições-de-campo) ·
[usuário autenticado](#usuário-autenticado) · [webhooks](#webhooks)
([verificação](#verificação-de-webhooks)) ·
[endpoints do signatário](#endpoints-do-signatário)

**O restante** — [Helper de alto nível](#helper-de-alto-nível) · [Erros](#erros) ·
[Host da API](#host-da-api) · [Desenvolvimento](#desenvolvimento) · [Licença](#licença)

## Requisitos

- Node.js 22+ (usa as APIs nativas `FormData` / `Blob` para upload). Os imports CJS e ESM
  empacotados são testados no 22 e 24 (LTS de manutenção) e 26 (LTS ativo). O Node 20
  chegou ao fim da vida em abril de 2026 e não é suportado.
- ou Bun 1.4.5 (versão fixada no desenvolvimento e na CI)
- HTTPS com TLS 1.2 ou superior, exigido pela API; o Node.js 22+ e o Bun já negociam isso por padrão

## Instalação

```bash
npm install @assinafy/sdk
# ou
bun add @assinafy/sdk
```

O pacote é publicado no [npmjs.com](https://www.npmjs.com/package/@assinafy/sdk) e no
[GitHub Packages](https://github.com/assinafy/typescript-sdk/packages). Para instalar do GitHub
Packages, adicione ao seu `.npmrc`:

```
@assinafy:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

## Início rápido

```ts
import { AssinafyClient } from '@assinafy/sdk';

const baseUrl = process.env.ASSINAFY_BASE_URL ?? 'https://api.assinafy.com.br/v1';
const client = new AssinafyClient({
  apiKey: process.env.ASSINAFY_API_KEY!,
  accountId: process.env.ASSINAFY_ACCOUNT_ID!,
  baseUrl,
});

const resultado = await client.uploadAndRequestSignatures({
  source: { filePath: './contrato.pdf' },
  signers: [
    { name: 'Signatário Exemplo A', email: 'signatario-a@exemplo.com.br' },
    { name: 'Signatário Exemplo B', email: 'signatario-b@exemplo.com.br' },
  ],
  message: 'Por favor, assine este contrato',
});

console.log('ID do documento:', resultado.document.id);
console.log('ID do assignment:', resultado.assignment.id);
```

Esse caminho usa verificação e notificação por e-mail para todos os signatários. WhatsApp e
certificado digital ICP-Brasil têm pré-requisitos e custos próprios — veja
[Ramos pagos de assinatura](#ramos-pagos-de-assinatura) antes de habilitar qualquer um dos dois.

## Autenticação

O SDK se autentica com uma chave de API ou um token de acesso OAuth. A escolha depende de **em qual
workspace** você está agindo.

| Credencial | Age sobre | Use quando |
| --- | --- | --- |
| `apiKey` (`X-Api-Key`) | **Seu próprio** workspace | Você automatiza a sua conta. Recomendada para serviços de back-end. O usuário cria a chave logado no app da Assinafy. |
| `token` (`Authorization: Bearer`) | O workspace **de outra pessoa**, com autorização dela | Você constrói um app que outras pessoas conectam: um token de acesso OAuth. Veja [Aplicações OAuth](#aplicações-oauth). |

Login, senha, dois fatores e gestão de chaves de API pertencem ao app da Assinafy; o SDK não os expõe.

Prefira `apiKey` para integração servidor a servidor — corresponde ao header `X-Api-Key`
recomendado pela Assinafy.

```ts
// Preferido: header X-Api-Key
new AssinafyClient({ apiKey: 'k_xxx', accountId: 'acc_xxx' });

// Token de acesso OAuth: Authorization: Bearer <token>
new AssinafyClient({ token: tokenDeAcessoOauth, accountId: 'acc_xxx' });
```

As credenciais são opcionais na construção. Um cliente sem credenciais usa um transporte separado,
sem autenticação, para as operações públicas, OAuth e as que usam código de acesso do signatário — assim
uma chave de API ou token Bearer nunca é anexada por acidente:

```ts
const clientePublico = new AssinafyClient({
  baseUrl: 'https://api.assinafy.com.br/v1',
});

await clientePublico.documents.getPublic(documentId);
await clientePublico.signerDocuments.self(signerAccessCode);
```

Métodos protegidos continuam exigindo `apiKey` ou `token`; sem credencial, a API devolve o `401`
normal.

Todos os transportes do SDK — inclusive os públicos e os por código de acesso — enviam
`User-Agent: Assinafy-Typescript-SDK/v<VERSÃO>`, onde `<VERSÃO>` é a versão instalada do pacote. O
valor exato também é exportado como `SDK_USER_AGENT`.

## Aplicações OAuth

Use OAuth quando o seu produto for conectado **pelos usuários dele** aos workspaces **deles** na
Assinafy, sem que você jamais tenha a senha ou a chave de API dessas pessoas. Para automatizar o seu
próprio workspace nada disso é necessário — continue com a chave de API.

Registre a aplicação no app da Assinafy em **Configurações → Aplicações OAuth → Nova aplicação**.
Você define as URIs de redirecionamento (`https://`, sem fragmento, comparadas caractere a
caractere), as permissões máximas que a aplicação poderá pedir, e se ela é **confidencial** (roda no
seu servidor e recebe um `client_secret`) ou **pública** (roda no dispositivo do usuário, só PKCE).
Aplicações não são criadas pela API.

O fluxo passa por dois hosts de propósito: a tela de consentimento fica no servidor de autorização
(`https://auth.assinafy.com.br`), enquanto os endpoints de token, revogação e userinfo ficam nesta
API. Leia os dois da descoberta em vez de fixá-los no código.

```ts
import { AssinafyClient, ApiError, OAuthError } from '@assinafy/sdk';

const client = new AssinafyClient();                  // nenhuma credencial necessária

// 1 — antes de redirecionar o usuário. Guarde a requisição inteira na sessão dele:
//     `state` e `issuer` provam que o callback é seu, `codeVerifier` completa o
//     PKCE e `nonce` valida o id_token.
const requisicao = await client.oauth.createAuthorizationUrl({
  clientId: process.env.ASSINAFY_CLIENT_ID!,
  redirectUri: 'https://meuapp.exemplo.com.br/oauth/callback',
  scopes: ['documents:read', 'documents:write', 'offline_access'],
});
sessao.oauth = requisicao;
resposta.redirect(requisicao.url);                    // navegação de página inteira

// 2 — em https://meuapp.exemplo.com.br/oauth/callback
const { code } = client.oauth.readAuthorizationCallback(query, sessao.oauth);
const tokens = await client.oauth.exchangeCode({
  code,
  codeVerifier: sessao.oauth.codeVerifier,
  redirectUri: 'https://meuapp.exemplo.com.br/oauth/callback',
  clientId: process.env.ASSINAFY_CLIENT_ID!,
  clientSecret: process.env.ASSINAFY_CLIENT_SECRET!,   // só aplicações confidenciais
});
// → { access_token, token_type: 'Bearer', expires_in: 3600,
//     scope: 'documents:read documents:write',
//     refresh_token?, id_token? }

// 3 — um token vale para EXATAMENTE UM workspace: o que o usuário escolheu.
const conectado = new AssinafyClient({ token: tokens.access_token });
const { data } = await conectado.workspaces.list();
const accountId = data[0]?.id;                        // guarde junto com os tokens

// 4 — renove antes de completar uma hora (exige `offline_access`)
const renovado = await client.oauth.refreshToken({
  refreshToken: conexao.refreshToken,
  clientId: process.env.ASSINAFY_CLIENT_ID!,
  clientSecret: process.env.ASSINAFY_CLIENT_SECRET!,
});
// Renove uma vez por conexão e salve os dois tokens juntos antes de usá-los.
await conexao.save({ accessToken: renovado.access_token, refreshToken: renovado.refresh_token });

// 5 — quando o usuário desconectar: revogue o token salvo mais recentemente
const atual = await conexao.load();                   // nunca uma cópia aposentada
await client.oauth.revokeToken({
  token: atual.refreshToken,
  tokenTypeHint: 'refresh_token',
  clientId: process.env.ASSINAFY_CLIENT_ID!,
  clientSecret: process.env.ASSINAFY_CLIENT_SECRET!,
});
```

Descoberta e identidade, quando precisar:

```ts
await client.oauth.getProtectedResourceMetadata();    // RFC 9728, na raiz do host da API
await client.oauth.getAuthorizationServerMetadata();  // RFC 8414, em auth.assinafy.com.br
await client.oauth.getUserInfo(tokens.access_token);  // claims OIDC; peça `openid` em `scopes`
```

### Permissões (escopos)

| Escopo | Permite ao seu app |
| --- | --- |
| `documents:read` | Ler documentos, seus signatários, assignments e atividades |
| `documents:write` | Criar documentos e enviá-los para assinatura |
| `templates:read` | Ler templates |
| `templates:write` | Criar e alterar templates |
| `account:read` | Ler perfil, tema, logotipo, indicadores de documentos, assinatura e endpoints de webhook e os recursos de assinatura do workspace |
| `webhooks:write` | Alterar a assinatura de webhook, gerenciar endpoints, reenviar e testar entregas e obter um novo segredo de assinatura |
| `teams:read` | Listar os times do workspace |
| `teams:write` | Criar, alterar e excluir times, gerenciar seus membros e mover o que um time guarda (apenas donos; nunca as credenciais de um membro) |
| `openid` | Receber um `id_token` identificando o usuário |
| `profile` | Ler o nome do usuário |
| `email` | Ler o e-mail do usuário e se está verificado |
| `offline_access` | Receber um refresh token |

Peça o mínimo: o usuário aprova todos ou nenhum. Leia o `scope` devolvido pelo endpoint de token em
vez de supor que o pedido foi atendido por inteiro — `offline_access` nunca aparece ali, porque é um
sinal de requisição, não uma permissão. Faturamento, membros do workspace, credenciais e
administração nunca são alcançáveis por um token OAuth, quaisquer que sejam seus escopos.

### O que o SDK garante para você

- Um verificador RFC 7636 (S256) e um `state` novos a cada tentativa.
- `state` comparado em tempo constante e `iss` conferido (RFC 9207) **antes** de qualquer confiança
  na resposta.
- O `issuer` do documento RFC 8414 conferido contra a URL de onde ele veio.
- `redirect_uri` obrigatoriamente `https://` absoluta e sem fragmento.
- O indicador de recurso RFC 8707 preenchido com a origem da API configurada e mantido idêntico
  entre a etapa de autorização e a de token.

### Tratamento de falhas

```ts
try {
  await conectado.documents.upload({ filePath: './contrato.pdf' });
} catch (erro) {
  if (erro instanceof ApiError && (erro.code === 'InsufficientScope' ||
      erro.challenge?.error === 'insufficient_scope')) {
    // Confira erro.challenge?.scope ou a permissão indicada em erro.message.
  }
  throw erro;
}
```

| Situação | O que você vê | O que fazer |
| --- | --- | --- |
| O usuário recusou | `OAuthError` com `error: 'access_denied'` em `readAuthorizationCallback` | Nada; avise o usuário |
| Código usado, expirado (60 s) ou divergente | `OAuthError` `invalid_grant` | Recomece o fluxo de autorização |
| Refresh token reutilizado ou expirado | `OAuthError` `invalid_grant` | A conexão inteira acabou; peça para reconectar |
| `client_id`/segredo errado, app desativado | `OAuthError` `invalid_client` | Corrija a configuração; repetir não resolve |
| Token expirado ou revogado | `ApiError` `401` | Renove; se falhar, peça para reconectar |
| Falta de permissão | `ApiError` `403` com `InsufficientScope` ou challenge `insufficient_scope` | Habilite a permissão no app e reconecte com o escopo indicado no cabeçalho ou na mensagem. Apps OAuth não recebem `account:write`. |
| Outros erros `403` | `ApiError` `403` | Outro workspace, ou área que OAuth não alcança |

Refresh tokens **rotacionam**: cada renovação devolve um novo e aposenta o anterior, e reutilizar um
token aposentado encerra a conexão inteira. Persista o novo valor antes de usar a resposta, trate um
timeout como "talvez tenha funcionado" e nunca renove a mesma conexão duas vezes em paralelo. Após
um timeout, releia o token guardado; se ainda for o enviado, nunca o envie de novo — peça ao
usuário para reconectar. Só uma falha que comprovadamente ocorreu antes do envio (DNS, conexão
recusada, handshake TLS) pode ser repetida. Um refresh token vale 30 dias, e cada renovação
devolve um novo com mais 30 dias: a conexão só expira se o seu app passar 30 dias sem renová-la, e
aí o usuário precisa conectar de novo. Os endpoints de autorização e token aceitam 50 requisições
por minuto por IP.

Assistentes de IA como Claude, Claude Code e ChatGPT se conectam à Assinafy pelas próprias
configurações de conector; seus usuários não precisam que você registre nada para eles.

## Configuração

| Opção           | Tipo     | Padrão                           | Descrição |
| --------------- | -------- | -------------------------------- | --------- |
| `apiKey`        | string   | —                                | Credencial preferida (enviada como `X-Api-Key`). |
| `token`         | string   | —                                | Token de acesso (enviado como `Authorization: Bearer`). Serve também para tokens OAuth. |
| `accountId`     | string   | —                                | ID padrão da conta / workspace. |
| `baseUrl`       | string   | `https://api.assinafy.com.br/v1` | Base absoluta da API, sem credenciais, query ou fragmento. Precisa ser `https`, salvo em loopback. |
| `webhookSecret` | string   | —                                | Segredo `whsec_…` do endpoint de webhook; habilita `webhookVerifier.verifySignature()`. |
| `timeout`       | number   | `30000`                          | Timeout da requisição, em milissegundos. |
| `maxRetries`    | number   | `2`                              | Retenta automaticamente respostas `429` elegíveis, respeitando `Retry-After`. `0` desativa. |
| `logger`        | `Logger` | no-op                            | Logger opcional `{debug,info,warn,error}`. |

### Limite de requisições

Quando as tentativas se esgotam, o `ApiError` traz `err.rateLimit` com `limit`, `remaining`,
`reset` (de `X-Rate-Limit-*`) e `retryAfter` (`Retry-After`, em segundos).

Em um HTTP `429` o cliente retenta até `maxRetries` vezes, aguardando o `Retry-After` (ou
`X-Rate-Limit-Reset`) devolvido pelo servidor antes de cada tentativa. A repetição automática vale
apenas para `GET`, `HEAD`, `OPTIONS` e `DELETE`, que são seguros de repetir. `GET /sign` fica de
fora porque registra que o signatário visualizou o assignment. Escritas não são repetidas por
padrão, e `PUT` e `PATCH` nunca são. Um `Idempotency-Key` não vazio inscreve um `POST` na repetição do SDK.
Quando o servidor pede uma espera maior que o teto de repetição (30 s) — o limite diário de e-mails
a signatários do plano gratuito responde `429 FreePlanEmailLimit` com uma espera de horas —, o
`ApiError` é lançado na hora. Os métodos a seguir aceitam `{ idempotencyKey }` e podem ser
repetidos com segurança, pois a API deduplica a chave: `assignments.create`,
`envelopes.create`, `documents.createFromTemplate`, `documents.upload`, `workspaces.create`
e, no terceiro argumento, depois de `accountId`, `signers.create`, `fields.create`,
`tags.create` e `teams.create`. As demais rotas ignoram o header. Nenhum outro status é retentado.

Guarde a chave antes de enviar e reutilize-a se a resposta se perder. A API devolve o
resultado da primeira requisição, qualquer que seja o novo corpo, sem enviar nem cobrar de
novo. `409 IdempotencyKeyInUse` indica que ela ainda está em andamento: aguarde e tente
outra vez. `404` indica que o item criado com a chave foi excluído. Um token OAuth precisa do
escopo que lê o item criado (`documents:read` em assignments); sem ele, a chave é ignorada.

### Fábricas

```ts
// Fábrica posicional
const client = AssinafyClient.create('chave-de-api', 'id-da-conta');

// A partir de um objeto simples (aceita chaves snake_case ou camelCase)
const client = AssinafyClient.fromConfig({
  api_key: process.env.ASSINAFY_API_KEY!,
  account_id: process.env.ASSINAFY_ACCOUNT_ID!,
});
```

O objeto aceito por `fromConfig` tem o tipo exportado `ClientConfigInput`.

## Agendamentos e notificações de documentos

```ts
const agendamento = await client.scheduledSends.createAssignment(document.id, {
  method: 'virtual',
  signers: [{ id: signer.id, sign_as: 'Witness', verification_method: 'Email',
    notification_methods: ['Email'] }],
  send_at: new Date(Date.now() + 86_400_000).toISOString(),
  expires_at: null,
  reminder: 'weekly',
  max_total_credits: 0,
});
```

O corpo é o mesmo de criação do assignment, acrescido de `send_at`. Resposta:

```json
{
  "resource": "scheduled_send", "id": "send-1", "type": "assignment",
  "document_ids": ["doc-1"], "status": "pending",
  "send_at": "2026-12-01T12:00:00Z", "next_attempt_at": null,
  "assignment_id": null, "envelope_id": null, "failure_reason": null,
  "created_at": "2026-11-30T12:00:00Z", "processed_at": null
}
```

`send_at` aceita data/hora ISO ou segundos Unix, de uma hora a 90 dias no futuro.
Sem fuso explícito, vale UTC. A expiração deve ser pelo menos duas horas depois
do envio. Agendar não envia nem cobra; a execução valida novamente a solicitação,
o plano e o saldo. O servidor verifica agendamentos a cada cinco minutos.
`sign_as` indica a qualificação declarada pelo remetente apenas na página do
certificado; ausente ou `null` significa `Sign`. Não altera a verificação.

`next_attempt_at` (data/hora ISO ou `null`) é preenchido enquanto um envio
`pending` é adiado pelo limite diário de e-mails a signatários do plano
gratuito; `send_at` mantém o horário original. Um envio retido por 7 dias além
de `send_at` falha com `failure_reason`.

```ts
const pagina = await client.scheduledSends.list({ document_id: document.id });
await client.scheduledSends.cancel(agendamento.id); // pending → cancelled
// Alternativa: await client.scheduledSends.sendNow(agendamento.id);
const envelopeAgendado = await client.scheduledSends.createEnvelope({
  name: 'Contrato', signers: [{ id: signer.id }],
  documents: [{ id: otherDocument.id, signer_ids: [signer.id] }],
  reminder: 'weekly',
  send_at: new Date(Date.now() + 86_400_000).toISOString(),
  max_total_credits: 0,
});
```

Criar agendamentos exige plano pago ativo ou contrato. Os agendamentos existentes continuam válidos após a mudança de plano.
Com OAuth, os cinco métodos exigem `documents:write`. A listagem exige também `documents:read`.
`list()` retorna `{ data: IScheduledSend[], meta }`. Cancelamento e envio imediato
retornam o mesmo objeto de estado, com `processed_at` e `assignment_id` ou
`envelope_id` após o envio. Se o envio imediato for recusado, o agendamento
continua pendente: cancele-o para impedir a tentativa futura. No plano gratuito,
`sendNow()` responde `429` com `ApiError.code` `FreePlanEmailLimit` e
`Retry-After` quando o limite diário de e-mails a signatários se esgota: nada é
cobrado e o agendamento continua pendente. Falhas na execução
agendada registram `failure_reason`. Não há repetição automática nem chave de
idempotência; após perder uma resposta, leia o estado antes de agir novamente.

```ts
await client.documents.setWatchers(document.id, [contact.id]);
const observadores = await client.documents.listWatchers(document.id);
await client.documents.setWatchers(document.id, []); // remover todos
const qualificacoes = await client.assignments.getSignerCapacities(document.id);
const historico = await client.assignments.getNotificationHistory(document.id);
const lembrete = await client.envelopes.estimateResendCost(envelope.id, signer.id);
```

A escrita de observadores envia `{ "watcher_ids": ["contact-1"] }`; leitura e
escrita retornam `ISigner[]`. No máximo dez entradas (repetidas contam no limite e são guardadas
uma vez) de contatos do workspace, com email,
recebem avisos de encerramento sem link ou anexo. Configure antes do envio ou
enquanto o documento estiver aberto. Essas rotas exigem API key ou token de
usuário; tokens de aplicações OAuth não podem gerenciar observadores.

As qualificações retornam `[{ "signer_id": "signer-1", "sign_as": "Witness" }]`.
O histórico retorna `{ signer_id, notification_history }` por signatário; cada
entrada contém `event`, `status`, `error_code`, `error_message`, `sent_at`,
`failed_at`, `delivered_at` e `opened_at`. Erros e horários podem ser nulos;
horários presentes são ISO. Aberturas podem vir de filtros de email, não de
pessoas. Ambas as leituras exigem `documents:read` e retornam `[]` antes do envio.
Estimativas de lembrete exigem `documents:write` e retornam
`{ total, breakdown, credit_balance, has_sufficient_credits }`, sem envio nem
verificação do intervalo entre lembretes. O JSDoc de cada método inclui exemplos
tipados e erros HTTP. Imagens de assinatura podem ser PNG ou JPEG: envie bytes
JPEG com `uploadSignature(code, bytes, { contentType: 'image/jpeg' })`; PNG é o padrão.

Recusas de assinatura expõem `ApiError.code`: `SignerDataUnconfirmed`,
`EmailVerificationRequired`, `WhatsappVerificationRequired`,
`DigitalCertificateRequired`, `IdentityVerificationRequired` e
`TermsNotAccepted` indicam a etapa pendente. Complete-a pelo fluxo correspondente. Solicitações de token por email
podem retornar `429` durante dois minutos; consulte `error.rateLimit.retryAfter`
e não repita o envio em um laço.

## Cobertura de endpoints

As 175 operações documentadas em https://api.assinafy.com.br/v1/docs estão mapeadas: 170 têm métodos
no SDK; a troca da sessão incorporada e quatro rotas de login/senha pertencem ao app da Assinafy.
As rotas de dois fatores, login social e gerenciamento de chaves de API também pertencem ao app e
não fazem parte da referência pública. A tabela abaixo
é o resumo por recurso; o mapa detalhado por operação está em
[API_COVERAGE.md](API_COVERAGE.md).

| Recurso | Endpoints |
| --- | --- |
| `client.documents` | list, search, upload, details, get, rename, activities, listActivities, waitUntilReady, download, thumbnail, downloadPage, statuses, cancel, delete, verify, createFromTemplate, estimateCostFromTemplate, getPublic, sendToken, listTags, replaceTags, addTags, detachTag, isFullySigned, getSigningProgress, listWatchers, setWatchers |
| `client.signers` | create, get, list, update, delete, findByEmail |
| `client.assignments` | list, create, estimateCost, previewReplacement, replaceSigner, resetExpiration, resendNotification, estimateResendCost, listWhatsAppNotifications, getIdentityVerification, downloadIdentityVerificationImage, reviewIdentityVerification, getSignerCapacities, getNotificationHistory |
| `client.scheduledSends` | createAssignment, createEnvelope, list, cancel, sendNow |
| `client.retention` | getPeriod, setPeriod, get, keep, listHidden, restore |
| `client.contracts` | list, get, set, listRelated, renew, terminate |
| `client.envelopes` | list, get, create, estimateCost, update, delete, cancel, listActivities, download, addDocument, removeDocument, resendNotification, estimateResendCost |
| `client.embed` | listOrigins, addOrigin, updateOrigin, deleteOrigin, createSession |
| `client.templates` | create, list, get, update, delete, downloadPage |
| `client.tags` | list, create, update, delete |
| `client.workspaces` | create, list, get, update, delete, getTheme, downloadLogo, uploadLogo, deleteLogo, getStats, getUsage, getIdentity, updateIdentity, getNotificationPolicy, updateNotificationPolicy |
| `client.teams` | list, create, update, delete, addMembers, removeMember, moveAll, moveDocument, moveEnvelope, moveTemplate, getCredentialReach, setCredentialReach |
| `client.webhooks` | listEndpoints, createEndpoint, getEndpoint, updateEndpoint, deleteEndpoint, deleteEndpointByUrl, getEndpointSecret, rotateEndpointSecret, testEndpoint, register, get, inactivate, listEventTypes, listDispatches, retryDispatch |
| `client.fields` | create, list, get, update, delete, validate, validateMultiple, listTypes |
| `client.oauth` | **getProtectedResourceMetadata**, **getAuthorizationServerMetadata**, **createAuthorizationUrl**, **readAuthorizationCallback**, **exchangeCode**, **refreshToken**, **revokeToken**, **getUserInfo** |
| `client.users` | getCurrent, getStats, getNotificationPreferences, updateNotificationPreferences, getPushPreferences, updatePushPreferences |
| `client.signerDocuments` | getCurrent, list, search, listAsWorkspace, searchAsWorkspace, download, signMultiple, declineMultiple, self, getWorkflow, approve, handoff, getIdentityVerification, startIdentityVerification, acceptTerms, stopReminders, setLanguage, verifyEmail, confirmData, uploadSignature, downloadSignature, getAssignment, getTheme, downloadLogo, resendCertifiedCopy, downloadCertifiedCopy, resendCertifiedCopyFromLink, sign, decline |
| `client.webhookVerifier` | verifySignature, extractEvent, getEventType, getEventData |

Todo wrapper HTTP tem tipos de requisição e resposta verificados pelo TypeScript e JSDoc por método,
cobrindo o payload de rede, o formato de retorno, validação, erros relevantes da API e um exemplo
copiável. As declarações acompanham o pacote.

## Ciclo de vida do documento

A integração normal tem uma fase do dono da conta, uma fase do signatário e uma fase final de
artefatos. O exemplo abaixo mantém todos os signatários no e-mail e usa um assignment `virtual`,
então não exige coordenadas de página nem canal pago de notificação.

### 1. Selecione o workspace

Toda operação com escopo de conta acontece dentro de um workspace. Com chave de API, informe o
`accountId` ao construir o cliente (ou como último argumento de cada método com escopo de conta).
Com OAuth, liste os workspaces do usuário e guarde o `id` do escolhido junto com os tokens — um
token vale para exatamente um workspace (veja [Aplicações OAuth](#aplicações-oauth)):

```ts
const { data: workspaces } = await client.workspaces.list();
const accountId = workspaces[0]?.id;      // ex.: new AssinafyClient({ apiKey, accountId })
```

Os exemplos abaixo assumem um `client` já apontando para o workspace escolhido.

### 2. Envie o PDF

```ts
const enviado = await client.documents.upload({ filePath: './contrato.pdf' });
```

O corpo multipart oficial contém a parte `file`. O SDK também aceita um nome de exibição (usado como
nome de arquivo dessa parte). A resposta de sucesso é `IDocumentUploadResponse`:

```ts
type DocumentUploadShape = {
  resource?: string;
  id: string;
  account_id: string;
  template_id: string | null;
  name: string;
  status: DocumentStatus;
  assignment?: IAssignment | null;
  artifacts: {
    original: string;
    certificated?: string;
    'certificate-page'?: string;
    pades?: string;
    bundle?: string;
    thumbnail?: string;
  };
  signing_url?: string;
  pages: Array<{ id: string; number: number; height: number; width: number; download_url: string }>;
  tags?: Array<{ id: string; name: string; color?: string | null }>;
  created_at: string;
  updated_at: string;
  is_closed: boolean;
  decline_reason: string | null;
  declined_by: ISigner | null;
};
```

`DocumentStatus` cobre `uploading`, `uploaded`, `metadata_processing`, `metadata_ready`,
`pending_signature`, `pending_identity_review`, `expired`, `certificating`, `certificated`, `rejected_by_signer`,
`rejected_by_user` e `failed`.

O envio pode ser PDF, DOC, DOCX ou ODT, de no máximo 25 MB e 2.000 páginas (o limite em bytes está
exportado como `MAX_UPLOAD_BYTES`); a API converte Word e ODT em PDF. O SDK confere extensão,
tamanho e os bytes iniciais do formato antes de enviar, e mantém a extensão real no nome da parte. Um upload novo pode ter `pages` vazio até o processamento de
metadados terminar. Espere antes de criar um assignment `collect`, porque seus campos referenciam
IDs de páginas renderizadas; um assignment `virtual` pode ser criado imediatamente.

```ts
const preparado = await client.documents.waitUntilReady(enviado.id, {
  maxWaitMs: 30_000,
  pollIntervalMs: 2_000,
});
```

### 3. Crie ou reaproveite os signatários por e-mail

```ts
const signatarioA = await client.signers.create({
  full_name: 'Signatário Exemplo A',
  email: 'signatario-a@exemplo.com.br',
});
const signatarioB = await client.signers.create({
  full_name: 'Signatário Exemplo B',
  email: 'signatario-b@exemplo.com.br',
});
```

O corpo de rede é `{ full_name, email }`. Cada resposta é um `ISigner`:

```ts
type SignerShape = {
  resource?: string;
  id: string;
  full_name: string;
  email: string | null;
  whatsapp_phone_number?: string | null;
  cpf?: string | null;                // tipo de compatibilidade; a API não devolve
  has_accepted_terms?: boolean;
  has_signature?: boolean;            // só na resposta de signers/self
  has_initial?: boolean;              // só na resposta de signers/self
  is_signature_reusable?: boolean;    // só na resposta de signers/self
};
```

Quando um contato do workspace já tem esse e-mail, `signers.create()` o devolve (com OAuth, essa
busca exige `documents:read`); uma requisição só com nome ou só com telefone sempre cria um novo.

### 4. Orce, depois peça as assinaturas

Para dois signatários diferentes por e-mail, basta informar os canais. Inclua os IDs quando alguém assinar em duas qualificações.

```ts
const estimativa = await client.assignments.estimateCost(enviado.id, {
  method: 'virtual',
  signers: [{}, {}], // `{}` seleciona Email para cada signatário
});

if (!estimativa.has_sufficient_resources) {
  throw new Error(estimativa.blocking_reason ?? estimativa.message ?? 'Recursos insuficientes');
}
```

A resposta é `ICostEstimate`:

```ts
{
  documents: number;
  credits: number;
  needs_extra_document: boolean;
  extra_document_cost: number;
  total_credits: number;
  breakdown: Array<{ code: string; name: string; cost: number; quantity?: number; unit_cost?: number }>;
  document_balance: number | null; // null quando os documentos não são limitados
  credit_balance: number | null;   // null quando os créditos não são limitados
  has_sufficient_resources: boolean;
  blocking_reason: 'PendingPayment' | 'InsufficientDocuments' | 'InsufficientCredits' | null;
  message: string | null;
}
```

Crie o assignment por e-mail só depois de aceitar essa estimativa:

```ts
const assignment = await client.assignments.create(enviado.id, {
  method: 'virtual',
  signers: [
    { id: signatarioA.id, verification_method: 'Email', notification_methods: ['Email'] },
    { id: signatarioB.id, verification_method: 'Email', notification_methods: ['Email'] },
  ],
  message: 'Por favor, revise e assine',
  expires_at: '2027-12-31T23:59:00Z',
  reminder: 'weekly',
});
```

`reminder` só pode ser definido na criação: `daily` ou `weekly` envia até cinco lembretes pagos por
e-mail a cada signatário de e-mail que ainda não assinou, em dias úteis. Omita ou envie `null` para
nenhum. Não está disponível no plano gratuito (`403 PlanRestricted`). O signatário pode interromper
esses lembretes sem OTP; lembretes manuais e o aviso de prazo continuam, por meio de
`signerDocuments.stopReminders(accessCode)`.

A requisição devolve um `IAssignment`:

```ts
type AssignmentShape = {
  resource?: string;
  id: string;
  sender_email?: string;
  method: 'virtual' | 'collect';
  expires_at?: string | null;
  expiration?: string;
  message?: string | null;
  signers: IAssignmentSigner[];
  copy_receivers?: ISigner[];
  items?: IAssignmentItem[];
  summary?: {
    signer_count: number;
    completed_count: number;
    signers: Array<ISigner & { completed?: boolean }>;
  };
  // url é null para signatário incorporado (gere embed.createSession) e para quem só recebe WhatsApp.
  signing_urls?: Array<{ signer_id: string; url: string | null; embedded?: boolean }>;
};
```

As URLs e as mensagens entregues contêm credenciais do signatário; trate-as como segredo.

### 5. Conclua o fluxo do signatário por e-mail

A Assinafy envia a cada signatário um link com o código de acesso dele e manda o código de
verificação de uso único pelo canal escolhido. Nenhum dos dois valores é devolvido como campo
autônomo do lado do dono da conta. Um portal de assinatura próprio precisa obter os dois pelo fluxo
de entrega ao signatário; não os fabrique nem os registre em log.

```ts
// Cliente do signatário: nenhuma credencial da conta é necessária nem enviada.
const clienteSignatario = new AssinafyClient({ baseUrl });

await clienteSignatario.signerDocuments.stopReminders(accessCode); // idempotente; sem OTP ou corpo
const self = await clienteSignatario.signerDocuments.self(accessCode); // ISignerSelf

// Query: signer-access-code=<accessCode>
// Corpo: { 'verification-code': '<código de seis dígitos>' }
await clienteSignatario.signerDocuments.verifyEmail({
  signerAccessCode: accessCode,
  verificationCode,
}); // Promise<void>

// Envie o contato que o canal do signatário exige; ele precisa ser do próprio signatário.
await clienteSignatario.signerDocuments.confirmData(
  enviado.id,
  accessCode,
  { ...(self.email === null ? {} : { email: self.email }), has_accepted_terms: true },
); // null (a API responde data: [])

const assinavel = await clienteSignatario.signerDocuments.getAssignment(accessCode, {
  hasAcceptedTerms: true,
  expand: ['envelope'],
});
// `getAssignment` devolve ISigningDocument e registra que o signatário visualizou o
// assignment. Não use como simples healthcheck. Com o código encerrado, devolve só id,
// name, status, current_signer, certified_copy e envelope, com is_signer_access_closed: true.

await clienteSignatario.signerDocuments.signMultiple([assinavel.id], accessCode);
// Corpo de rede: { document_ids: [assinavel.id] }; o reconhecimento não traz dados.
```

Repita esta fase separadamente para cada signatário, com o código de acesso e o código de uso único
dele. Os dois signatários deste exemplo compartilham o passo padrão e podem assinar em paralelo.

`signMultiple` serve apenas a assignments `virtual`. Para `collect`, leia `assinavel.assignment.items`
e chame `sign(documentId, assignmentId, accessCode, entries)` com um array de
`{ itemId, fieldId, pageId, value }` (`[]` para um assignment virtual, cujas entradas a API ignora). Um signatário virtual precisa confirmar os dados antes de
assinar. Um signatário `DigitalCertificate` não pode usar `sign`; esse ramo passa pelo fluxo de
certificado da Assinafy, descrito em
[Certificado digital ICP-Brasil](#certificado-digital-icp-brasil).

#### Ramo de verificação do documento de identidade

Para um assignment separado com `verification_method:
'IdDocumentFaceMatchBasic'`, habilite **ID Document + Face Match** e cadastre
um CPF válido no `government_id` do signatário. Os dois canais de notificação
são aceitos; estime o custo antes de criar o assignment.
`self.verification_method` informa ao portal que deve usar este ramo em vez
da etapa de código de uso único por e-mail/WhatsApp.

```ts
const estado = await clienteSignatario.signerDocuments.getIdentityVerification(accessCode);
// Somente após consentimento explícito do signatário para o tratamento biométrico:
if (estado.can_start && signatarioConsentiu) {
  const captura = await clienteSignatario.signerDocuments.startIdentityVerification(
    accessCode, { consent: true },
  );
  response.redirect(captura.url); // preserve o fragmento; não registre nem armazene esta URL credencial
}
```

Uma sessão `Pending` existente expõe o link de captura em `estado.url`.
Só a ausência de sessão ou `Expired` permite iniciar outra; `Declined` e
`Abandoned` exigem novo documento/assignment. O simples vencimento de
`expires_at` não autoriza reinício. Em `Approved` ou `InReview`, continue
com confirmação dos dados/termos e assinatura. `InReview` segura a
certificação; depois que todos assinam, o documento fica
`pending_identity_review`.

```ts
// Lado da conta, com credenciais do workspace:
const revisao = await client.assignments.getIdentityVerification(documentId, assignmentId, signerId);
const imagem = revisao.images[0];
if (imagem) {
  const bytes = await client.assignments.downloadIdentityVerificationImage(documentId, assignmentId, signerId, imagem);
  // Exiba ao revisor autorizado sem cache nem log das evidências.
}
// Envie somente a decisão explícita do revisor da conta:
await client.assignments.reviewIdentityVerification(documentId, assignmentId, signerId, {
  decision: 'Approved', note: 'Identidade conferida independentemente.',
});
```

A aprovação permite certificar depois de todas as assinaturas e aprovações.
`Rejected` cancela o documento e notifica signatários e destinatários de cópia;
a nota opcional (até 2000 caracteres, ou null) não é mostrada a eles.
As imagens só ficam disponíveis em `InReview`.

### 6. Acompanhe a conclusão e baixe os artefatos

Assine o evento `document_ready` para saber da conclusão por evento — em um endpoint com
`signing_enabled`, [verifique a assinatura](#verificação-de-webhooks) de cada entrega antes de
processá-la — ou consulte `documents.details(documentId)` até `status === 'certificated'`. As
entregas de webhook podem se repetir — use o cabeçalho `webhook-id` como chave de idempotência.
Concluído:

```ts
const documentoFinal = await client.documents.details(enviado.id);
const pdfAssinado = await client.documents.download(enviado.id, 'certificated');
const paginaCertificado = await client.documents.download(enviado.id, 'certificate-page');
const pacoteZip = await client.documents.download(enviado.id, 'bundle');

// Valide um hash de assinatura Assinafy que o seu fluxo tenha extraído.
const validacao = await client.documents.verify(documentSignatureHash);
```

`original`, `certificated` e `certificate-page` são PDFs. `bundle` é um ZIP com esses três artefatos
e também o `pades` quando o documento teve signatário por certificado ICP-Brasil. O PDF `pades`
existe apenas nesses documentos. Um artefato pode devolver `404` antes de terminar de ser gerado.
`decline_reason` só aparece nos detalhes do documento quando o token pertence a quem criou o
documento.

## Referência de recursos

A maioria dos métodos com escopo de conta aceita um `accountId` opcional que sobrepõe o padrão do
cliente. Os métodos de workspace `get`, `update`, `delete`, identidade visual e estatísticas sempre
exigem um ID de conta explícito.

### Documentos

```ts
// Envio a partir de um caminho de arquivo (recomendado)
const doc = await client.documents.upload(
  { filePath: './contrato.pdf' },
  { name: 'Contrato de prestação' },
);
// `name` define o nome do arquivo na parte multipart; não é enviado como campo
// separado. Se omitido, usa o nome do arquivo original. A API acrescenta
// `.pdf` quando falta, então o documento acima é salvo como
// 'Contrato de prestação.pdf'. A API translitera acentos
// ('Contrato de Serviço' → 'Contrato de Servico.pdf').
// → {
//   resource: 'document', id: '1000…', account_id: 'acc_example', template_id: null,
//   name: 'Contrato de prestacao.pdf', status: 'uploaded',
//   artifacts: { original: 'https://…/download/original' },
//   signing_url: 'https://app…/sign/1000…',
//   pages: [],                 // preenchido quando o status chega a `metadata_ready`
//   tags: [], is_closed: false, created_at: '2026-…', updated_at: '2026-…'
// }

// …ou a partir de um Buffer já em memória
await client.documents.upload({ buffer, fileName: 'contrato.pdf' });

// Listagem → { data: IDocumentListItem[], meta?: { current_page, per_page, total, last_page } }
const { data, meta } = await client.documents.list({ page: 1, 'per-page': 20, sort: 'updated_at' });

// `search` é a alternativa leve a `list`: mesmo formato de item, mas a API não
// expande `assignment`/`pages`. Prefira-a para buscar por nome.
const achados = await client.documents.search({ search: 'contrato', status: 'pending_signature', 'per-page': 20 });

await client.documents.details(doc.id);
// Página 2 de atividades, mais antigas primeiro; retorna um array.
await client.documents.activities(doc.id, { page: 2, 'per-page': 50, sort: 'id' });
// Use listActivities para { data, meta }, incluindo total e last_page.
await client.documents.listActivities(doc.id, { page: 2, 'per-page': 50, sort: 'id' });
await client.documents.waitUntilReady(doc.id, { maxWaitMs: 30_000 });

// Renomear. A API responde 400 enquanto o documento está em
// `metadata_processing`, então chame waitUntilReady() antes em um upload novo.
// (Passar `name` ao upload() evita tanto a ida extra quanto a corrida.)
await client.documents.rename(doc.id, 'Contrato assinado.pdf');

await client.documents.download(doc.id, 'certificated');    // PDF assinado
await client.documents.download(doc.id, 'certificate-page');
await client.documents.download(doc.id, 'bundle');          // ZIP
// `pades` existe apenas quando algum signatário usou DigitalCertificate.
await client.documents.download(doc.id, 'pades');
await client.documents.thumbnail(doc.id);
await client.documents.downloadPage(doc.id, pageId);

await client.documents.statuses();                          // todos os códigos de status + flag deletable
await client.documents.isFullySigned(doc.id);
await client.documents.getSigningProgress(doc.id);
// Cancela um documento pendente e o mantém → o documento, agora `rejected_by_user`
await client.documents.cancel(doc.id);
await client.documents.delete(doc.id);

// Verifique um documento assinado pelo hash de assinatura Assinafy
await client.documents.verify('0123456789ABCDEF0123456789ABCDEF01234567');

// Endpoints públicos (sem autenticação)
await client.documents.getPublic(doc.id);
// Corpo: { channel: 'email', recipient: 'signer@example.com' } (só e-mail)
await client.documents.sendToken(doc.id, 'signer@example.com');

// Tags são anexadas pelo nome (criadas quando faltam) e desanexadas pelo ID.
await client.documents.replaceTags(doc.id, ['Contratos', '2026-T1']); // [] desanexa tudo
await client.documents.addTags(doc.id, ['Urgente']);                  // acrescenta; devolve todas com seus ids
await client.documents.detachTag(doc.id, tagId); // → { detached: true }
await client.documents.listTags(doc.id, undefined, { expand: ['documents_count'] });
```

Os nomes são comparados sem diferenciar maiúsculas nem acentos. Veja as
[tags de documentos](COMPATIBILITY.md#document-tags).

Os uploads são validados localmente: arquivos `.pdf`, `.doc`, `.docx` e `.odt` de até 25 MB cujos
bytes começam com a assinatura do formato (`%PDF-`, o cabeçalho ZIP de DOCX/ODT, o cabeçalho OLE de
DOC) são aceitos. A API também limita o documento a 2.000 páginas.

`documents.cancel(documentId)` (`PUT /v1/documents/{documentId}/cancel`) cancela um documento
`pending_signature` ou `pending_identity_review` e o mantém: ele passa a `rejected_by_user`,
signatários e dono são avisados, o cancelamento fica registrado, e arquivos e histórico
permanecem. Retorna o documento. Um documento que não está pendente responde `400`; um de envelope
aberto responde `409` com `ApiError.code` `EnvelopeOpen` (cancele o envelope ou tire o documento
dele); depois que todos os signatários assinaram, responde `409` `DocumentClosed`.
`documents.delete()` executa o mesmo cancelamento antes de apagar um documento pendente.
Para evitar o cancelamento, use `client.documents.delete(id, { unassigned_only: true })`.
Se já houver uma solicitação, a API responde `409 DocumentAssigned`. Cancele agendamentos
pendentes separadamente antes de excluir um rascunho.

As URLs de página e de artefato embutidas nas respostas JSON continuam exigindo a mesma autenticação
de conta das operações de download. Prefira `documents.downloadPage()` e `documents.download()`,
que aplicam a credencial e devolvem um `Buffer`. `bundle` contém `original`, `certificated` e
`certificate-page`, mais o `pades` quando existir.

As listagens devolvem `{ data, meta }`, com `meta` preenchido a partir dos headers
`X-Pagination-*`. Dois comportamentos da API merecem atenção porque são silenciosos, não erros:

- Só o `per-page` com hífen é lido. `per_page` é aceito e ignorado, caindo para 20 linhas — por isso
  o SDK reescreve `per_page` como `per-page` em toda listagem, e um `per-page` explícito vence
  quando os dois são enviados.
- A maioria das listagens limita `per-page` a **50**: pedir 100 devolve 50 linhas com `200`. A constante
  exportada `MAX_LIST_PAGE_SIZE` é esse teto; pagine com `page` em vez de pedir páginas maiores, e confie no
  `meta.per_page` mais do que no valor pedido.

`documents.activities(documentId, params?)` mantém o retorno como array; use
`documents.listActivities()` para obter `{ data, meta }` com os metadados de paginação.
Esses métodos retornam **20 entradas por página** por padrão, com
máximo de **50** para `per-page`. Use `page` para buscar as próximas entradas;
um array vazio indica o fim. `sort: 'id'` retorna as mais antigas primeiro, e `sort: '-id'`
(padrão), as mais recentes.
Integrações que liam o histórico completo em uma requisição precisam agora buscar
as páginas seguintes. Veja o [exemplo de migração](COMPATIBILITY.md#document-activities).

Use `documents.search({ expand: 'awaiting_certification' })` para identificar
documentos que todos já assinaram e cuja certificação ainda não começou.
Esses itens têm `awaiting_certification: true` e mantêm o status `pending_signature`.

### Retenção de documentos

Somente proprietários com chave de API ou token de usuário podem gerenciar a
retenção. Aplicações OAuth recebem `403`. Consultar e definir o prazo, ler a
situação de um documento e preservá-lo exigem plano Pro, Enterprise ou contrato
Enterprise elegível. Proprietários podem listar e restaurar documentos ocultos em qualquer plano.

```ts
const politica = await client.retention.getPeriod(); // { period: "P12M" } ou { period: null }
const estado = await client.retention.get(documentId); // { deletes_on: "2027-01-08", kept: false }
const ocultos = await client.retention.listHidden({ page: 1, per_page: 100 });
// { data: [{ id: "doc-1", name: "Contrato.pdf", hidden_on: "2027-01-08", erases_on: "2027-02-07" }],
//   meta: { current_page: 1, per_page: 100, total: 1, last_page: 1 } }
```

**O prazo também se aplica aos documentos já finalizados.** A API oculta os
documentos elegíveis sete dias após avisar os proprietários e os apaga 30 dias
depois. Ficam de fora rascunhos, envelopes abertos, assinaturas pendentes,
análises de identidade, certificações incompletas, contratos acompanhados e
documentos preservados. Alterar o prazo cancela os avisos pendentes. Desativar
a retenção mantém a data de exclusão dos documentos já ocultos. A exclusão
fica suspensa enquanto o plano não for elegível.

| Ação do proprietário | Corpo da requisição | Resultado |
| --- | --- | --- |
| `setPeriod('P12M')` | `{"period":"P12M"}` | Prazo salvo, um entre P3M, P6M, P12M, P24M e P60M |
| `setPeriod(null)` | `{"period":null}` | `{"period":null}` |
| `keep(documentId)` | Nenhum | `{"deletes_on":null,"kept":true}` preserva o documento permanentemente |
| `restore(documentId)` | Nenhum | Volta a aparecer no time em que está agora, com `{"deletes_on":null,"kept":true}` |

Restaurar um documento visível mantém seu estado. A exclusão manual resulta em
`404`. Quando a exclusão definitiva começa, a restauração retorna `410`. O hash
ainda pode ser válido após a exclusão. Consulte `erased_at` na resposta de
`documents.verify(hash)`. A lista de ocultos aceita até 100 itens por página e retorna 20 por padrão.

### Gestão do ciclo de vida de contratos (CLM)

A gestão do ciclo de vida de contratos (CLM) acompanha os termos comerciais ligados a um documento
existente sem mudar como ele é enviado ou assinado. O fluxo completo está abaixo; os requisitos de
plano e de escopo OAuth estão nas
[notas de compatibilidade](COMPATIBILITY.md#contract-lifecycle-management-clm).

```ts
// 1. Envie ou selecione o documento do contrato e registre seus termos.
const documento = await client.documents.upload({ filePath: './contrato.pdf' });
const contrato = await client.contracts.set(documento.id, {
  status: 'active',
  counterparty_name: 'Empresa Exemplo Ltda',
  counterparty_taxpayer_id: '11.222.333/0001-81',
  value: 120000.50,
  currency: 'BRL',
  start_date: '2026-11-01',
  end_date: '2027-10-31',
  auto_renew: true,
  renewal_term_months: 12,
  notice_period_days: 30,
  metadata: { etapa_crm: 'ganho' },
  external_references: [{ system: 'crm', id: '98765' }],
});

// 2. Leia ou sincronize a carteira. `updated_at` tem precisão de segundos.
const atual = await client.contracts.get(documento.id);
const vencendo = await client.contracts.list({
  status: ['active'],
  ending_within_days: 30,
  sort: 'end_date',
  expand: 'document',
});

// 3. Envie o valor lido para rejeitar uma edição concorrente com HTTP 409.
if (atual.resource === 'document_contract') {
  await client.contracts.set(documento.id, {
    notice_period_days: 60,
    updated_at: atual.updated_at,
  });
}

// 4. Um aditivo assinado é outro documento ligado ao contrato raiz.
const aditivo = await client.documents.upload({ filePath: './aditivo.pdf' });
await client.contracts.set(aditivo.id, {
  parent_document_id: documento.id,
  relation_type: 'amendment',
  value: 130000,
  end_date: '2028-06-30',
});
// Envie e assine `aditivo` pelo fluxo normal de assignment. O delta é aplicado
// ao contrato raiz depois da certificação; consulte a família completa assim:
const familia = await client.contracts.listRelated(aditivo.id);

// 5. Inicie um novo termo diretamente ou encerre o ciclo de vida.
const renovado = await client.contracts.renew(documento.id, {
  term: familia.term,
  value: 135000,
  updated_at: familia.updated_at,
});
await client.contracts.terminate(documento.id, {
  reason: 'Substituído por um novo contrato',
  updated_at: renovado.updated_at,
});
```

As escritas exigem `documents:write` no OAuth e um plano com gestão de contratos. As leituras
exigem `documents:read` e continuam disponíveis se o plano deixar de incluir o recurso. O ciclo
horário emite notificações de aviso de renovação, proximidade do vencimento, vencimento e renovação;
configure as preferências do responsável e assine os eventos de webhook correspondentes:

```ts
await client.users.updateNotificationPreferences({
  ContractRenewalNotice: true,
  ContractExpiring: true,
  ContractExpired: true,
  ContractRenewed: true,
});

await client.webhooks.createEndpoint({
  url: 'https://exemplo.com.br/webhooks/assinafy',
  email: 'operacoes@exemplo.com.br',
  events: [
    'document_contract_updated',
    'document_contract_renewal_notice',
    'document_contract_expiring',
    'document_contract_expired',
    'document_contract_renewed',
    'document_contract_terminated',
    'document_contract_amended',
    'document_contract_amendment_updated',
  ],
});
```

`set()`, `renew()` e `terminate()` não são repetidos automaticamente. Se a resposta se perder,
leia o contrato de novo: `updated_at`, o `term` atual e a data explícita de renovação fornecem as
proteções de concorrência e repetição documentadas pela API.

### Signatários

```ts
await client.signers.create({
  full_name: 'Signatário Exemplo',
  email: 'signatario@exemplo.com.br',
  cpf: '123.456.789-00', // entrada de compatibilidade; não dígitos são removidos
});
// → { id: '1000…', full_name: 'Signatário Exemplo', email: 'signatario@exemplo.com.br',
//     whatsapp_phone_number: null, has_accepted_terms: false }
// (observação: `cpf` é aceito na entrada, mas a API nunca o devolve)

// Ambos os contatos são opcionais. Um signatário só com nome não pode ser
// notificado até que um contato seja adicionado.
await client.signers.create({ full_name: 'Contato Pendente' });

await client.signers.get(signerId);
await client.signers.list({ page: 1, 'per-page': 50, search: 'signatario' });
await client.signers.update(signerId, {
  full_name: 'Signatário Atualizado',
  government_id: '390.533.447-05', // enviado como informado; a API normaliza a formatação
});
// Novo endereço, trocando também os links já enviados ao antigo; depois reenvie a notificação
await client.signers.update(signerId, { email: 'novo@example.com', cancel_previous_links: true });
await client.signers.delete(signerId);

const existente = await client.signers.findByEmail('signatario@exemplo.com.br');
```

Quando um `email` é informado, `signers.create()` é idempotente por e-mail: reaproveita o signatário
existente com o mesmo endereço no workspace. Signatários sem e-mail são sempre criados do zero. Veja
[Ramos pagos de assinatura](#ramos-pagos-de-assinatura) para signatários só com telefone.

### Assignments

Para convidar alguém uma única vez para assinar em duas qualificações, repita o ID
exato do contato com códigos `sign_as` distintos. Mantenha iguais a verificação, a
notificação, o passo e a opção `embedded`. A estimativa e a cobrança contam um
signatário. No modo virtual a resposta traz um signatário e dois itens. Em `collect`,
informe `sign_as` em cada campo desse contato e inclua ao menos um campo por qualificação.

```ts
const signers = (['Party', 'Witness'] as const).map(sign_as => ({ id: signerId, sign_as }));
const custo = await client.assignments.estimateCost(documentId, { signers });
if (!custo.has_sufficient_resources) throw new Error(custo.blocking_reason ?? 'Saldo insuficiente');
const assignment = await client.assignments.create(documentId, {
  signers, require_scroll_to_end: true, max_total_credits: custo.total_credits,
});
const qualificacoes = await client.assignments.getSignerCapacities(documentId);
// Duas entradas para signerId, uma por qualificação.
```

Templates aceitam um `sign_as` por papel de signatário. Em envelopes, a qualificação
vale para todos os documentos daquele signatário, inclusive os adicionados depois.
Use o mesmo código na estimativa. Omissão ou null equivale a `Sign`.

Assignments imediatos e agendados aceitam `require_scroll_to_end`. False, null ou
omissão desativam a exigência. Em tela própria, consulte a opção ao abrir o documento.

```ts
const pagina = await client.signerDocuments.getAssignment(accessCode, {
  expand: ['require_scroll_to_end'],
});
// No envio pelo signatário, após a verificação e a confirmação dos dados
if (pagina.require_scroll_to_end && !chegouAoFim) throw new Error('Role até o fim');
await client.signerDocuments.sign(pagina.id, assignment.id, accessCode, [], {
  scrolledToEnd: chegouAoFim,
});
```

Use em `chegouAoFim` o estado real da rolagem desse documento. A declaração aparece
no certificado. Em `signMultiple(ids, accessCode, { scrolledToEnd })`, vale para todos
os documentos da lista. Sem a declaração exigida, a API retorna `400 ScrollToEndRequired`.
Um código encerrado omite a opção e não permite assinar.

Defina `require_signature_image: true` para que cada signatário desenhe ou envie a
assinatura antes de assinar. A opção vale para assignments imediatos e agendados, envelopes
e documentos de template. Sem ela, documentos virtuais aceitam a assinatura sem imagem.
Signatários com certificado digital e aprovadores não precisam de imagem.

```ts
const assignment = await client.assignments.create(documentId, {
  signers: [{ id: signerId }],
  require_signature_image: true,
}, { idempotencyKey: chaveGuardada }); // a mesma chave se a resposta se perder

// Na sua tela de assinatura, após a verificação e a confirmação dos dados
await client.signerDocuments.uploadSignature(accessCode, bytesDoPng);
await client.signerDocuments.signMultiple([documentId], accessCode);
```

Sem imagem guardada, `sign()` e `signMultiple()` respondem `400 SignatureMissing` e nada é
assinado. Vale a imagem que o signatário guardou em um documento anterior.

Defina `hide_signers: true` (planos pagos) para que os signatários não saibam uns dos
outros: a página, a cópia e as mensagens de cada um omitem os demais. O nome do remetente e
os nomes escritos no documento continuam visíveis, e aprovadores e destinatários de cópia
recebem o documento inteiro, mesmo quando também assinam. Acrescente
`hide_signer_count: true` para ocultar também quantos são. As duas opções valem para
assignments, envelopes, agendamentos, documentos de template e suas estimativas, mas não
com signatário de certificado digital (`400`).

Um campo de `collect` pode ter nome e obrigatoriedade próprios em um documento:

```ts
await client.assignments.create(documentId, {
  method: 'collect',
  hide_signers: true,
  signers: [{ id: primeiroSignerId }, { id: segundoSignerId }],
  entries: [{ page_id: pageId, fields: [
    { signer_id: primeiroSignerId, field_id: campoTextoId, field_name: 'Cargo', field_required: false,
      display_settings: { left: 100, top: 100, width: 300, height: 40, fontSize: 12 } },
    { signer_id: segundoSignerId, field_id: campoTextoId, // mantém o nome e a regra do campo
      display_settings: { left: 100, top: 200, width: 300, height: 40, fontSize: 12 } },
  ] }],
}, { idempotencyKey: chaveGuardada });
```

```ts
// Lista todos os assignments do workspace.
// → { data: IAssignment[], meta?: { current_page, per_page, total, last_page } }
const { data, meta } = await client.assignments.list({ page: 1, 'per-page': 20 });

// Signatários podem ser ids ou objetos — o SDK normaliza para o formato da API.
await client.assignments.create(documentId, {
  method: 'virtual',
  signers: ['signer-1', 'signer-2'],
  message: 'Por favor, revise e assine',
  expires_at: '2027-12-31T23:59:00Z',
  copy_receivers: ['id-do-signatario-em-copia'],
});

// Assinatura sequencial: `step` controla a ordem (paralelo dentro de um passo).
await client.assignments.create(documentId, {
  method: 'virtual',
  signers: [
    { id: 'signer-1', step: 1 },
    { id: 'signer-2', step: 2 }, // notificado só depois que o passo 1 terminar
  ],
});

// Campos de `collect` usam pixels da imagem de página a 150 DPI, medidos do canto superior esquerdo.
// Pelo menos um campo, cada um com display_settings, é obrigatório; `signers` pode ser omitido (a
// API os obtém do signer_id dos campos), mas estimateCost() e scheduledSends.createAssignment()
// sempre os exigem. `expires_at` também aceita segundos Unix ou null,
// e `max_total_credits`, null.
await client.assignments.create(documentId, {
  method: 'collect',
  signers: [{ id: signerId }],
  entries: [{
    page_id: pageId,
    fields: [{
      signer_id: signerId,
      field_id: fieldId,
      display_settings: {
        left: 69, top: 282, width: 421, height: 45.86, fontSize: 22,
        fontFamily: 'Arial', backgroundColor: '#D5EBFF',
      },
    }],
  }],
});
```

Para montar o corpo de um assignment fora do cliente — por exemplo, para inspecioná-lo antes do
envio — use o helper exportado `buildAssignmentPayload()`, que aplica as mesmas validações e
normalizações de `create()`.

```ts
// Estimativa para um signatário → ICostEstimate
await client.assignments.estimateCost(documentId, { signers: [{}] }); // Email padrão
// → {
//   documents: 1, credits: 0, needs_extra_document: false, extra_document_cost: 0,
//   total_credits: 0, breakdown: [], document_balance: 67, credit_balance: 0,
//   has_sufficient_resources: true, blocking_reason: null, message: null
// }

await client.assignments.resetExpiration(documentId, assignmentId, '2027-06-30T00:00:00Z');
// A criação por template e a alteração de prazo também aceitam segundos Unix.
// A chave `expires_at` é exigida pelo contrato; envie `null` para remover a expiração.
// Valores só com data terminam às 23:59 UTC; data/hora sem offset é UTC.
await client.assignments.resetExpiration(documentId, assignmentId, null);

await client.assignments.resendNotification(documentId, assignmentId, signerId);
// → { is_sent: true, document_id: '…', signer_id: '…' }

const custoReenvio = await client.assignments.estimateResendCost(documentId, assignmentId, signerId);
// → { total, breakdown, credit_balance, has_sufficient_credits }
```

A resposta de `create` é um `IAssignment`: `{ id, method, signers: [...],
items: [{ display_settings, ... }], signing_urls: [{ signer_id, url, embedded }], … }`.

Por compatibilidade, o SDK também aceita os payloads antigos `signer_ids` e `signerIds` e os
reescreve no formato atual `signers: [{ id }]` esperado pela API.

**Cancelar um pedido de assinatura.** Cancele o documento para interromper um pedido pendente e
mantê-lo, apague-o para também removê-lo, ou peça que o signatário recuse:

```ts
await client.documents.cancel(documentId);                                       // lado do workspace, mantém o documento (envelope: envelopes.cancel)
await client.documents.delete(documentId);                                       // cancela um documento pendente e depois o apaga
await client.signerDocuments.decline(documentId, assignmentId, accessCode, 'Não é mais necessário'); // lado do signatário
```

### Aprovação e troca de signatário

Em um plano pago, escolha contatos distintos do workspace como aprovadores e informe
ao menos um ID de signatário. Os aprovadores recebem os primeiros convites por
`Email` (padrão) ou `Whatsapp`. Eles aprovam sem assinar. Já a qualificação
`sign_as: 'Approve'` exige assinatura. Cada destinatário de cópia precisa ter e-mail.

```ts
const request = {
  signers: [{ id: signerId }],
  approvers: [{ id: reviewerId }],
  allow_handoff: true,
};
const estimate = await client.assignments.estimateCost(documentId, request);
const assignment = await client.assignments.create(documentId, {
  ...request, max_total_credits: estimate.total_credits,
});
```

No início, `assignment.signing_urls` contém os links dos aprovadores. A assinatura
começa após a aprovação de todos. Uma única recusa interrompe o processo. Após a
verificação, mostre o documento e aguarde a decisão explícita do participante. Envie
`scrolledToEnd: true` só quando ele chegar ao fim. Na aprovação, o SDK envia
`scrolled_to_end` no corpo JSON.

```ts
const participant = client.signerDocuments;
const { role, handoff } = await participant.getWorkflow(accessCode);
if (role === 'approver') {
  if (decision === 'approve') {
    await participant.approve(accessCode, { scrolledToEnd: reachedEnd });
  } else if (decision === 'decline') {
    await participant.decline(documentId, assignment.id, accessCode, reason);
  }
} else if (handoff && await confirmHandoff(handoff)) {
  await participant.handoff(accessCode, {
    document_ids: handoff.documents.map(doc => doc.id),
    full_name: recipientName, reason,
    ...(handoff.channels.includes('Email') ? { email: recipientEmail } : {}),
    ...(handoff.channels.includes('Whatsapp') ? { whatsapp_phone_number: recipientPhone } : {}),
  });
}
```

Implemente `confirmHandoff` no app. Exiba todos os documentos pendentes e peça
um novo destinatário para os canais indicados. Com permissão, o signatário verificado
por e-mail ou WhatsApp fora da assinatura incorporada pode transferir uma vez.
O workspace paga pelo novo convite conforme a tarifa do canal original. Envelopes
aceitam transferência e não aceitam aprovadores. Os agendamentos seguem as mesmas regras.

O remetente original também pode escolher um contato **já cadastrado** com os
canais necessários, independentemente de `allow_handoff`. Use a chave de API
do remetente. Tokens de aplicativos OAuth recebem `403`. Mostre os documentos
pendentes e os créditos em `confirmReplacement` antes de prosseguir.

```ts
const preview = await client.assignments.previewReplacement(documentId, signerId);
if (await confirmReplacement(preview)) {
  await client.assignments.replaceSigner(documentId, signerId, {
    signer_id: replacementId, reason, max_total_credits: preview.credits,
    document_ids: preview.documents.map(doc => doc.id),
  });
}
```

As duas operações exigem o motivo em texto simples de 1 a 255 caracteres e todos
os IDs pendentes na ordem apresentada. Os links pendentes anteriores expiram.
As assinaturas concluídas são preservadas. Em caso de `409`, consulte os dados
atuais e peça nova confirmação. Inscreva-se explicitamente nos eventos
`document_approved`, `approval_rejected`, `signer_handoff` e `signer_replaced`.

### Ramos pagos de assinatura

Mantenha o fluxo por e-mail como padrão. Habilite os ramos abaixo apenas depois de confirmar que a
conta tem o plano ou recurso necessário e que a estimativa de custo é aceitável.

O método de verificação e o de notificação são **acoplados**: envie um, os dois ou nenhum — o lado
que faltar é inferido. Sem nenhum dos dois, ambos assumem `Email`.

| Verificação | Como o signatário prova quem é | Notificação permitida | Custo por signatário |
| --- | --- | --- | --- |
| `Email` *(padrão)* | Código de uso único (OTP) por e-mail | `Email` | Gratuito |
| `Whatsapp` | Código de uso único (OTP) por WhatsApp | `Whatsapp` | Custo conforme o plano, só em planos pagos |
| `DigitalCertificate` | O signatário assina com o **próprio certificado ICP-Brasil — A1 ou A3 —** pela extensão Web PKI, gerando uma assinatura **PAdES qualificada**; exige `method: 'virtual'` | `Email` **ou** `Whatsapp` (ou `Bypass`) | Consulte a estimativa atual |
| `IdDocumentFaceMatchBasic` | Documento de identidade, foto e prova de vida em sessão hospedada | `Email` **ou** `Whatsapp` (ou `Bypass`) | Consulte `estimateCost()` |
| `Bypass` | Sem código: seu app já autenticou o signatário. Habilitado por conta pela Assinafy | `Email`, `Whatsapp` **ou** `Bypass` (não envia convite) | A notificação |

Confira o que o plano permite antes de oferecer um método:
`(await client.workspaces.get(accountId, { expand: 'signing_features' })).signing_features`
traz `DigitalCertificate`, `VerificationIdDocumentFaceMatchBasic`, `WhatsappNotification`,
`Embed`, `Teams` e, quando disponível, `VerificationBypass`; um recurso `false` responde `403` com
`ApiError.code === 'PlanRestricted'`.

Cada signatário usa um método de notificação. Omita `notification_methods` ou envie `[]`
para a API escolher o canal pela verificação. Sem os dois métodos, o padrão é e-mail. O SDK recusa uma combinação inválida antes da
requisição; a API responderia `400`.

#### Verificação e notificação por WhatsApp

O WhatsApp exige plano pago. Consulte o custo em `assignments.estimateCost()`. Crie um signatário só com
telefone (ou adicione telefone a um existente) e peça o canal `Whatsapp` explicitamente:

```ts
const signatarioTelefone = await client.signers.create({
  full_name: 'Signatário Mobile',
  whatsapp_phone_number: '+5511999990000',
});

const custoWhatsapp = await client.assignments.estimateCost(documentId, {
  method: 'virtual',
  signers: [{ verification_method: 'Whatsapp', notification_methods: ['Whatsapp'] }],
});

const assignmentWhatsapp = await client.assignments.create(documentId, {
  method: 'virtual',
  signers: [{
    id: signatarioTelefone.id,
    verification_method: 'Whatsapp',
    notification_methods: ['Whatsapp'],
  }],
});

const avisos = await client.assignments.listWhatsAppNotifications(
  documentId,
  assignmentWhatsapp.id,
);
// IWhatsAppNotification[]:
// [{ sent_at, header, body, buttons: [{ text, url? }], phone_number, signer_id }]
```

O helper de alto nível escolhe esse ramo pago automaticamente para um signatário que tenha telefone
e não tenha e-mail. As URLs dos botões podem conter credenciais do signatário — não registre em log
nem encaminhe fora do fluxo de assinatura.

#### Certificado digital ICP-Brasil

`DigitalCertificate` exige `method: 'virtual'`, o recurso **Certificado Digital** na conta (planos
Standard e Pro), CPF ou CNPJ em `government_id` do signatário, e exatamente **um signatário por
certificado naquele passo de assinatura**. A estimativa recebe o mesmo `step` da criação: com dois
ou mais signatários com certificado, dê a cada um o seu passo nas duas chamadas. O preço depende do workspace; consulte `estimateCost()` e envie
o `total_credits` retornado como `max_total_credits` ao criar a solicitação. O fluxo por certificado conclui o item virtual do signatário; ele não consegue
enviar campos posicionados pelo endpoint comum de assinatura `collect`.

O SDK rejeita signatários por certificado em assignments `collect`, tanto em `create()` quanto em
`estimateCost()`, antes de qualquer requisição. Ramifique por
`ValidationError.errors.code === 'digital_certificate_requires_virtual_method'`, ou compare com a
constante exportada `DIGITAL_CERTIFICATE_REQUIRES_VIRTUAL_METHOD`; não dependa da mensagem legível.

**A1 e A3 são mídias de certificado**, escolhidas pelo próprio signatário no navegador na hora de
assinar: A1 fica em software (um arquivo na máquina) e A3 em hardware (token ou cartão). A API
modela as duas com o único valor `DigitalCertificate` — não existe campo `A1`/`A3` a enviar, e a
assinatura PAdES resultante é qualificada nos dois casos.

Um CPF exige o certificado daquela pessoa (e-CPF, ou e-CNPJ que a nomeie como representante legal);
um CNPJ exige um e-CNPJ da empresa, de qualquer um dos seus representantes.

```ts
const signatarioCertificado = await client.signers.update(signerId, {
  government_id: '390.533.447-05',
});

const custoCertificado = await client.assignments.estimateCost(documentId, {
  method: 'virtual',
  signers: [{ step: 1, verification_method: 'DigitalCertificate', notification_methods: ['Email'] }],
});

await client.assignments.create(documentId, {
  method: 'virtual',
  signers: [{
    id: signatarioCertificado.id,
    step: 1,
    verification_method: 'DigitalCertificate',
    notification_methods: ['Email'],
  }],
});
```

Antes de abrir o assignment, o signatário precisa confirmar os dados de identidade e aceitar os
termos, com `confirmData(..., { has_accepted_terms: true })` ou `acceptTerms()`.

O endpoint comum `sign()` **rejeita** signatários por certificado: a assinatura deles é produzida por
um handshake de dois passos com a extensão Web PKI, pela integração de navegador da Assinafy.

```
POST /v1/signers/certificate/start     → data.token   (token da operação Web PKI)
        ↓  o navegador assina o token com o certificado do signatário
POST /v1/signers/certificate/complete  → data.signerName
```

> Essas duas rotas não constam do documento OpenAPI publicado.

Concluído o fluxo, `documents.download(documentId, 'pades')` devolve o artefato PAdES qualificado.

### Envelopes

Um envelope envia até 20 documentos aos mesmos signatários (até 20) de uma vez: um convite por
signatário, um link para todos os documentos dele e uma única cobrança de documento pelo envelope
inteiro. Cada documento mantém seu assignment, status, certificado, downloads e webhooks. Envie os
documentos e aguarde `metadata_ready` antes; não crie assignments neles.

```ts
const corpo = {
  name: 'Kit de admissão',
  message: 'Por favor, assine os documentos abaixo.',
  reminder: 'weekly' as const,
  signers: [{ id: anaId }, { id: brunoId, verification_method: 'Whatsapp' as const }],
  documents: [
    { id: contratoId, signer_ids: [anaId, brunoId], expires_at: '2026-12-31' },
    { id: politicaId, signer_ids: [anaId] },
  ],
};

const estimativa = await client.envelopes.estimateCost(corpo); // ICostEstimate, documents: 1
const envelope = await client.envelopes.create(
  { ...corpo, max_total_credits: estimativa.total_credits },
  { idempotencyKey: crypto.randomUUID() }, // seguro repetir após perder a resposta
);
// IEnvelope: { id, name, message, documents: [{ id, position, name, status, artifacts,
//   signers: [{ id, full_name, email, whatsapp_phone_number, completed, signed_at }] }],
// Membros com acesso somente de leitura não recebem signing_urls.
//   counts: { pending_signature: 2 }, signing_urls: [{ signer_id, url, embedded }], created_at }

await client.envelopes.resendNotification(envelope.id, anaId); // um lembrete para todos os documentos
const trilha = await client.envelopes.listActivities(envelope.id, { sort: 'id' }); // cada uma nomeia document_id
const zip = await client.envelopes.download(envelope.id, 'certificated');         // 1 - contrato.pdf, …
```

- Signatários de envelope assinam ao mesmo tempo (sem `step`). Um signatário `DigitalCertificate`
  assina só documentos `virtual`, sozinho em cada um; documentos `collect` precisam de `entries`
  cujos signatários sejam exatamente os `signer_ids`.
- `update()` renomeia, troca a mensagem ou reordena (`document_ids`) sem enviar nada.
  `addDocument()` acrescenta um documento sem assignment para signatários existentes;
  `removeDocument()` cancela um e os demais seguem.
- `cancel()` cancela todos os documentos abertos e pode ser repetido. `delete()` só funciona com
  todos os documentos encerrados (`409 EnvelopeOpen` antes); os documentos permanecem. Um documento
  de envelope aberto não pode ser excluído sozinho.
- `documents.list({ envelope_id })` e `documents.details(id, { expand: ['envelope'] })` encontram
  os documentos de um envelope e o envelope de um documento.
- Criar, acrescentar e estimar exigem o recurso Envelopes no plano (`403 PlanRestricted`).
- O `reminder` do envelope vale uma vez por signatário para todos os documentos não assinados dele;
  um documento acrescentado depois o herda.

### Assinatura incorporada

A assinatura incorporada exibe a tela de assinatura da Assinafy em um iframe dentro do seu app.
Este SDK cobre a metade do backend; a metade do navegador (iframe e handshake `postMessage`) segue
o guia de assinatura incorporada da API. Exige o recurso Embed e uma chave de API ou token de
usuário — tokens de aplicações OAuth não geram sessões.

```ts
// Uma vez por origem: exatamente https://host[:porta], até 10; http só para localhost.
await client.embed.addOrigin('https://app.exemplo.com.br');

const assignment = await client.assignments.create(documentId, {
  method: 'virtual',
  signers: [{ id: signerId, verification_method: 'Email', embedded: true }],
});
// A entrada do signatário incorporado em signing_urls é { signer_id, url: null, embedded: true }.

// A cada exibição do iframe (inclusive recarregamentos), no seu backend:
const { url, expires_at } = await client.embed.createSession(documentId, assignment.id, signerId);
// Entregue `url` só à página desse signatário; vale uma vez, por 5 minutos. Nunca registre nem guarde.
```

- O signatário continua recebendo o convite normal com o código de 6 dígitos que digita no iframe.
  Com verificação `Bypass` e notificação `Bypass` (habilitadas por conta) nada é enviado e nenhum
  código é pedido.
- `createSession()` responde `409` com `ApiError.code` `document_not_ready` (tente de novo em
  instantes), `already_signed`, `document_unavailable` ou `embed_origins_missing`, `403` para um
  membro que não é proprietário nem organizador, e `429` após 30 sessões por signatário por hora.
- Os eventos do iframe são indicações de interface. Confirme o resultado pelos webhooks ou lendo o
  documento antes de liberar qualquer coisa.

### Templates

`templates.list()` faz parte do documento OpenAPI atual. Integrações existentes também podem usar
cinco rotas de gestão de templates — `create`, `get`, `update`, `delete` e `downloadPage` — ausentes
daquele documento; veja as
[notas de compatibilidade](COMPATIBILITY.md#template-management-extensions). A caixa do status
de template pode variar; normalize com `template.status.toLowerCase()` antes de comparar.

```ts
// Cria um template enviando um PDF (multipart). O template começa enviado e
// fica pronto quando suas páginas são processadas.
const criado = await client.templates.create(
  { filePath: './nda.pdf' },          // ou { buffer, fileName: 'nda.pdf' }
  { name: 'Template de NDA' },
);
// →
// {
//   resource: 'template', id: '1032...', name: 'nda.pdf',
//   document_name: 'nda.pdf', message: null, status: 'Uploaded',
//   roles: [{ id: '1032...', name: 'TemplateEditor', assignment_type: 'Editor' }],
//   pages: [], tags: [], created_at: '2026-…', updated_at: '2026-…'
// }

const { data, meta } = await client.templates.list({ search: 'NDA', 'per-page': 20 });
const template = await client.templates.get(criado.id);   // inclui pages[] + default_document_tags
await client.templates.update(criado.id, { name: 'NDA v2', message: 'Por favor, assine' });
const primeiraPagina = template.pages?.[0];
if (primeiraPagina) await client.templates.downloadPage(criado.id, primeiraPagina.id); // → Buffer (JPEG)
await client.templates.delete(criado.id);

// Cria um documento a partir de um template já configurado. Uploads novos têm
// apenas o papel Editor; adicione papéis de signatário no editor da Assinafy antes.
const configurado = await client.templates.get(templateId);
const papelSignatario = configurado.roles?.find(
  (papel) => typeof papel.assignment_type === 'string'
    && papel.assignment_type.toLowerCase() !== 'editor',
);
if (!papelSignatario) throw new Error('O template não tem papel de signatário');
const gerado = await client.documents.createFromTemplate(
  templateId,
  [{
    role_id: papelSignatario.id,
    email: 'signatario@exemplo.com.br',
    name: 'Signatário Exemplo',
    verification_method: 'Email',
    notification_methods: ['Email'],
  }],
  { name: 'NDA - Exemplo', message: 'Por favor, assine assim que puder.' },
);
// A resposta começa com status: 'uploaded' e assignment: null. Acompanhe
// documents.get(gerado.id) ou os webhooks até pending_signature / failed.

// Estime o custo antes de criar → ICostEstimate
await client.documents.estimateCostFromTemplate(templateId, [
  { role_id: 'role_id', verification_method: 'Email', notification_methods: ['Email'] },
]);
// → { documents: 1, total_credits: 0, document_balance: 67, credit_balance: 0,
//     has_sufficient_resources: true, blocking_reason: null, breakdown: [], … }
```

Cada signatário do template usa um `id` existente ou um `email`; `id` prevalece quando ambos são
enviados. O email reutiliza o signatário correspondente da conta ou cria um com `name` e o
`whatsapp_phone_number` E.164 opcional.

Use um contato diferente para cada papel de assinatura, mesmo com valores de `sign_as`
distintos. Um signatário também pode receber uma cópia. Para WhatsApp, um contato
existente já precisa ter telefone. Informar um número junto com o e-mail desse contato
preserva o cadastro original.

O servidor deduz o método do assignment a partir do template. Um template sem campos posicionados
para o signatário aceita `DigitalCertificate`; com campos posicionados, a API devolve `400` porque
o assignment seria `collect`. `estimateCostFromTemplate()` aplica a mesma regra.

Criar um template apenas envia o PDF e provisiona o papel de editor padrão — configure papéis e
campos no editor da Assinafy depois. Os `download_url` dos objetos de página do template são URLs
protegidas; prefira `templates.downloadPage()`, que anexa a credencial da API.

### Tags

Rótulos com escopo de workspace que podem ser anexados a documentos e templates. Os nomes são únicos
por workspace (sem diferenciar maiúsculas).

```ts
await client.tags.list({ search: 'contrato' });           // ITag[]
const tag = await client.tags.create({ name: 'Contratos', color: 'ff8800' });
await client.tags.update(tag.id, { name: 'Contratos Comerciais' });
await client.tags.update(tag.id, { color: null });        // limpa a cor
await client.tags.delete(tag.id);                         // 409 se ainda estiver anexada
await client.tags.delete(tag.id, { force: true });        // desanexa de tudo e apaga
```

Anexe/desanexe tags em um documento específico com `client.documents.listTags / replaceTags /
addTags / detachTag` (veja [Documentos](#documentos)).

Ao anexar, envie até 1.000 nomes de tags; as que faltam são criadas. Ao desanexar, envie o ID
da tag.
Veja as [tags de documentos](COMPATIBILITY.md#document-tags).

### Workspaces

A criação e a atualização aceitam `name` e `notification_sender_type`. Na atualização,
o dono pode exigir autenticação de dois fatores no login dos membros com
`await client.workspaces.update(accountId, { require_mfa: true })`. Ative-a primeiro
na conta do dono para evitar `409 OwnerMfaRequired`. Consulte o valor booleano em
`workspaces.get(accountId)`. Chaves de API e concessões OAuth de terceiros continuam
funcionando. O SDK também aceita as cores abaixo.

```ts
// As cores são hex de 6 caracteres SEM '#' inicial (ao contrário das tags, que o removem).
// '#ff0066' é rejeitado — os endpoints de conta querem exatamente 6 caracteres.
await client.workspaces.create({
  name: 'Meu Workspace',
  notification_sender_type: 'Account',
  primary_color: 'ff0066',
  secondary_color: '0066ff',
});
// → { id, name, primary_color: 'ff0066', secondary_color: '0066ff', created_at }
await client.workspaces.list();
await client.workspaces.get(accountId);
// → também { limits: { webhook_endpoints: 3 } }; com a expansão, signing_features.
const { signing_features } = await client.workspaces.get(accountId, { expand: 'signing_features' });
await client.workspaces.update(accountId, {
  name: 'Renomeado',
  notification_sender_type: 'User',
  primary_color: '112233',
});

// Identidade visual
const tema = await client.workspaces.getTheme(accountId);
const logo = await client.workspaces.downloadLogo(accountId); // Buffer
await client.workspaces.uploadLogo(accountId, { filePath: './logo.png' });
await client.workspaces.uploadLogo(accountId, {
  buffer: logoBuffer,
  fileName: 'logo.png',
  contentType: 'image/png',
});
await client.workspaces.deleteLogo(accountId);

// Últimos 12 meses por padrão; estatísticas diárias exigem um mês YYYY-MM.
await client.workspaces.getStats(accountId);
await client.workspaces.getStats(accountId, {
  granularity: 'daily',
  month: '2026-06',
});

// Medidor do plano (não disponível a aplicações OAuth): balance null = ilimitado.
const uso = await client.workspaces.getUsage(accountId);
// → { plan: 'Pro', type: 'plan', documents_renewal_date: '2026-12-11',
//     balances: { documents: { balance, limit, spent }, credits: { balance, limit, spent } },
//     features: [{ id, code: 'Envelopes', name }, …] }

// A pessoa ou empresa por trás do workspace (donos; só chave de API ou token de usuário).
const identidade = await client.workspaces.getIdentity(accountId); // todos os campos null até salvar
// O primeiro envio exige name, taxpayer_id, phone_number, email e address
// (line1, house_number, neighborhood, postal_code); depois, envie só o que muda, e null limpa
// um campo opcional como company ou address.line2.
await client.workspaces.updateIdentity(accountId, { phone_number: '48999999999' });

// Alertas do workspace, definidos pelos donos; false silencia o alerta para todos.
const politica = await client.workspaces.getNotificationPolicy(accountId); // { editable, owners_receive_all, events }
await client.workspaces.updateNotificationPolicy(accountId, { events: { SignerViewed: false } });

await client.workspaces.delete(accountId);
// `force` cancela uma assinatura paga ativa como parte da exclusão da conta. Não
// é um atalho geral para outras restrições de exclusão.
await client.workspaces.delete(contaRestrita, { force: true });
```

### Times

Times separam o que cada um vê no workspace. Um documento, envelope ou template arquivado num time é visto
pelos seus membros (ou, com `visibility: 'sender'`, só por quem o enviou, exceto modelos) e pelos donos; sem time,
todos o veem. Criar times, adicionar membros e arquivar num time exigem o recurso Teams do plano
(`403 PlanRestricted`); listar, remover e tirar itens de um time, nunca. A gestão de times é só
dos donos; aplicações OAuth precisam de `teams:read` / `teams:write`.

```ts
const time = await client.teams.create({ name: 'Jurídico', visibility: 'team' });
await client.teams.update(time.id, { name: 'Jurídico e compliance' });
const { credentials } = await client.teams.addMembers(time.id, [userId]);
await client.teams.removeMember(time.id, userId);

// Arquive trabalho novo no time, ou mova o existente (null: nenhum time).
await client.documents.upload({ filePath: './nda.pdf' }, { team_id: time.id });
await client.documents.createFromTemplate(templateId, signatarios, { team_id: time.id });
await client.templates.create({ filePath: './nda.pdf' }, { team_id: time.id });
await client.teams.moveTemplate(templateId, time.id); // → template com team_id
await client.teams.moveDocument(documentId, time.id);
await client.teams.moveEnvelope(envelopeId, null); // apenas donos
await client.teams.moveAll(time.id, null);         // → { documents: 12, envelopes: 2, templates: 3 }

// Um time que ainda guarda itens responde 409, a menos que se diga para onde vão.
await client.teams.delete(time.id, { team_id: null });
```

Com OAuth, mover um template exige `templates:write`. O criador pode arquivá-lo em um
time do qual faz parte. Donos também podem passar `null` para retirá-lo do time.
Os próximos documentos herdam o time do template. Omita `team_id` nesse caso.
Informar outro time gera `400`. Documentos já enviados permanecem no time de origem.

Por padrão, a chave de API de um membro e as concessões OAuth dos apps dele veem o que o membro vê.
Um dono pode ampliar uma credencial para todos os times (recurso Teams) ou restringi-la de novo,
com chave de API ou token de usuário:

```ts
const alcance = await client.teams.getCredentialReach(userId);
// → { api_key: false, oauth_grants: [{ id, client: 'Example CRM', workspace_wide: false }] }
await client.teams.setCredentialReach(userId, { api_key: true, oauth_grants: { [grantId]: true } });
```

### Definições de campo

Em `collect`, use as opções do item da solicitação. Alterar a definição só muda as opções das
próximas solicitações. Um campo `choice` aceita de 2 a 20 textos distintos de 1 a 100 caracteres
Windows-1252, sem espaços nas pontas, caracteres de controle, sinais de menor ou maior ou
entidades HTML. Use `menu` (padrão) ou `radio`. Envie `display: null` para voltar ao menu.

```ts
const plano = await client.fields.create({
  name: 'Plano', type: 'choice', choices: ['Mensal', 'Anual'], display: 'radio',
});
const resultado = await client.fields.validate(plano.id, 'Mensal');
// { type: 'choice', success: true, error_message: '' }
```

Em `signerDocuments.sign()`, cada item tem `{ itemId, fieldId, pageId, value? }`.
Envie o texto exato da opção, um booleano para `checkbox` ou um número ou texto para campos numéricos.
Uma caixa obrigatória exige `true`. Omita o valor ou envie `null` para deixar um item opcional em branco.

```ts
await client.fields.create({ type: 'text', name: 'Número do contrato' });
await client.fields.list({ include_inactive: true, include_standard: true });
await client.fields.get(fieldId);
await client.fields.update(fieldId, { name: 'Nome atualizado' });
// O código do signatário segue sozinho. Omita-o para usar as credenciais do workspace.
await client.fields.validate(fieldId, '400.676.228-36', { signerAccessCode });

// Valida vários valores de uma vez
await client.fields.validateMultiple(
  [
    { field_id: 'f1', value: '1111111111111' },
    { field_id: 'f2', value: 'valor@exemplo.com.br' },
  ],
  { signerAccessCode },
);

// Catálogo de todos os tipos de campo reconhecidos pela plataforma
await client.fields.listTypes();
await client.fields.delete(fieldId);
```

### Usuário autenticado

```ts
const usuario = await client.users.getCurrent();
// → { id, name, email, telephone, government_id, is_email_verified,
//     has_accepted_terms, created_at, to_be_deleted_at }

// Funil de documentos entre contas, últimos 12 períodos mensais por padrão.
const mensal = await client.users.getStats();
const diario = await client.users.getStats({
  granularity: 'daily',
  month: '2026-06',
});
// Cada linha traz período, totais de envio/remessa/certificação, contagens de
// notificação por e-mail/WhatsApp/bypass, contagens de verificação por
// e-mail/WhatsApp/bypass/certificado digital, visualizados e concluídos.

const preferencias = await client.users.getNotificationPreferences();
await client.users.updateNotificationPreferences({
  SignerDeclined: false,
  DocumentExpired: false,
  ContractExpiring: true,
  SignerEmailFailed: true,
  PlanLimitNear: true,
  PlanLimitReached: true,
});
// A atualização é um merge: chaves omitidas mantêm o valor atual. Os dois
// métodos devolvem o mapa completo de dezesseis preferências.

// Notificações push nos celulares do usuário, separadas do e-mail (não para apps OAuth).
const push = await client.users.getPushPreferences(); // todas as chaves, padrão true
await client.users.updatePushPreferences({ SignerViewed: false });
```

Cada proprietário de um workspace gratuito pode configurar os avisos de uso mensal.
`PlanLimitNear` avisa quando a maioria dos documentos foi usada e `PlanLimitReached`
quando o último foi usado. Cada aviso sai no máximo uma vez por mês do plano.
Essas chaves pertencem apenas às preferências de e-mail do usuário.

### Webhooks

Uma conta tem 1 endpoint de webhook, ou até 3 nos planos pagos. Cada endpoint ativo inscrito em um
evento o recebe, de forma independente. Tokens OAuth exigem `account:read` para ler endpoints e
`webhooks:write` para alterá-los. Com assinatura ativa, a criação devolve `secret`: guarde-o também
nas integrações OAuth. Ler o segredo depois exige chave de API; uma aplicação OAuth com
`webhooks:write` pode rotacionar um segredo perdido.

```ts
const endpoint = await client.webhooks.createEndpoint({
  name: 'ERP',
  url: 'https://exemplo.com.br/webhooks/assinafy',
  email: 'operacoes@exemplo.com.br',
  events: ['document_ready', 'signer_signed_document', 'signer_rejected_document'],
  signing_enabled: true, // assina as entregas no padrão Standard Webhooks
});
// → { id, name, url, email, events, is_active, is_held, held_since,
//     signing_enabled, secret, created_at, updated_at }

const secret = endpoint.secret; // 'whsec_…'; guarde em armazenamento seguro na criação
await client.webhooks.listEndpoints();                                  // IWebhookEndpoint[]
await client.webhooks.listEndpoints(undefined, { url: 'https://exemplo.com.br/webhooks/assinafy' }); // filtro exato por URL
await client.webhooks.getEndpoint(endpoint.id);
// Troca imediata, com o segredo antigo parando na hora: rotateEndpointSecret(endpoint.id).
// Ou mantenha o segredo antigo assinando junto com o novo por 24 horas durante a troca:
// → { secret: 'whsec_…', previous_secret_expires_at: '2026-11-12T14:00:00Z' }
const { secret: novoSegredo } = await client.webhooks.rotateEndpointSecret(endpoint.id, undefined, { keep_previous: true }); // guarde-o
// Uma entrega `webhook_test` assinada agora (também a um endpoint retido); 10 a cada 10 minutos.
const tentativa = await client.webhooks.testEndpoint(endpoint.id); // IWebhookDispatch, kind: 'manual'

await client.webhooks.listEventTypes();
const historico = await client.webhooks.listDispatches({
  endpoint_id: endpoint.id,
  delivered: false,
  page: 1,
  'per-page': 20,
}); // { data: IWebhookDispatch[], meta?: PaginationMeta }
const failed = historico.data.find((item) => item.event !== 'webhook_test'); // Uma entrega de teste não pode ser reenviada
if (failed) await client.webhooks.retryDispatch(failed.id); // IWebhookDispatch

await client.webhooks.updateEndpoint(endpoint.id, { is_active: false }); // só os campos enviados
await client.webhooks.deleteEndpoint(endpoint.id);       // libera a vaga do plano
// Alternativa quando a integração guardou somente a URL:
// await client.webhooks.deleteEndpointByUrl('https://exemplo.com.br/webhooks/assinafy');
```

URLs novas ou alteradas de webhook devem usar HTTPS. `createEndpoint()` devolve `403` quando o
limite do plano foi atingido e `400` quando outro endpoint
do workspace já usa a mesma `url`. Quando `events` é omitido ou vazio, o SDK envia
`DEFAULT_WEBHOOK_EVENTS` (exportado): `document_ready`, `document_prepared`,
`signer_signed_document`, `signer_rejected_document` e `document_processing_failed`. Em
`updateEndpoint()`, `signing_enabled: true` gera um segredo se ainda não houver e devolve esse novo
segredo uma vez; `false` o descarta.

As rotas anteriores continuam disponíveis e operam sobre o endpoint mais antigo da conta:
`register()` (cria ou atualiza), `get()` (`url` é `null` enquanto não há endpoint) e `inactivate()`.

A Assinafy entrega cada evento como um `POST` HTTP com `Content-Type: application/json`,
`Connection: close` e os headers `webhook-id` (igual em todas as tentativas do mesmo evento para o
mesmo endpoint — use-o para deduplicar), `webhook-timestamp` e, com assinatura ativa,
`webhook-signature`. Qualquer `2xx` é sucesso. Erros de conexão, timeouts, `408`, `429` e `5xx`
recebem até seis tentativas, separadas por cerca de dez minutos; outros status são finais. Depois
de dez entregas falhas seguidas, `is_held` fica verdadeiro e o evento perdido mais antigo é testado
após 3, 15 e 60 minutos, e depois a cada seis horas. O sucesso retoma as entregas e envia os eventos
perdidos do mais antigo para o mais novo. `retryDispatch()` envia uma vez imediatamente, mesmo
durante a pausa. O histórico guarda os primeiros 2.000 bytes da resposta por sete dias.

Cada item do histórico (ou resultado de reenvio) é um `IWebhookDispatch`:

```ts
type WebhookDispatchShape = {
  resource?: string;
  id: string;
  event: string | null;
  activity_id: number;
  endpoint_id?: string | null; // null depois que o endpoint é excluído
  endpoint: string | null;
  payload: IWebhookPayload | Record<string, unknown> | null;
  delivered: boolean;
  webhook_id?: string | null;
  attempt?: number | null;
  kind?: 'scheduled' | 'probe' | 'manual' | string;
  will_retry?: boolean;
  http_status: number | null;
  response_body: string | null;
  error: string | null;
  created_at: string;
  updated_at?: string;
};
```

Todo corpo de entrega usa este envelope:

```ts
type WebhookPayloadShape = {
  id: number;                         // atividade interna; deduplique pelo webhook-id
  event: string;
  message: string | null;
  payload: Record<string, unknown> | null;
  origin: { ip?: string; 'user-agent'?: string } | null;
  created_at: number;                 // segundos Unix
  subject: { type: 'User' | 'Signer' | 'Account' | 'Document' | 'Template'; [key: string]: unknown };
  object: { type: 'User' | 'Signer' | 'Account' | 'Document' | 'Template'; [key: string]: unknown };
  account_id: string;
};
```

Os valores por evento são:

| `event` | `subject.type` | `object.type` | chaves de `payload` |
| --- | --- | --- | --- |
| `document_uploaded` | `User` | `Document` | — |
| `document_metadata_ready` | `User` | `Document` | — |
| `document_prepared` | `User` | `Document` | — |
| `assignment_created` | `User` | `Document` | `user_name`, `user_email`, `user_telephone` |
| `document_ready` | `Account` | `Document` | — |
| `document_processing_failed` | `Account` | `Document` | `error_message` |
| `signature_requested` | `User` | `Document` | `signer_email`, `signer_full_name` ou `signer_whatsapp_phone_number`, conforme o canal |
| `signature_reminder_sent` | `Document` | `Document` | `signer_full_name`, `signer_email`, `signer_whatsapp_phone_number`, `notification_method` |
| `signature_request_delivery_failed` | `Signer` | `Document` | `signer_full_name`, `signer_email`, `signer_whatsapp_phone_number`, `notification_method` (`whatsapp` ou `email`) |
| `signature_request_delivered` | `Signer` | `Document` | `signer_full_name`, `signer_email`, `signer_whatsapp_phone_number`, `notification_method` (`email`) |
| `signature_request_opened` | `Signer` | `Document` | `signer_full_name`, `signer_email`, `signer_whatsapp_phone_number`, `notification_method` (`email`) |
| `signer_created` | `User` | `Signer` | `signer_full_name` |
| `signer_email_verified` | `Signer` | `Document` | `signer_email` |
| `signer_whatsapp_verified` | `Signer` | `Document` | `signer_whatsapp_phone_number` |
| `signer_data_confirmed` | `Signer` | `Document` | `signer_email` |
| `signer_viewed_document` | `Signer` | `Document` | `signer_full_name` |
| `signer_identity_verified` | `Signer` | `Document` | `signer_full_name`, `evidence` quando disponível |
| `signer_identity_verification_failed` | `Signer` | `Document` | `signer_full_name`, `reason` |
| `signer_identity_review_required` | `Signer` | `Document` | `signer_full_name`, `reason_codes` |
| `signer_identity_review_approved` | `Signer` | `Document` | `signer_full_name`, `reviewer_id`, `reviewer_name`, `reason_codes` |
| `signer_identity_review_rejected` | `Signer` | `Document` | `signer_full_name`, `reviewer_id`, `reviewer_name`, `note` |
| `document_approved` | `Signer` | `Document` | `signer_full_name` |
| `approval_rejected` | `Signer` | `Document` | `signer_full_name`, `reason` |
| `signer_handoff` | `Signer` | `Document` | `signer_full_name`, `replacement_name`, `sender_name`, `sign_as`, `reason` |
| `signer_replaced` | `User` | `Document` | `signer_full_name`, `replacement_name`, `sender_name`, `sign_as`, `reason` |
| `signer_signed_document` | `Signer` | `Document` | `signer_full_name` |
| `signer_rejected_document` | `Signer` | `Document` | `signer_full_name` |
| `user_rejected_document` | `User` | `Document` | `user_name` |
| `document_expiring` | `Document` | `Document` | — |
| `document_expired` | `Document` | `Document` | — |
| `template_created` | `User` | `Template` | — |
| `template_processed` | `User` | `Template` | — |
| `template_processing_failed` | `Account` | `Template` | `error_message` |

`payload`, `subject` e `object` dependem do evento. Aceite campos desconhecidos para compatibilidade
futura e só confirme o recebimento depois de um processamento durável e idempotente. Respostas
não-`2xx`, timeouts e falhas de conexão contam como entregas falhas. `assignment_created` e
`document_metadata_ready` não têm ordem garantida. Para entidades de conta, a Assinafy remove a
propriedade `integration` antes de entregar.

`signature_reminder_sent` acompanha `signature_requested` a cada lembrete enviado.
`signature_request_delivery_failed` informa um convite ou lembrete que o WhatsApp ou o serviço de
e-mail não conseguiu entregar (devolução, recusa ou marcação como spam após a entrega); o
`notification_history` do signatário traz o `error_code`. `signature_request_delivered` e
`signature_request_opened` informam um convite ou lembrete por e-mail que chegou à caixa de entrada
ou foi aberto (aproximado: pré-carregamento e verificadores de links podem contar como abertura);
cada um é enviado uma vez por mensagem e não aparece nas atividades do documento.
`document_expiring` dispara uma vez por prazo, quando faltam menos de 24 horas e os
signatários pendentes foram avisados; `document_expired` dispara quando o prazo passou e o status
virou `expired`. Lembretes e os dois eventos de prazo trazem o próprio documento como `subject`.
Assine esses eventos explicitamente; o conjunto padrão não os inclui.

### Verificação de webhooks

Com `signing_enabled: true`, cada entrega é assinada no padrão
[Standard Webhooks](https://www.standardwebhooks.com): HMAC-SHA256 sobre
`{webhook-id}.{webhook-timestamp}.{corpo bruto}`, com a chave em base64 após o prefixo `whsec_`.
`verifySignature()` confere a assinatura em tempo constante e rejeita `webhook-timestamp` a mais de
5 minutos do relógio local. Passe o corpo **bruto**, nunca o JSON re-serializado.

```ts
import express from 'express';

const webhookClient = new AssinafyClient({
  webhookSecret: process.env.ASSINAFY_WEBHOOK_SECRET, // 'whsec_…' de getEndpointSecret()
});

app.post('/webhooks/assinafy', express.raw({ type: 'application/json' }), (req, res) => {
  const corpoBruto = req.body as Buffer;
  if (!webhookClient.webhookVerifier.verifySignature(corpoBruto, req.headers)) {
    return res.status(401).send('Assinatura inválida');
  }

  const evento = webhookClient.webhookVerifier.extractEvent(corpoBruto);
  const tipo = webhookClient.webhookVerifier.getEventType(evento);
  const dados = webhookClient.webhookVerifier.getEventData(evento);
  // Deduplique por req.headers['webhook-id'] antes de processar.

  switch (tipo) {
    case 'document_ready':             break;
    case 'signer_signed_document':     break;
    case 'signer_rejected_document':   break;
    case 'document_processing_failed': break;
  }
  res.sendStatus(200);
});
```

Em runtimes com Fetch (`Request`), passe `await request.text()` e `request.headers`. A tolerância
de horário pode ser ajustada no terceiro argumento, em segundos. Depois de `rotateEndpointSecret()`,
atualize o segredo do receptor imediatamente.

### Endpoints do signatário

Para construir portais de assinatura próprios. Todas as chamadas usam o `signer-access-code` que a
Assinafy envia ao signatário por e-mail/WhatsApp, num transporte que nunca leva as credenciais do
workspace. O código se encerra 30 minutos depois que o signatário termina; as leituras passam a
devolver só o status dele e as demais rotas respondem `410`. O código de um envelope abre cada um
dos documentos do envelope.

```ts
await client.signerDocuments.self(accessCode); // inclui language: 'pt-BR' | 'en' | null
// Idioma da tela de assinatura e das mensagens; disponível antes da verificação e mantido no signatário.
await client.signerDocuments.setLanguage(accessCode, 'en'); // { language: 'en' }
await client.signerDocuments.verifyEmail({ signerAccessCode: accessCode, verificationCode: '123456' });

await client.signerDocuments.getCurrent(signerId, accessCode, { expand: ['envelope'] });
const { data } = await client.signerDocuments.list(signerId, accessCode, { envelope_id, 'per-page': 20 });
// Se is_readable for false, oriente o signatário a abrir o link do próprio documento.
// O valor true inclui verificações de identidade ainda em análise.
// Equivalente a documents.search() do lado do signatário, autorizado pelo código de acesso.
const achados = await client.signerDocuments.search(signerId, accessCode, 'nota fiscal');
// Só o original; um código inutilizável redireciona, e o SDK reporta ApiError 302.
await client.signerDocuments.download(signerId, documentId, 'original', accessCode);

// O contato que o canal do signatário exige (precisa ser dele) e os termos:
await client.signerDocuments.confirmData(documentId, accessCode, {
  email: 'eu@exemplo.com.br',
  has_accepted_terms: true,
}); // null (a API responde data: [])
// Como alternativa, aceite os termos separadamente antes de getAssignment():
// await client.signerDocuments.acceptTerms(accessCode); // { full_name, email, has_accepted_terms }

// Identidade visual para todas as telas, também antes da verificação e após a exclusão
const tema = await client.signerDocuments.getTheme(accessCode); // { account_name, primary_color, secondary_color, logo }
const logo = await client.signerDocuments.downloadLogo(accessCode); // Buffer; 404 sem logotipo

// A cópia certificada nunca é baixada com o código; ela é enviada ao signatário.
// assinavel.certified_copy → { available, notification_method, resends_left }
await client.signerDocuments.resendCertifiedCopy(accessCode); // { available, notification_method, resends_left, sent_to }
// A partir do link dessa mensagem (token = último segmento do caminho):
const certificado = await client.signerDocuments.downloadCertifiedCopy(token); // 302 → ApiError quando expirado
const pades = await client.signerDocuments.downloadCertifiedCopy(token, 'pades'); // 404 se indisponível
await client.signerDocuments.resendCertifiedCopyFromLink(token);

// Gestão da imagem de assinatura ({ reuse: true } guarda para documentos futuros)
await client.signerDocuments.uploadSignature(accessCode, pngBuffer, { imageType: 'signature', reuse: true });
await client.signerDocuments.downloadSignature(accessCode, 'signature');

// Assinar / recusar (registra visualização; o código de envelope pode indicar outro documento dele)
const assinavel = await client.signerDocuments.getAssignment(accessCode, { documentId });
// `sign()` é para assignments collect e exige o valor de cada campo posicionado.
await client.signerDocuments.sign(documentId, assignmentId, accessCode, [
  { itemId, fieldId, pageId, value: 'Assinado pelo signatário' },
]);
await client.signerDocuments.decline(documentId, assignmentId, accessCode, 'Sem autorização');

// `signMultiple()` é só para assignments virtual.
await client.signerDocuments.signMultiple(['doc-1', 'doc-2'], accessCode);
await client.signerDocuments.declineMultiple(['doc-1'], 'Condições desfavoráveis', accessCode);
```

`sign()` também exige que signatários virtuais já tenham confirmado os dados, mas assignments
virtuais normalmente devem usar `signMultiple()`. Signatários por certificado não podem usar
`sign()`; veja [Ramos pagos de assinatura](#ramos-pagos-de-assinatura).
Um signatário que já assinou e chama `sign()` de novo recebe `200` com o assignment atual, mesmo
depois que essa assinatura encerrou o documento; repetir após perder a resposta é seguro.

## Helper de alto nível

Envia um PDF, reaproveita ou cria signatários por e-mail, cria um assignment virtual imediatamente e,
opcionalmente, espera o processamento antes de retornar.

```ts
const resultado = await client.uploadAndRequestSignatures({
  source: { filePath: './contrato.pdf' },
  signers: [
    { name: 'Signatário Exemplo A', email: 'signatario-a@exemplo.com.br' },
    { name: 'Signatário Exemplo B', email: 'signatario-b@exemplo.com.br' },
  ],
  message: 'Por favor, assine',
  waitForReady: true,
  waitOptions: { maxWaitMs: 30_000, pollIntervalMs: 1_000 },
  expiresAt: '2027-12-31T00:00:00Z',
  copyReceivers: ['id-de-signatario-em-copia'],
});

resultado.document;   // IDocumentDetailsResponse já processado (waitForReady: true, o padrão);
                      // o IDocumentUploadResponse cru quando waitForReady: false
resultado.assignment; // IAssignment
resultado.signer_ids; // string[]
```

`waitForReady: false` pula a espera pós-assignment e devolve a resposta inicial do upload. Com o
padrão `true`, o helper cria o assignment primeiro e só então espera os detalhes atuais do
documento. A API permite assignments virtuais em `uploaded` e `metadata_processing` e
os promove automaticamente; só assignments `collect` exigem páginas renderizadas. Todos os
signatários acima usam o canal de e-mail padrão. Um signatário só com telefone seleciona o ramo pago
de WhatsApp descrito antes. `copyReceivers` aceita IDs de signatários existentes, não endereços de
e-mail; eles recebem uma cópia do documento assinado.

O helper não é transacional. Um erro depois do assignment inclui `documentId`, `assignmentId` e
`signerIds` criados no `context` do erro (e em `ValidationError.errors` para timeouts); inspecione
esses IDs antes de decidir se repete o fluxo.

## Erros

Os métodos HTTP rejeitam com uma subclasse de `AssinafyError`. Helpers síncronos como
`oauth.readAuthorizationCallback()` podem lançar antes de qualquer requisição.

| Classe | Quando | O que inspecionar |
| --- | --- | --- |
| `ValidationError` | O SDK recusou a entrada antes de enviar | `err.errors` |
| `OAuthError` | Um endpoint OAuth devolveu `{ error, error_description }`, ou o callback trouxe `?error=` | `err.error`, `err.errorDescription` |
| `ApiError` | A API respondeu com status de falha | `err.statusCode`, `err.responseData`, `err.challenge` |
| `NetworkError` | DNS, conexão ou timeout | `err.message` (já sem credenciais) |
| `AssinafyError` | Classe base de todas as acima | `err.context` |

```ts
import { ApiError, OAuthError, ValidationError, NetworkError, AssinafyError } from '@assinafy/sdk';

try {
  await client.documents.upload({ filePath: './x.pdf' });
} catch (err) {
  if (err instanceof ValidationError) {
    console.error('Falha de validação:', err.errors);
  } else if (err instanceof OAuthError) {
    // OAuthError estende ApiError; ramifique pelo código RFC 6749, não pela mensagem.
    console.error('Erro OAuth:', err.error, err.errorDescription);
  } else if (err instanceof ApiError) {
    console.error(`Erro da API ${err.statusCode}:`, err.code, err.fieldErrors);
    // `err.code` nomeia recusas tratáveis ('PlanRestricted', 'CreditCeilingExceeded',
    // 'IdempotencyKeyInUse', 'EnvelopeOpen', …); `err.fieldErrors` lista cada campo recusado
    // de um 400 como { field, code, message }. `err.challenge` traz o header
    // WWW-Authenticate já interpretado — em um 403 ele nomeia o escopo OAuth que falta.
  } else if (err instanceof NetworkError) {
    console.error('Erro de rede:', err.message);
  } else if (err instanceof AssinafyError) {
    console.error('Erro do SDK:', err.message, err.context);
  }
}
```

`err.challenge` é um `IAuthenticateChallenge` já interpretado. O parser usado internamente está
exportado como `parseWwwAuthenticate()`, para quem precisa ler o cabeçalho `WWW-Authenticate` de
respostas recebidas fora do SDK.

Além dos códigos citados em cada seção, estas recusas trazem `ApiError.code`:

| `err.code` | Status | Quando |
| --- | --- | --- |
| `FreePlanSignerLimit` | `403` | Um workspace gratuito pede mais de três signatários ao criar ou orçar assignment, envelope, documento por template ou agendamento |
| `DocumentClosed` | `409` | O documento foi encerrado e não reabre; não repita |
| `EmailVerificationRequired`, `WhatsappVerificationRequired`, `IdentityVerificationRequired`, `TermsNotAccepted` | `400` | Uma rota do signatário exige essa etapa antes |
| `SignatureImageInvalid`, `SignatureImageBlank` | `400` | Envio da assinatura: o arquivo não é PNG nem JPEG, ou a imagem está em branco |
| `InvalidEmail` | `400` | Criação/atualização de signatário ou `confirmData()`: o endereço não pode receber mensagens |
| `InactiveWorkspaceMember` | `403` | O acesso do membro ao workspace foi desativado |
| `FreeWorkspaceLimit` | `403` | Criação de um workspace adicional sem plano pago |
| `FreePlanEmailLimit` | `429` | `scheduledSends.sendNow()` atingiu o limite diário de e-mails a signatários do plano gratuito; leia `Retry-After`. Nada é cobrado, o agendamento continua pendente e o SDK nunca o repete automaticamente |
| `FreePlanEmailLimitExceeded` | `429` | Só esta requisição convida por e-mail mais signatários do que o plano gratuito permite em um dia; não repita. Nada é enviado nem cobrado |

## Host da API

A API fica em `https://api.assinafy.com.br/v1`, o padrão de `baseUrl`. A descoberta OAuth parte do
`baseUrl` configurado: o documento do recurso protegido
(`https://api.assinafy.com.br/.well-known/oauth-protected-resource`) indica o emissor, cujos
metadados ficam em `https://auth.assinafy.com.br/.well-known/oauth-authorization-server`, com a
tela de consentimento em `/oauth/authorize`. Descubra o emissor a partir da origem da API em vez
de fixá-lo no código:

```ts
const client = new AssinafyClient({ baseUrl: 'https://api.assinafy.com.br/v1' });
const metadados = await client.oauth.getAuthorizationServerMetadata();
const requisicao = await client.oauth.createAuthorizationUrl({
  clientId: process.env.ASSINAFY_CLIENT_ID!,
  redirectUri: 'https://meuapp.exemplo.com.br/oauth/callback',
  scopes: ['documents:read', 'account:read', 'offline_access'],
});
```

Mantenha juntos o emissor, o client ID, as credenciais, o workspace e o `baseUrl` de cada conexão. Token,
revogação e userinfo usam o `baseUrl` configurado. Para testar localmente, exponha somente o
callback por um túnel HTTPS, registre a URL exata e revogue os tokens ao terminar. Veja
[COMPATIBILITY.md](COMPATIBILITY.md).

## Desenvolvimento

```bash
bun install --frozen-lockfile
bun run typecheck    # tipos de src, scripts e testes
bun run lint
bun test             # suítes bun:test
bun run test:coverage
bun run build        # tsup → dist/ (CJS + ESM + .d.ts)
bun run lint:pkg     # publint + arethetypeswrong
bun run audit:api    # confere o SDK contra o OpenAPI publicado
bun run verify       # portão completo de release local
```

## Documentação

- **[README.en.md](README.en.md)** — a mesma referência completa, em inglês
- [API_COVERAGE.md](API_COVERAGE.md) — mapa de operações
- [COMPATIBILITY.md](COMPATIBILITY.md) — variações de requisição e resposta
- [RELEASING.md](RELEASING.md) — processo de publicação
- [Documentação da API](https://api.assinafy.com.br/v1/docs)

## Licença

Distribuído sob a licença [MIT](../LICENSE).
