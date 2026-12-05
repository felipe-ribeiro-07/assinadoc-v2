# AssineDoc — Preenchimento e Assinatura Digital de PDFs

Aplicação web para envio de PDFs, cadastro de signatários, inserção de campos de texto preenchíveis em múltiplas páginas, desenho/posicionamento de assinaturas e geração do documento final com hash SHA-256.

O projeto funciona **sem banco de dados**, armazenando sessões e documentos diretamente em disco na pasta `projeto_assinatura_caisp-main/storage/` (com os PDFs assinados em `projeto_assinatura_caisp-main/storage/signed/`), mapeada diretamente para o container Docker.

---

## Estrutura do Projeto

```text
Assinatura_Digital/
├── docker-compose.yml                 # Orquestração dos serviços (backend + frontend)
├── .env.example                       # Exemplo de variáveis de ambiente para Docker
├── projeto_assinatura_caisp-main/     # Backend Node.js / Express / pdf-lib
└── projeto_assinatura_caisp_front-main/ # Frontend HTML/CSS/JS + Nginx
```

---

## Pré-requisitos

- **Docker** e **Docker Compose** instalados (para rodar tudo com um comando)
- *(Opcional, apenas para rodar fora do Docker)* **Node.js 20+**

---

## Passo a Passo: Rodando com Docker (Recomendado)

### 1. (Opcional) Configurar variáveis de ambiente
Se quiser personalizar portas, origens CORS ou SMTP para envio de e-mails, copie o arquivo de exemplo:

```bash
cp .env.example .env
```

*(Se pular este passo, o Docker Compose usa os valores padrão automaticamente: frontend na porta `5500` e backend na porta `3001`.)*

### 2. Subir a aplicação
Na raiz do projeto (`Assinatura_Digital`), execute:

```bash
docker compose up --build
```

Ou em segundo plano (detached):

```bash
docker compose up --build -d
```

### 3. Acessar no navegador
- **Aplicação (Frontend):** http://localhost:5500
- **Healthcheck da API:** http://localhost:3001/health

### 4. Parar os containers
```bash
docker compose down
```

> **Onde ficam os documentos assinados:** Os PDFs finalizados são salvos localmente em `projeto_assinatura_caisp-main/storage/signed/` (tanto rodando com Docker quanto localmente) e continuam preservados na pasta mesmo após `docker compose down`.

---

## Como Testar no Celular (Túnel de Conexão)

Como o container `frontend` (Nginx) já redireciona `/api/`, `/downloads/` e `/health` para o backend na mesma origem, basta expor o serviço `frontend` em um único túnel.

### Opção 1: Túnel HTTPS via Docker (`cloudflared` — recomendado)
Com a aplicação já rodando (`docker compose up -d`), execute em outro terminal:

```bash
docker run --rm --network assinatura_digital_default cloudflare/cloudflared:latest tunnel --no-autoupdate --url http://frontend:80
```

1. Aguarde aparecer no terminal a URL pública HTTPS (ex.: `https://xxxxx.trycloudflare.com`).
2. Abra essa URL no navegador do celular.
3. Mantenha o terminal aberto durante o teste; pressione `Ctrl + C` para encerrar o túnel.

> **Dica:** Se ao abrir no celular aparecer erro de **502 Bad Gateway**, confirme com `docker compose ps` se os containers `assinedoc-backend` e `assinedoc-frontend` estão ativos (`Up` / `healthy`). Se não estiverem, rode `docker compose up -d`.

### Opção 2: Túnel rápido via SSH (`ssh.exe` no Windows)
Com o Docker rodando na porta `5500`:

```bash
ssh -R 80:127.0.0.1:5500 nokey@localhost.run
```

### Opção 3: Acesso direto pelo mesmo Wi-Fi
1. Descubra o IPv4 do seu computador (`ipconfig` no Windows ou `ip a` no Linux/Mac).
2. No celular conectado ao mesmo Wi-Fi, acesse `http://<SEU-IP>:5500` (ex.: `http://192.168.1.25:5500`).
3. Caso não carregue, libere a porta `5500` (TCP) no Firewall para redes privadas.

---

## Como Rodar Localmente sem Docker

### 1. Iniciar o backend
```bash
cd projeto_assinatura_caisp-main
npm install
npm start
```
O backend iniciará em `http://localhost:3001`.

### 2. Iniciar o frontend
Em outro terminal, sirva a pasta `projeto_assinatura_caisp_front-main` com qualquer servidor estático na porta `5500`:

```bash
cd projeto_assinatura_caisp_front-main
npx serve -l 5500 .
```

Depois acesse `http://localhost:5500`.

---

## Como Usar a Aplicação

1. **Documento:** Arraste ou selecione um PDF (máximo de 20 MB) e clique em **Enviar documento**.
2. **Signatários:** Informe os nomes (e e-mails opcionais) de quem vai assinar e clique em **Ir para o editor**.
3. **Editar e Assinar:**
   - Escolha **Assinatura** ou **Campo de texto** na barra superior (clique no PDF ou arraste da barra).
   - Mova, redimensione, edite, duplique (`Ctrl+D`), desfaça/refaça (`Ctrl+Z` / `Ctrl+Y`) ou exclua (`Del`) os campos.
   - Desenhe a assinatura de cada signatário e clique em **Aplicar assinatura**.
4. **Revisar:** Confira signatários e campos preenchidos e clique em **Confirmar e gerar PDF**.
5. **Baixar:** Faça o download do PDF finalizado e copie o hash SHA-256 se desejar.

---

## Testes Automatizados

Para validar a matemática de coordenadas (rotações `0°/90°/180°/270°` e `CropBox`) e o fluxo completo da API:

```bash
cd projeto_assinatura_caisp-main
npm test
```
