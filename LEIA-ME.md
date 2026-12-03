# Meu Controle Financeiro — aplicativo desktop

Esta versão abre numa janela própria de aplicativo no Windows, sem precisar abrir manualmente um navegador. A interface é exibida numa janela Electron e os dados continuam no servidor local Node.js com banco SQLite.

## Requisitos
- Windows 10/11 (para `iniciar.bat` e `criar-atalho.ps1`)
- Node.js 22.13.0 ou superior
- Internet apenas na primeira instalação, para baixar o Electron via npm

## Primeira execução
1. Extraia a pasta `Finance` para um local permanente, por exemplo `C:\Users\Brend\Desktop\Finance`.
2. Abra a pasta no VS Code ou no Explorador de Arquivos.
3. Dê dois cliques em `iniciar.bat`. Na primeira vez, ele instala o Electron; aguarde terminar.
4. O aplicativo abrirá numa janela própria, maximizada. Feche e abra novamente por `iniciar.bat` quando quiser.

## Criar atalho no desktop
Depois de extrair a pasta, clique com o botão direito em `criar-atalho.ps1` e escolha executar com PowerShell, ou abra PowerShell na pasta e execute:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\criar-atalho.ps1
```

Será criado `Meu Controle Financeiro.lnk` na área de trabalho. Dê dois cliques nele para abrir o aplicativo. Não mova a pasta do projeto depois de criar o atalho; se mover, execute o script novamente.

## Executar pelo terminal
```powershell
npm install
npm run desktop
```

## Banco e backups
O banco fica em `data\financas.db` e os backups automáticos em `data\backups`. Não apague essa pasta se quiser preservar seus dados. Faça cópias regulares da pasta `data` para outro disco.

## Versão 1.2 — ajustes de configurações e interface
- As configurações salvam ao sair do campo sem redesenhar a tela nem tirar o foco do usuário.
- É possível criar quantas categorias, origens e formas de pagamento forem necessárias, sem o limite artificial anterior de 100 itens.
- Nomes de categorias e listas de configuração não têm limite artificial de caracteres.
- A meta percentual aceita valores acima de 100%, se esse for o objetivo definido pelo usuário.
- Ao remover uma categoria, os gastos existentes são transferidos para “Sem categoria”.
- Interface refinada com seções de configuração mais claras, estados de salvamento e botões padronizados.

## Notas técnicas
- O Electron cria uma janela desktop; a interface existente continua em `public\index.html`.
- O servidor escuta apenas em `127.0.0.1:3000` quando iniciado pelo aplicativo desktop.
- O servidor é executado por um processo Node.js separado para usar o módulo SQLite nativo do Node.
- Se a porta 3000 já estiver sendo usada por outro programa, feche esse programa antes de iniciar.
- Para desenvolvimento, `npm run desktop` abre a janela. `npm start` inicia apenas o servidor HTTP.


## Versão 1.2.1 — correção das configurações
- O botão de adicionar categoria agora abre um campo dentro da própria janela; não usa `prompt()`, que não é suportado nesse contexto do Electron.
- Erros ao salvar configurações aparecem na tela e não recarregam a página automaticamente, evitando apagar as edições que ainda estão no formulário.
