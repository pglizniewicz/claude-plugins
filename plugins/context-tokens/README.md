# context-tokens

Plugin do Claude Code, który pokazuje w stopce promptu liczbę tokenów kontekstu
bieżącej konwersacji, na przykład:

```
context: 84.2k (+3.1k) / 200.0k (42%)
```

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
