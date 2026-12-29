# @assinafy/sdk

*Português · [Read in English](README.en.md)*

SDK oficial em TypeScript para a [API Assinafy](https://api.assinafy.com.br/v1/docs), com suporte
a Node.js e Bun, tipos completos e builds ESM/CJS.

O SDK mapeia as 175 operações do OpenAPI publicado (170 com métodos; a troca da sessão incorporada
e quatro rotas de login/senha pertencem ao app da Assinafy), além das
extensões de compatibilidade mantidas
pela API. A referência completa, com payloads, respostas, erros e exemplos de cada recurso, está no
**[manual em português](docs/README.md)**.

## Requisitos

- Node.js 22+ ou Bun 1.4.5
- HTTPS com TLS 1.2 ou superior

## Instalação

```bash
npm install @assinafy/sdk
# ou
bun add @assinafy/sdk
```

## Início rápido

```ts
import { AssinafyClient, type WebhookHeaders } from '@assinafy/sdk';

const client = new AssinafyClient({
  apiKey: process.env.ASSINAFY_API_KEY!,
  accountId: process.env.ASSINAFY_ACCOUNT_ID!,
  webhookSecret: process.env.ASSINAFY_WEBHOOK_SECRET!,
});

const resultado = await client.uploadAndRequestSignatures({
  source: { filePath: './contrato.pdf' },
  signers: [
    {
      name: 'Signatário Exemplo',
      email: 'signatario@exemplo.com.br',
    },
  ],
  message: 'Por favor, assine este contrato',
});

// Guarde esses IDs no servidor. Execute o handler quando o webhook chegar.
const documentId = resultado.document.id;
const assignmentId = resultado.assignment.id;

async function baixarAssinado(rawBody: Buffer, headers: WebhookHeaders) {
  const verifier = client.webhookVerifier;
  if (!verifier.verifySignature(rawBody, headers)) throw new Error('Assinatura inválida');
  const event = verifier.extractEvent(rawBody);
  if (event?.event !== 'document_ready' || event.object?.['id'] !== documentId) return;
  const documento = await client.documents.details(documentId);
  if (documento.status !== 'certificated') return;
  return client.documents.download(documentId);
}
```

Ative a assinatura do webhook `document_ready` e guarde o segredo do endpoint no servidor.
Passe o corpo bruto e os cabeçalhos para `baixarAssinado`. Evite processar entregas repetidas pelo
`webhook-id` e salve o PDF devolvido como `Buffer` junto aos IDs da solicitação.

Se precisar excluir apenas um rascunho sem solicitação, use
`client.documents.delete(documentId, { unassigned_only: true })`. Uma solicitação existente gera
`409 DocumentAssigned` e permanece ativa.

O helper envia o PDF, cria ou reaproveita os signatários e solicita as assinaturas. Para controlar
cada etapa separadamente, siga o [fluxo completo do documento](docs/README.md#ciclo-de-vida-do-documento).

## Autenticação

| Credencial | Uso |
| --- | --- |
| `apiKey` | Automação servidor a servidor no seu próprio workspace; o usuário a cria no app da Assinafy |
| `token` | Token de acesso OAuth de um workspace conectado ao seu aplicativo |
| Sem credencial | Leituras públicas, código do signatário e endpoints OAuth |

```ts
const comChave = new AssinafyClient({
  apiKey: process.env.ASSINAFY_API_KEY!,
  accountId: process.env.ASSINAFY_ACCOUNT_ID!,
});

const comOAuth = new AssinafyClient({
  token: process.env.ASSINAFY_ACCESS_TOKEN!,
  accountId: process.env.ASSINAFY_ACCOUNT_ID!,
});
```

Aplicações conectadas a workspaces de terceiros devem usar OAuth 2.1 com PKCE S256. Veja o
[guia de OAuth](docs/README.md#aplicações-oauth) para descoberta, autorização, callback, rotação de
refresh token e revogação.

## Configuração

| Opção | Padrão | Finalidade |
| --- | --- | --- |
| `apiKey` | — | Credencial `X-Api-Key` |
| `token` | — | Credencial `Authorization: Bearer` |
| `accountId` | — | Workspace padrão |
| `baseUrl` | `https://api.assinafy.com.br/v1` | URL da API |
| `webhookSecret` | — | Verificação de assinatura Standard Webhooks |
| `timeout` | `30000` | Timeout em milissegundos |
| `maxRetries` | `2` | Retentativas seguras para HTTP 429 |
| `logger` | no-op | Logger opcional |

O [manual de configuração](docs/README.md#configuração) explica retentativas, limites e fábricas.

## Fluxo de integração

1. Configure o cliente com uma chave de API ou conclua o fluxo OAuth.
2. Crie ou localize os signatários.
3. Envie o PDF e aguarde o processamento dos metadados.
4. Estime o custo e crie o assignment com a verificação e a notificação desejadas, ou envie vários
   documentos aos mesmos signatários de uma vez com `client.envelopes`.
   Para [aprovação e troca de signatário](docs/README.md#aprovação-e-troca-de-signatário),
   inclua `approvers` ou `allow_handoff` na estimativa e na solicitação.
5. Entregue o link do participante da etapa atual ou exiba a tela de assinatura dentro do seu app com
   `client.embed`, e valide os webhooks antes de processar eventos.
6. Acompanhe a conclusão e baixe o documento assinado ou o certificado.
7. Gerencie termos com `client.contracts`; agende com `client.scheduledSends` e acompanhe o
   estado `pending`, `sent` ou `failed`; cancele um documento e mantenha-o com
   `client.documents.cancel()`.
8. Separe o que cada equipe vê com `client.teams` (recurso Teams do plano) e arquive documentos
   ou templates com `team_id` no envio. Use `teams.moveTemplate()` para mudar o time dos próximos envios.

WhatsApp, biometria com documento e face, certificado digital ICP-Brasil e a verificação `Bypass`
(habilitada por conta) têm pré-requisitos específicos; `workspaces.get(id, { expand:
'signing_features' })` informa quais o plano habilita. O SDK representa A1 e A3 como `DigitalCertificate`; a mídia é escolhida pelo
signatário no navegador. Consulte os [ramos de assinatura](docs/README.md#ramos-pagos-de-assinatura).

Quando alguém assina em duas qualificações, use o mesmo ID de contato e dois valores
distintos de `sign_as` na estimativa e no assignment. Para exigir a rolagem até o fim,
defina `require_scroll_to_end: true` na criação. Uma tela de assinatura própria deve
consultar essa opção e aguardar a rolagem antes de confirmá-la.
Use `require_signature_image: true` para exigir a assinatura desenhada ou enviada e passe
`{ idempotencyKey }` às chamadas de criação para repetir com segurança após perder a resposta.
Com `hide_signers: true`, um signatário não fica sabendo dos demais (planos pagos).
Veja os [exemplos de assignments](docs/README.md#assignments).

## Recursos da API

| Recurso | Área |
| --- | --- |
| `client.documents` | Upload, consulta, artefatos, tags, observadores, cancelamento e criação por template |
| `client.signers` | Cadastro, busca e atualização de signatários |
| `client.assignments` | Solicitações, custos, aprovações, troca de signatário, lembretes, notificações e revisão de identidade |
| `client.envelopes` | Vários documentos aos mesmos signatários, um convite e uma cobrança |
| `client.embed` | Origens e sessões de uso único para assinar dentro do seu app |
| `client.scheduledSends` | Assignments e envelopes agendados |
| `client.teams` | Times, membros, arquivamento de documentos, envelopes e templates e alcance das credenciais |
| [`client.retention`](docs/README.md#retenção-de-documentos) | Política de retenção, exceções permanentes, documentos ocultos e restauração |
| `client.contracts` | Termos, famílias, renovação e encerramento de contratos |
| `client.templates`, `client.tags`, `client.fields` | Conteúdo reutilizável, caixas de seleção e campos de escolha única |
| `client.workspaces`, `client.users` | Workspace, identidade da conta, tema, uso do plano, política de notificações e preferências |
| `client.oauth` | Autorização OAuth 2.1, tokens e dados do usuário |
| `client.webhooks`, `client.webhookVerifier` | Endpoints, entregas e autenticação de eventos |
| `client.signerDocuments` | Acesso por código, aprovação, transferência, idioma e preferências de lembrete |

Veja a [referência por recurso](docs/README.md#referência-de-recursos) e o
[mapa operação a operação](docs/API_COVERAGE.md). As declarações TypeScript e o JSDoc distribuídos
com o pacote documentam os payloads completos.

## Documentação

- [Manual completo em português](docs/README.md)
- [Complete manual in English](docs/README.en.md)
- [Cobertura da API](docs/API_COVERAGE.md)
- [Notas de compatibilidade](docs/COMPATIBILITY.md)
- [Processo de release](docs/RELEASING.md)
- [Documentação oficial da API](https://api.assinafy.com.br/v1/docs)

## Desenvolvimento

```bash
bun install --frozen-lockfile
bun run verify
bun run audit
bun run audit:api
```

`bun run verify` executa a checagem de tipos, lint, testes, cobertura, build e validações do pacote.

## Licença

Distribuído sob a licença [MIT](LICENSE).
