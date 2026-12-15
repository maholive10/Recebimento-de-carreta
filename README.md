# Recebimento de Carretas

App web para registrar os recebimentos de carretas das origens **Porto Amazonas – PR**, **Dourado – SP** e **Progato**: chegada → descarga → conclusão, com avarias, sobras/faltas, fotos de evidência, dashboard e relatórios em PDF e Excel.

Roda em celular, tablet e PC. Hospedagem: **Vercel** + **Upstash Redis** (dados) + **Vercel Blob** (fotos).

---

## Arquivos

| Arquivo | O que é |
|---|---|
| `index.html`, `style.css`, `app.js` | As telas do app |
| `api/app.js` | O servidor (API) |
| `package.json` | Dependências do servidor |

---

## 1. Subir no GitHub e na Vercel

1. Crie um repositório novo no GitHub (ex.: `recebimento-carretas`) e envie **todos os arquivos desta pasta** (mantendo a pasta `api`).
2. Na Vercel: **Add New… → Project** → importe o repositório → **Deploy** (não precisa mudar nenhuma configuração).

## 2. Conectar o banco (Upstash Redis)

Você pode **reaproveitar o mesmo banco** dos outros apps: todas as chaves deste app começam com `rc:`, então não misturam com nada.

1. No projeto na Vercel, abra a aba **Storage**.
2. Clique em **Connect Database** e escolha o banco Upstash que você já usa (ou crie um novo em **Create → Upstash → Redis**).
3. Confirme a conexão para todos os ambientes (Production, Preview, Development).

A Vercel cria sozinha as variáveis `KV_REST_API_URL` / `KV_REST_API_TOKEN` (ou `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`). O app aceita qualquer um dos dois pares.

## 3. Passo a passo do Vercel Blob (fotos)

1. No projeto na Vercel, abra a aba **Storage**.
2. Clique em **Create** (ou **Create Database / Create Store**) e escolha **Blob**.
3. Dê um nome, por exemplo `fotos-recebimento`.
   - Se aparecer a opção de tipo de acesso, escolha **Public** (o app gera links longos e aleatórios para cada foto, então ninguém encontra uma foto sem o link).
4. Clique em **Create**.
5. Na tela seguinte, **conecte o Blob ao projeto** `recebimento-carretas`, marcando todos os ambientes, e confirme.
6. Confira em **Settings → Environment Variables** que apareceu a variável **`BLOB_READ_WRITE_TOKEN`**.
7. Vá em **Deployments**, clique nos **⋯** do último deploy e escolha **Redeploy**. (As variáveis novas só valem depois de um novo deploy.)

Para ver ou baixar as fotos direto pela Vercel: **Storage → (seu Blob) → Browser**. Elas ficam organizadas em `recebimento-carretas/AAAA-MM-DD/`.

> O app comprime cada foto (até ~1600 px) antes de enviar, então cada uma fica com poucas centenas de KB.

## 4. Definir o acesso de administrador

Em **Settings → Environment Variables**, adicione:

| Variável | Valor |
|---|---|
| `ADMIN_USER` | o seu usuário de admin (ex.: `joao`) |
| `ADMIN_PASSWORD` | uma senha forte |
| `ADMIN_NOME` | (opcional) o nome que aparece nos registros, ex.: `João Victor` |

Depois faça **Redeploy** de novo.

## 5. Primeiro uso

1. Abra o app → **Entrar (gestor)** → use o `ADMIN_USER` e `ADMIN_PASSWORD`.
2. Vá em **Cadastros** e, em cada aba (Produtos, Colaboradores, Transportadoras, Tipos de avaria):
   - clique em **Baixar modelo Excel**, preencha e use **Importar Excel**; ou
   - cadastre um a um com **+ Novo**.
3. Vá em **Usuários** e crie os acessos de coordenadores e líderes.

### Formato das listas para importar

- **Produtos:** colunas `Código`, `Descrição` e, opcional, `Peso (kg)`. Se o peso ficar vazio, o app lê da descrição (`7,5KG`, `15KG`, `400G`, `12X85G` = 1,02 kg). Produtos sem peso aparecem marcados em vermelho na lista.
- **Valores dos produtos (R$):** em Cadastros → Produtos, use **Importar valores (R$)** com uma planilha de 3 colunas: `Código`, `Produto` e `Valor unitário` (há um **Modelo de valores** para baixar). Só o valor dos produtos já cadastrados é atualizado; códigos que não existem no cadastro aparecem numa lista ao final. O valor também pode ser digitado em **Editar** no produto.
- **Colaboradores:** `Nome`, `Função`, `Turno` (`T1`, `T2`, `T3`, ou só `1`, `2`, `3`).
  - Para aparecer na lista de **operador**, a função precisa conter a palavra *empilhadeira*.
  - Para aparecer na lista de **conferente**, a função precisa conter *conferente*.
- **Transportadoras:** coluna `Transportadora` (ou `Nome`).
- **Tipos de avaria:** coluna `Tipo de avaria` (ou `Nome`).

Reimportar a mesma lista **atualiza** os itens existentes (mesmo código, ou mesmo nome), sem duplicar.

---

## Como o app funciona

**Fluxo da carreta (tela Doca, atualiza a cada minuto)**

1. **Nova chegada:** origem, transportadora, OR, carga (NF), placa e peso da NF. A data, a hora e o turno são gravados automaticamente.
   - Se a OR já existir, o app avisa e pergunta antes de gravar.
2. **Iniciar descarga:** escolhe um ou mais operadores de empilhadeira e conferentes. A lista mostra só as pessoas do turno atual; marque "mostrar todos os turnos" para ver o resto.
3. **Finalizar recebimento:** responde se teve avaria e se teve sobra/falta.
   - Em cada caso, informa produto, quantidade e tipo. O peso é calculado automaticamente (quantidade × peso unitário).
   - Foto (de 1 a 5) é obrigatória para **avaria** e **sobra**. Para **falta**, basta registrar os produtos e as quantidades; a foto é opcional.
   - Há também um campo de observação.

**Permissões**

- Qualquer pessoa vê tudo. Ela escolhe o próprio nome uma vez no aparelho, e esse nome fica gravado em cada lançamento.
- Depois de gravada, cada etapa não pode mais ser alterada pelo colaborador.
- **Gestores** (coordenadores e líderes, com usuário e senha) podem:
  - editar e excluir registros;
  - manter os cadastros.
- Toda edição feita por gestor fica no histórico do registro: o que mudou, valor antigo e novo, quem mudou e quando.
- Registros excluídos ficam guardados no banco (`rc:excluidos`) com o motivo informado.
- Só o **admin** cria, bloqueia e redefine a senha dos gestores.

**Cadastros**

Remover um item **inativa** o cadastro. Ele some das listas de lançamento, mas os registros antigos continuam mostrando o nome correto.

**Relatórios** (Registros e relatórios / Dashboard)

- Filtros: dia, mês ou período, mais origem, transportadora, turno, status, ocorrência e busca por placa/OR/NF.
- **PDF:** resumo, tabela das carretas e detalhamento das ocorrências com as fotos.
- **Excel:** abas Recebimentos (uma linha por carreta), Avarias, Sobras e Faltas, Fotos (com os links) e Filtro.
- **Valores (R$):** o PDF, o Excel e a ficha do registro mostram o valor unitário e o valor total de cada produto avariado, em sobra ou em falta. O valor vem do cadastro de produtos na hora em que o relatório é gerado, então atualizar a planilha de valores também atualiza os relatórios de períodos anteriores.

**Campos da chegada**

- **Carga:** somente números, até 4 dígitos.
- **Peso total da NF:** o app entende `20.157,00`, `20157,00`, `20.157`, `20,157` e `20157` como 20.157 kg (ponto ou vírgula seguidos de 3 dígitos = milhar). Ao sair do campo ele mostra o valor formatado, e pede confirmação se o peso ficar abaixo de 1.000 kg.
- Também dá para baixar o PDF de um único registro, na tela de detalhe.

**Turnos:** T1 06h–14h · T2 14h–22h · T3 22h–06h (horário de Brasília).

**Cores:** ficam no topo do `style.css` (`--azul`, `--vermelho` etc.), caso queira ajustar o tom.
