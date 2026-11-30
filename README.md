# PA2 · Patrimônio a Dois (PWA React + TypeScript + IndexedDB)

Aplicativo financeiro **Local-First** modelado diretamente sobre a estrutura da sua planilha `Contas`.

## Funcionalidades
1. **Fluxo Mensal:** entradas e saídas agrupadas por categoria, com subtotal, valor editável na linha, toggle pago/pendente, `% de comprometimento` (lançado e previsto) com semáforo, aviso de contas sem valor e card de vencimentos (atrasadas e próximos 7 dias). Contas variáveis mostram o último valor como sugestão.
2. **Recorrências:** lançamentos fixos ou variáveis vivem em uma aba própria. Parcelamentos guardam só o mês da parcela 1 e o total; a parcela atual (ex.: `17/420`) é derivada do mês, nunca armazenada.
3. **Novo mês:** gera o mês seguinte a partir das recorrências ativas e carrega investimentos, dívidas, bens e valores a receber. Avisa se o mês atual tem contas pendentes ou sem valor.
4. **Vínculos:** um lançamento pago soma ou subtrai seu valor em uma dívida, bem, valor a receber ou investimento, escolhido por nome. Ex.: a parcela de um bem financiado reduz a dívida e aumenta o bem; um empréstimo recebido reduz o valor a receber; aporte ou resgate movimenta um investimento.
5. **Patrimônio:** investimentos com atualização em lote (valor anterior, variação, liquidez), cotações (USD/BTC via Coinbase; ações manuais), dívidas, bens e valores a receber.
6. **RSU:** o que já fez vesting entra no **Patrimônio líquido**; o que ainda não fez vesting aparece só no **Patrimônio potencial**.
7. **Dashboard:** gráficos por período (12/24 meses ou tudo): patrimônio líquido vs potencial, entradas vs saídas com semáforo, vested vs não vested, dívidas/bens/a receber, gastos por categoria (clique na legenda isola uma categoria) e escada de liquidez.
8. **Backup:** banco local em IndexedDB (Dexie), exportação/importação de JSON com merge por `updatedAt`, aviso de conflitos, confirmação antes de substituir tudo e lembrete quando o último backup tem mais de 7 dias.

## Migração da planilha

```bash
python scripts/migrate_xlsx_to_json.py Contas.xlsx contas_db.json migration_report.md
```

## Testes

```bash
npm test
```

## Como Rodar

```bash
npm install
npm run dev
```

### Usar no Android (sem hospedagem)
- **HTML único:** rode `npm run build:html`, copie `dist-html/index.html` para o celular e abra com o Chrome pelo app Arquivos. Ainda não testado no Android.
- **APK:** cada push na `main` gera um APK assinado pelo GitHub Actions, publicado em **Releases** (`pa2-1.0.N.apk`). Instale por cima da versão anterior para manter os dados.

### Primeiro uso
O app não traz dados embutidos. Na primeira abertura, toque em **Importar backup** e escolha o `contas_db.json` (ou o último `contas_db_AAAA-MM-DD.json`) salvo no Drive, ou em **Começar do zero**. Os arquivos com dados pessoais (`Contas.xlsx`, `contas_db*.json`, `migration_report.md`) estão no `.gitignore`.

Documentação técnica completa para agentes e desenvolvedores: `AGENTS.md`.
