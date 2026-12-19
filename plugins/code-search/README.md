# code-search

Agent `code-locator` (Haiku) odpowiada na pytanie, gdzie w repozytorium jest
zaimplementowane dane zachowanie: jedno miejsce, wszystkie wywołania albo
brak w repozytorium. Zwraca odwołania `plik:linia` z krótkimi wycinkami kodu.
Szuka tylko przez grep i celowane odczyty i niczego nie edytuje.

Przydaje się, gdy szukanie wymaga wielu kroków w dużym albo obcym drzewie
(na przykład w źródłach jądra), a znalezionego kodu sesja nie będzie
edytować. Przy jednym `grep` albo przed edycją pliku taniej jest szukać
w samej sesji.

## Instalacja

```
/plugin marketplace add pglizniewicz/claude-plugins
/plugin install code-search@pglizniewicz
```

Agent ma nazwę `code-search:code-locator`.
