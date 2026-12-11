# context-tokens

Plugin do Claude Code, który pokazuje w stopce promptu model, poziom effort
i liczbę tokenów kontekstu bieżącej konwersacji, na przykład:

```
Opus ↑ high · context: 84.2k (+3.1k) / 200.0k (42%)
```

- Model to nazwa rodziny modelu głównej pętli (`Opus`), bez wersji. Po `/model`
  stopka zmienia się przy następnym pomiarze kontekstu lub następnej turze.
  Fable ma kolor błędu z motywu.
- Strzałka `↑` znaczy, że alias rodziny (`opus`, `sonnet`, `haiku`) w tej
  wersji Claude Code i na tym koncie wskazuje wyższą wersję niż model sesji.
  Plugin sprawdza to jednym zapytaniem o jeden token na rodzinę i trzyma wynik
  przez 24 godziny. Model wybrany aliasem jest zawsze najnowszy, więc strzałka
  pojawia się tylko przy modelu przypiętym do starszej wersji.
- Effort (`high`) to poziom z ostatniego zapytania głównej pętli. Do pierwszego
  zapytania w sesji i na modelu bez effortu go nie ma.

- Między turami w nawiasie jest przyrost kontekstu w ostatniej turze.
- W czasie tury w nawiasie jest szacunek tokenów wyjścia tej tury (`↓ 1.2k`),
  liczony jako cztery znaki na token.
- W czasie kompaktowania w nawiasie jest `compacting…`.
- Od 120k tokenów stopka ma kolor ostrzeżenia, od 150k kolor błędu.

## Instalacja

Plugin jest w marketplace
[pglizniewicz/claude-plugins](https://github.com/pglizniewicz/claude-plugins):

```
/plugin marketplace add pglizniewicz/claude-plugins
/plugin install context-tokens@pglizniewicz
```

## Licencja

MIT, zob. [LICENSE](../../LICENSE).
