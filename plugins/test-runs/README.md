# test-runs

Agent `test-runner` (Sonnet) wykonuje listę komend podaną w zleceniu:
zestawy testów, serie pomiarów i buildy kontrolne ze skryptu. Raportuje kody
wyjścia, liczby testów zaliczonych, niezaliczonych i pominiętych, nazwy
i wyjście niezaliczonych, ścieżki zapisanych plików, stan maszyn i każde
odstępstwo od zlecenia. Niczego nie edytuje, nie poprawia i nie ocenia
przyczyn; diagnoza zostaje w sesji, która go wywołała.

Nie nadaje się do biegów, które wymagają człowieka albo decyzji w trakcie
(cykl zasilania, kroki operatora, ocena anomalii).

## Instalacja

```
/plugin marketplace add pglizniewicz/claude-plugins
/plugin install test-runs@pglizniewicz
```

Agent ma nazwę `test-runs:test-runner`.
