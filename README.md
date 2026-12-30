# Portal do Aluno externo — Antonio Beltran de Ataide Miranda

Portal para os alunos acessarem de fora do Muse: login por e-mail/senha,
partituras liberadas por aluno/turma, dúvidas, registro de estudo semanal
e aba “Sobre o professor” (identidade visual noite de concerto).

**Nada aqui está publicado ainda.** Este repositório é só o código; a
publicação segue o passo a passo abaixo, na ordem.

## Arquitetura

| Peça | Onde | Papel |
|---|---|---|
| `site/` | GitHub Pages | Página (HTML/CSS/JS puro + supabase-js via CDN) |
| `supabase/schema.sql` | Supabase (Postgres) | Tabelas, RLS, `can_access_score()` |
| `supabase/seed-scores.sql` | Supabase | As 492 fichas (tudo menos Igreja e Partes de estudo; Jamey Aebersold só PDF, sem áudio) |
| `supabase/functions/create-student/` | Supabase Edge Function | Professor cria login de aluno sem sair da conta dele |
| `worker/` | Cloudflare Worker | Entrega o arquivo só para quem tem liberação (403 sem acesso) |
| `scripts/upload-r2.py` | Seu computador | Sobe os 490 arquivos comprimidos para o R2 (retomável) |
| Bucket `portal-partituras` | Cloudflare R2 (privado) | Objetos `<id>.pdf` / `<id>.jpg` |

Como a segurança funciona: o aluno só enxerga no banco as fichas liberadas
para ele ou para a turma dele (regra “bloquear” vence qualquer liberação).
O arquivo em si nunca fica público: o site pede ao Worker com o login do
aluno, o Worker confere a liberação no Supabase e só então entrega o PDF/JPG
do bucket privado. As fichas 63 e 64 (Aebersold Vol. 106 e 108) não têm PDF
e aparecem como “só referência”.

> ⚠️ **Segredos:** a chave `anon` do Supabase é pública por design e vai no
> `site/config.js`. Já a chave **`service_role` nunca** entra no site nem no
> GitHub — ela só vive como segredo do Worker e no ambiente da Edge Function.
> O mesmo vale para as chaves do R2 (só variáveis de ambiente no seu PC).

## Passo a passo (o que o Antonio precisa fazer)

### 1. Criar o repositório no GitHub

1. Em github.com, crie o repositório **`portal-do-aluno`**
   (público, para o GitHub Pages gratuito funcionar; o código não tem
   segredos — os PDFs ficam no R2 privado e os dados, protegidos pelo RLS).
2. Na instalação do GitHub que você autorizou, **selecione o repositório
   `portal-do-aluno`** para ele ficar acessível.
3. Suba o conteúdo desta pasta (`portal-externo/`) para a raiz do repositório.
4. No repositório: **Settings → Pages → Source: “GitHub Actions”**
   (o workflow `.github/workflows/pages.yml` já publica só a pasta `site/`).
   O endereço final será `https://SEU-USUARIO.github.io/portal-do-aluno/`.

### 2. Criar o projeto no Supabase e rodar o SQL

1. Em supabase.com, crie um projeto (região São Paulo, se disponível) e
   guarde a senha do banco.
2. **SQL Editor → New query:** cole todo o `supabase/schema.sql` e rode.
3. Nova query: cole todo o `supabase/seed-scores.sql` e rode
   (são 492 fichas; pode rodar de novo sem duplicar).
4. Confira em **Table Editor → scores**: 492 linhas.
5. **Authentication → Sign In / Providers → Email:** deixe o cadastro
   público **desativado** (“Allow new users to sign up” desligado) —
   só o professor cria contas.
6. Anote de **Project Settings → API**: a **Project URL** e a chave
   **anon public** (vão para o `config.js` no passo 6).

### 3. Criar o seu usuário de professor

1. **Authentication → Users → Add user:** seu e-mail e uma senha forte
   (marque “Auto Confirm User”).
2. No SQL Editor, promova o perfil (troque nome/e-mail):

   ```sql
   update public.profiles
   set role = 'teacher', name = 'Antonio Beltran de Ataide Miranda'
   where id = (select id from auth.users where email = 'SEU-EMAIL@exemplo.com');
   ```

### 4. Publicar a Edge Function de criar aluno

1. **Edge Functions → Deploy a new function**, nome exatamente
   **`create-student`**, cole o código de
   `supabase/functions/create-student/index.ts` e publique.
   (As variáveis `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` já existem lá.)
2. Sem ela, dá para criar aluno manualmente em Authentication → Users e
   ajustar instrumento/nível/turma na tabela `profiles` — mas pela função
   é bem mais rápido, direto na área do professor do portal.

### 5. Ativar o R2, criar o bucket e subir os arquivos

1. Em dash.cloudflare.com → **R2**: ative o serviço
   (a Cloudflare pode pedir um cartão mesmo no plano gratuito; o uso aqui
   é pequeno — confira os limites gratuitos vigentes antes de confirmar).
2. Crie o bucket **`portal-partituras`** e deixe-o **privado**
   (não ative acesso público nem domínio público).
3. **R2 → Manage API Tokens → Create API Token:** permissão
   *Object Read & Write*, restrita ao bucket `portal-partituras`.
   Guarde **Access Key ID**, **Secret Access Key** e o **Account ID**
   (o segredo só aparece uma vez).
4. No computador onde estão os arquivos comprimidos:

   ```bash
   pip install boto3
   export R2_ACCOUNT_ID="..."
   export R2_ACCESS_KEY_ID="..."
   export R2_SECRET_ACCESS_KEY="..."
   python3 scripts/upload-r2.py --dry-run   # confere antes
   python3 scripts/upload-r2.py             # sobe os 490 arquivos
   ```

   O script é retomável: se cair no meio, rode de novo que ele pula o que
   já subiu (mesmo tamanho). No fim ele imprime o resumo
   (esperado: 490 objetos no bucket).

### 6. Publicar o Worker e preencher o config.js

1. Edite `worker/wrangler.toml`: `SUPABASE_URL` (passo 2) e
   `ALLOWED_ORIGIN` = `https://SEU-USUARIO.github.io` (sem barra no final).
2. Publique (precisa do Node instalado):

   ```bash
   cd worker
   npx wrangler login
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY   # cole a chave service_role
   npx wrangler deploy
   ```

   Anote a URL publicada (ex.: `https://portal-arquivos.SEU-USUARIO.workers.dev`).
3. Edite `site/config.js` com os três valores (URL do Supabase, chave anon,
   URL do Worker), faça commit e push. O GitHub Pages republica sozinho.

### 7. Testar de ponta a ponta

1. Abra o endereço do Pages e entre com seu usuário de professor:
   você deve ver as 492 fichas e a aba **Professor**.
2. Na aba Professor, crie um aluno de teste e **não** libere nada:
   entrando como ele, a lista de partituras fica vazia.
3. Libere uma ficha avulsa e um instrumento+nível para ele (ou para a
   turma dele) e confira que só essas aparecem e abrem.
4. Crie uma regra **Bloquear** numa ficha liberada e confirme que ela some.
5. Como aluno, envie uma dúvida e salve o estudo da semana; como professor,
   responda a dúvida e veja o registro na aba Professor.
6. Desative o aluno de teste (ou apague o usuário no Supabase) ao terminar.

## Uso no dia a dia

- **Criar aluno:** aba Professor → formulário (senha temporária; peça para
  o aluno trocar em “Trocar senha”).
- **Liberar material:** por ficha avulsa ou por instrumento+nível, para um
  aluno ou para a turma inteira. “Bloquear” serve para tirar uma ficha
  específica de um conjunto liberado. Revogar apaga a regra.
- **Turmas:** o nome da turma é texto livre no perfil do aluno
  (ex.: `ter-qua-14h`); a regra de turma vale para todos com esse nome.
- **Fichas novas no futuro:** inserir em `scores` (SQL ou Table Editor) e
  subir o arquivo `<id>.pdf` para o R2 com o mesmo script.

## Estrutura

```
portal-externo/
├── site/                  index.html, app.js, style.css, config.js, foto
├── supabase/
│   ├── schema.sql         tabelas + RLS + can_access_score()
│   ├── seed-scores.sql    492 fichas (gerado de externo-fichas.json)
│   └── functions/create-student/index.ts
├── worker/                wrangler.toml + src/index.js
├── scripts/upload-r2.py
└── .github/workflows/pages.yml
```
