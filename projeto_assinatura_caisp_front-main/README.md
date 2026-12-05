# AssineDoc — Frontend

Frontend para a API de assinatura digital de PDFs, construído em JavaScript puro com arquitetura **MVC**.

## Estrutura

```
assinadoc-frontend/
├── index.html                      # Shell HTML da aplicação
├── assets/
│   └── css/
│       └── style.css               # Estilos globais (tema escuro + tipografia)
└── src/
    ├── app.js                      # Entry point — inicializa controllers
    ├── models/
    │   ├── ApiService.js           # DocumentService + SignatureService (HTTP)
    │   └── AppState.js             # Estado global da sessão
    ├── views/
    │   └── UI.js                   # Funções de renderização/DOM puras
    └── controllers/
        ├── UploadController.js     # Passo 1: upload do PDF
        ├── SignersController.js    # Passo 2: cadastro de signatários
        ├── SignController.js       # Passo 3: assinatura e finalização
        └── CanvasController.js    # Canvas de desenho da assinatura
```

## Como rodar

### 1. Inicie o backend
```bash
cd assinadoc-backend
npm install
npm run dev     # porta 3001
```

### 2. Sirva o frontend (qualquer servidor estático)
```bash
# Com Node.js
npx serve assinadoc-frontend

# Com Python
cd assinadoc-frontend && python3 -m http.server 5500

# Com VS Code — use a extensão "Live Server" e abra index.html
```

### 3. Abra no navegador
```
http://localhost:5500
```

> O backend espera `ALLOWED_ORIGIN=http://localhost:5500` (já é o padrão do `.env.example`).

## Fluxo de uso

1. **Enviar** — arraste ou selecione um PDF (máx. 20 MB)
2. **Signatários** — adicione nome e e-mail (opcional) de cada pessoa
3. **Assinar** — para cada signatário:
   - Desenhe a assinatura no canvas
   - Clique no preview do PDF para posicionar
   - Escolha a página
   - Clique **Aplicar assinatura**
4. **Finalizar** — quando todos assinaram, clique **Finalizar documento** e baixe o PDF

## Endpoints consumidos

| Método | Rota | Uso |
|--------|------|-----|
| POST | `/api/documents/upload` | Upload do PDF |
| POST | `/api/signatures/:id/signers` | Cadastrar signatários |
| POST | `/api/signatures/:id/apply` | Aplicar assinatura |
| POST | `/api/signatures/:id/finalize` | Gerar PDF final |
| GET  | `/api/signatures/:id/status` | Consultar progresso |
| GET  | `/downloads/:file` | Download do PDF assinado |
