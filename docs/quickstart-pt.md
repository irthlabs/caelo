# Caelo: guia rápido da CLI gratuita (português do Brasil)

> **Nota de tradução:** guia preparado com assistência de IA. Antes da
> incorporação, confirme a revisão desta versão por uma pessoa fluente
> em português brasileiro.
> AI-assisted translation. Please confirm fluent review of this version
> before merging.

Este guia traduz apenas o início de uso da CLI local e gratuita do Caelo.
Ele não é uma tradução completa do README. O texto completo e canônico em
inglês está em [README.md](../README.md), no repositório
<https://github.com/irthlabs/caelo>.

O Caelo faz análise estática local de código e configuração. Ele procura
padrões conhecidos, por exemplo aritmética de custo de IA com fallback que
engole a multiplicação, chamadas a provedores de IA sem timeout, rotas de IA
sem limite de taxa, credenciais expostas, arquivos `.env` sem proteção no Git
e tabelas do Supabase sem row-level security (RLS) ativado nas migrations,
quando o código do navegador usa o Supabase.

## Pré-requisitos

- Node.js 18 ou posterior.
- Uma pasta de projeto local para analisar.
- Nenhuma conta é necessária para a análise local gratuita.

Na primeira execução com `npx`, o pacote publicado pode precisar ser baixado.
Depois disso, a análise local roda na sua máquina e sem enviar o código-fonte.

## Executar uma versão publicada e revisada

Para fixar a versão publicada indicada neste guia, execute a partir da pasta
do projeto:

```bash
npx --yes caelo@0.1.12 .
```

O ponto (`.`) seleciona a pasta atual.

Se preferir instalar essa mesma versão de forma global:

```bash
npm install -g caelo@0.1.12
caelo .
```

Os comandos deste guia descrevem o comportamento da versão publicada
`0.1.12`. Um branch do repositório pode conter mudanças ainda não publicadas;
este guia não promete que essas mudanças já estejam na versão publicada.

## Escolher o caminho do projeto

Para analisar outra pasta, passe o caminho como argumento:

```bash
npx --yes caelo@0.1.12 ./my-app
```

Se a pasta tiver o mesmo nome de um subcomando da CLI, use o prefixo `./`
antes do nome, para que o Caelo trate o argumento como caminho.

## Saída em texto simples

Sem `--json`, o Caelo imprime um relatório em texto simples, sem códigos de
cor ANSI. O relatório pode mostrar quantos arquivos foram examinados, quantos
foram ignorados, as contagens de achados por severidade (`critical`, `high`,
`medium` e `low`), uma nota (`grade`) quando a cobertura está completa e os
achados agrupados por severidade.

Cada achado pode trazer o arquivo e a linha, o identificador da regra entre
parênteses, um valor com segredos mascarados, o motivo (`why`) e uma sugestão
de correção (`fix`). Os identificadores de regra, como
`accounting.fallback-swallows-math`, `ai-reliability.no-timeout`,
`ai-spend.no-rate-limit`, `ai-spend.no-prompt-cache`,
`supabase.rls-not-enabled`, `secrets.supabase-service-role`,
`secrets.supabase-secret`, `env.committed` e `env.not-ignored`, são mantidos
exatamente como no original em inglês.

A marca `[needs review]` indica um padrão verificado cujo risco depende do
contexto de implantação. Por exemplo, um limite de taxa aplicado apenas em um
gateway externo pode não aparecer nos arquivos analisados.

A pontuação começa em 100 e subtrai 25 por achado `critical`, 12 por `high`,
5 por `medium` e 2 por `low`. As faixas são `90+` (`Solid`), `70+`
(`Needs work`), `40+` (`At risk`) e abaixo de 40 (`Critical`). Esses nomes de
campo e de faixa são mantidos em inglês porque aparecem assim na saída.

## Saída em JSON

Para obter JSON, acrescente `--json`:

```bash
npx --yes caelo@0.1.12 <path> --json
```

Troque `<path>` pelo caminho do projeto, por exemplo `.` ou `./my-app`.
A saída JSON usa `schemaVersion` 1 e inclui campos como `coverage`, `score`,
`grade` e `findings`. Os nomes dos campos técnicos são mantidos exatamente
como no original.

## Códigos de saída

| Código | Significado |
| --- | --- |
| `0` | análise completa sem achados críticos |
| `1` | pelo menos um achado crítico na análise local descrita neste guia |
| `2` | cobertura incompleta ou erro |
| `64` | uso inválido do comando |

## Cobertura incompleta

Uma análise incompleta não deve ser lida como uma análise limpa. Quando há
lacunas de cobertura, o Caelo mantém os achados e informa as lacunas.
Na saída em texto, a nota aparece como `n/a`. No JSON, os campos `score` e
`grade` continuam presentes, ambos com valor `null`. O código de saída é
`2`, salvo quando um achado crítico exige código `1`. Arquivos ilegíveis
impedem a saída com código `0`.

A análise ignora, por exemplo, `node_modules`, `.git`, saídas de build,
`vendor`, ambientes virtuais, lockfiles, arquivos binários, links simbólicos
e arquivos com mais de 1,5 MB. Há limites de 20.000 arquivos, 16 MB de texto
ou 30 segundos, com relato explícito das lacunas de cobertura.

## Limitações principais

- As análises locais leem os arquivos como dados. Elas não executam o seu
  aplicativo e não enviam o código-fonte para fora da máquina.
- Um relatório sem achados não é prova de segurança. Ele significa apenas que
  nenhum padrão verificado correspondeu aos arquivos lidos.
- Padrões estáticos não provam autenticação em tempo de execução nem regras
  de negócio.
- Ajustes de RLS feitos só no painel do Supabase não são visíveis localmente.
- A análise lê a árvore de trabalho atual, não o histórico do Git.
- Comentários que mencionam timeout ou limite de taxa, ou chamadas a modelos
  a duas importações de distância, podem mascarar achados.
- Regras candidatas opcionais ficam desligadas por padrão e não fazem parte
  deste guia rápido.

Depois de corrigir um achado, execute de novo
`npx --yes caelo@0.1.12 .` a partir da pasta do projeto para conferir o
resultado.

## Links

- Repositório canônico: <https://github.com/irthlabs/caelo>
- README completo em inglês: [README.md](../README.md)
- Como contribuir: [CONTRIBUTING.md](../CONTRIBUTING.md)
- Licença MIT: [LICENSE](../LICENSE)

## Checklist for maintainers (English)

This checklist maps each section above to its English source so a maintainer
can review the scope without reading Portuguese. Confirm fluent Brazilian Portuguese
review of the exact revision before merging.

- [ ] Title, status note and scope note: issue scope for a deliberately
  scoped free CLI quickstart, not a full README translation.
- [ ] "Pré-requisitos": README "Quickstart" and "CLI reference, installation,
  and exit codes" (Node.js 18+, project folder, no account for local scans).
- [ ] "Executar uma versão publicada e revisada": README "Quickstart" and
  "CLI reference, installation, and exit codes", pinned to the published
  `0.1.12` version shown in the README examples; unreleased branch behavior
  is explicitly not promised.
- [ ] "Escolher o caminho do projeto": README "Quickstart" (`.` and
  `./my-app`) and the subcommand-named folder note in "CLI reference,
  installation, and exit codes".
- [ ] "Saída em texto simples": README sample report description, "What it
  checks" default rule identifiers, `[needs review]` note and scoring
  paragraph. Command syntax, flags, rule identifiers and field names are
  preserved.
- [ ] "Saída em JSON": README "CLI reference, installation, and exit codes"
  (`--json`, `schemaVersion` 1, `coverage`, `score`, `grade`, `findings`).
- [ ] "Códigos de saída": README "CLI reference, installation, and exit
  codes" and the published caelo@0.1.12 README "Options and exit codes"
  for local scans (exit codes `0`, `1`, `2` and `64`).
- [ ] "Cobertura incompleta": README "How it decides" hostile-input note,
  "Deliberate non-flags and honest limits" limits paragraph and the
  incomplete-scan note near "Who makes it". See also the published
  caelo@0.1.12 lib/report.js, functions summarize, toJson and the plain
  text report, for null fields and the grade display.
- [ ] "Limitações principais": README "Summary", sample report closing lines
  and "Deliberate non-flags and honest limits". Local scans read files as
  data, do not run the app and do not upload source; a report without
  findings is not proof of security.
- [ ] "Links": canonical repository link under
  `https://github.com/irthlabs/caelo` plus local links to `../README.md`,
  `../CONTRIBUTING.md` and `../LICENSE`, to be verified against the submitted
  tree.
- [ ] Exclusions: only the free local CLI onboarding is described, topics
  outside that scope are omitted, and no other translation is changed.
- [ ] No real credentials, customer examples or long dashes are included.
- [ ] Confirm fluent-speaker review of this exact revision before merge.
