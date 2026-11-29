Beim Projekt wird eine relationale Datenbank mit einer Mongo-Implementierung verglichen.

Es gibt mehr VORSCHLÄGE für Bonus-Punkte zu erwerben, maximal 10 Punkte können für die Note gerechnet werden. 

Teil 1 ist verpflichtend und ergibt - gemeinsam mit dem schriftlichen Theorieteil bestenfalls ein GUT (bei 10 Punkten auf Theorieteil).

Die Aufgaben aus dem optionalen Teil können frei kombiniert werden und sind ergänzende Aufgaben für entsprechende Punkte-Zugaben. Es können auch neue Themen vorgeschlagen werden für Bonuspunkte. Bitte vor der Implementierung Vorschlag schicken/präsentieren um die möglichen Bonuspunkte "auszuverhandeln".

---------- Verpflichender Teil (max 6 Punkte) --------------------

## Schritt 1: 
Auswahl eines bestehenden rel. Projektes mit skalierbarer seed-Integration in 2er-Teams.
Wichtig ist, dass man dieses datenseitig beliebig skalieren kann. Also zwischen 10 und 100.000 Testfälle für writing-Operationen durchführen kann. Das relationale Projekt sollte zumindest in 3 verschiedene Tabellen persistieren, bestenfalls in der realtionalen Abbildung eine m.n-Beziehung (json natürlich embedded).

## Schritt 2: 
Nach Auswahl des relationalen Referenzprojektes Implementierung einer zweiten Persistenzvariante über MongoDB-Schnittstelle der Wahl mit einem json-File-Aufbau "Optimiert auf Frontend" (vergleiche Unterricht, also EMBEDDED)

Musterprojekte für C# und Java für die Implementierung der MongoDB-API sind zu finden unter 
https://github.com/schletz/Dbi3Sem/tree/master/13_NoSQL/Uebungen/SalesDb/SalesDbGenerator
* 1 Punkt für json-Modell
* 1 Punkt für lauffähige Implementierung zur Ausführung von Schritt 3

## Schritt 3: 
Testen der CRUD-Operations sowohl auf json-DB als auch auf relationale DB mit Laufzeiten. Also zuerst 

* Writings (rel und noSQL) in 3 verschiedenen Skalierungen (100 - 1000 - 100000) , 
* 4 Finds (ohne Filter, mit Filter, mit Filter und Projektion, mit Filter, Projektion und Sortierung)
* 1 Update mit Filter, eines ohne Filter
* 1 Delete mit Filter
alles inkl. Vergleich auf die Relationale DB, dh das Programm kann sowohl relational als auch json-based speichern und Tests hintereinander ausführen.

DIESER TEST KANN WAHLWEISE 
* mit dem Tracking von unittests gemacht werden ODER
* mit K6 (gibt extrapunkte)

2 Punkte für gesamten Schritt 3

## Abgabe

* Pünktliche Abgabe (1 Punkt) und Fragen beim Prüfungsgespräch (1 Punkt)
Achtung: pro Woche verspätete Abgabe 0.5 Abzug (das geht auch ins Minus)

-------------- VERPFLICHTENDER TEIL ENDE ---------------------

Erweiterte Kompetenzen:

Weitere Punkte können erworben werden für 

* Änderung der Abfrage, sodass eine Aggregation notwendig wird --> Vergleich der Read-Laufzeiten zum selben Query auf der Relationalen. 0.5 Punkte

* veränderte Version des Modells, bei dem mit referencing gearbeitet wird und erneuter Vergleich aller Laufzeiten 1 Punkte

* Umsetzung und Vergleich der Laufzeiten mit der cloud 0.5

* Verwendung eines json-Schemas, Laufzeitenvergleich und Tests, welche dieses Schema verletzen 0.75 

Crud-&Test-funktionales Frontend (nicht swagger oä) mit Zugriff auf die Mongo-Struktur und Tests, für 1.5 Punkte kann dieses Frontend  Daten der json-DB anzeigen, Crud-operations für dieses Operationen ausführen (funktionale Buttons für insert, read, ...), Laufzeiten der Tests anzeigen und Testvariante auswählen (zB mit/ohne Index) . Man bekommt natürlich Teilpunkte, wenn zB "nur" die Tests über das Frontend gesteuert werden. 

* Vergleich der Laufzeiten beim Setzen eines Index auf die Mongo-Struktur 1.0 Punkte

* Irgendwas cooles, das hier nicht aufgezählt ist: mit uns vorab auszuhandeln
