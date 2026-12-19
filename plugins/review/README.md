# review

Agenci przeglądu do Claude Code. Każdy tylko raportuje i niczego nie edytuje;
poprawki nanosi sesja, która go wywołała.

| Agent | Model | Co sprawdza |
|---|---|---|
| `prose-reviewer` | Sonnet | język diffu przed commitem: przenośnie, animizację, czas względny, historię tekstu, zdania bez czasownika |
| `fact-reviewer` | Opus | czy zdania diffu (komentarze, dokumenty, wiadomość commita) są prawdziwe względem kodu i wyników |
| `kernel-reviewer` | Opus | sterownik jądra Linux (ALSA, USB) względem reguł jądra, z odwołaniami do podanego drzewa źródeł |
| `results-reviewer` | Opus | wyniki biegu pomiarowego: sumy, wartości niemożliwe, odstające próby, kod analizy |

## Reguły projektu

`prose-reviewer` czyta plik `.claude/review-rules/prose.md` w katalogu
głównym repozytorium, jeśli taki istnieje. Reguły z tego pliku obowiązują
obok wbudowanych, a ich identyfikatory trafiają do raportu. W pierwszej
linii raportu agent podaje, czy plik przeczytał.

## Instalacja

```
/plugin marketplace add pglizniewicz/claude-plugins
/plugin install review@pglizniewicz
```

Agenci z pluginu mają nazwy z prefiksem, na przykład `review:prose-reviewer`.
