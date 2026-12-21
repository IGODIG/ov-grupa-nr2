# OV – Grupa Nr. 2 · Plan de implementare

Acest document urmărește implementarea și criteriile de acceptare. Nu marchează funcționalități ca finalizate înainte de testare.

## 1. Interfață și navigare
- [x] Structură inițială mobile-first.
- [x] Navigare Acasă, Calendar, Destindere, Membrii.
- [x] Stil luminos, contrast moderat, fără aspect de dashboard administrativ.
- [x] PWA manifest și service worker de bază.
- [x] Selectarea unei zile în calendar.
- [x] Calcularea primei zile de luni din fiecare lună pentru Broadcasting.
- [ ] Teste vizuale pe Android, iOS și ecrane desktop.
- [ ] Verificarea accesibilității: contrast, focus, etichete și tastatură.

## 2. Calendar și evenimente
- [ ] Vizualizare lunară și detalii pentru fiecare eveniment.
- [ ] Adăugare, editare și ștergere evenimente de către administratori.
- [ ] Câmpuri: titlu, dată, oră, descriere și locație.
- [ ] Recurențe configurabile.
- [ ] Broadcasting: prima zi de luni a fiecărei luni.
- [ ] Curățenie: miercuri 18:30 și sâmbătă 18:00, numai în săptămânile confirmate prin programul primit.
- [ ] Destindere cu grupa: eveniment lunar cu gazdă și format Pizza, Burger, Sushi sau Desert.

## 3. Membri și acces
- [ ] Autentificare individuală.
- [ ] Roluri separate: membru și administrator (doi administratori).
- [ ] Profiluri cu date opționale și vizibilitate controlată.
- [ ] Datele personale stocate numai într-un backend securizat.
- [ ] Notele de „Grijă și sprijin” accesibile exclusiv administratorilor.
- [ ] Protecție contra accesului neautorizat, limitare încercări și sesiuni sigure.

## 4. Publicare și operare
- [ ] Publicare frontend prin GitHub Pages, după activarea Pages în repository.
- [ ] API și bază de date securizate, separate de codul public.
- [ ] Configurare secrete exclusiv în mediul serverului.
- [ ] Backup și procedură de recuperare.
- [ ] Verificarea instalării PWA și a comportamentului offline.

## 5. Audit final obligatoriu
- [ ] Testare funcțională pentru fiecare flux.
- [ ] Testare responsive pe telefoane și desktop.
- [ ] Testare roluri și autorizare.
- [ ] Testare securitate și confidențialitate.
- [ ] Testare performanță și accesibilitate.
- [ ] Verificare erori în browser și server.
- [ ] Corectarea problemelor și retestare.
- [ ] Raport final cu severitate Critical / High / Medium / Low și verdict PASS / FAIL.

## Reguli de proiect
- Nu se introduc date reale ale membrilor în repository-ul public.
- Nu se inventează date pentru programul de curățenie.
- Nu se adaugă funcții de aniversare.
- Broadcasting este un eveniment recurent în calendar, nu un modul separat.
- Numele proiectului rămâne „OV – Grupa Nr. 2”; OV înseamnă Orhei Vest.
