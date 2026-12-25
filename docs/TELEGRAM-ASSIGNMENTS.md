# Telegram – repartizări și notificări

Status la 25.12.2026: migrațiile 0002 și 0003 au fost aplicate în D1 de producție; cele 8 roluri sunt inițializate. Worker-ul existent a fost actualizat și publicat cu webhook handler, conectare conturi, confirmări, înlocuiri, API pentru eligibilitate/repartizări și handler programat. Secretele `TELEGRAM_BOT_TOKEN` și `TELEGRAM_WEBHOOK_SECRET` sunt prezente. Cron Trigger `* * * * *` este activ. Webhook-ul Telegram nu este încă setat, iar interfața admin nouă este pe ramura `feature/telegram-assignments` și nu este încă publicată pe GitHub Pages. Eligibilitatea pe rol trebuie configurată de administrator; nu se deduce automat din repartizările istorice.

## Reguli confirmate
- Un singur administrator al botului.
- Membrii folosesc Telegram pentru acțiunile personale; aplicația web existentă rămâne panoul administratorului.
- Un grup Telegram comun este folosit pentru anunțuri generale; repartizările și confirmările personale sunt trimise în privat.
- 08:00: un singur mesaj cu toate însărcinările membrului pentru ziua respectivă.
- După 30 de minute fără „Am văzut”: un singur memento privat.
- Cu 2 ore înainte: memento privat separat.
- „Am văzut” confirmă citirea mesajului, nu executarea însărcinării.
- Înlocuirea se face direct, fără acceptul înlocuitorului, numai din lista eligibilă configurată de administrator pentru rolul respectiv. Administratorul este notificat.
- Se verifică eligibilitatea și conflictele de program; istoricul schimbărilor se păstrează.
- Cu o oră înainte, administratorul primește raportul ultimei versiuni validate. Data întrunirii se afișează o singură dată ca antet.
- Raport: `Rol | Persoana | Status`. Status `Acceptat` dacă repartizarea inițială nu s-a schimbat; `Schimbat` dacă a fost transferată. Pentru transfer: `Inițial → Înlocuitor`.
- Confirmarea „Am văzut” este urmărită separat de statusul „Acceptat/Schimbat”.

## Conectarea Telegram
1. Administratorul conectează contul Telegram la contul admin deja existent.
2. Aplicația generează un cod unic, cu expirare, pentru fiecare membru.
3. Membrul deschide botul și trimite `/start COD`; backend-ul validează codul și leagă contul Telegram de membrul corect.
4. Botul nu poate trimite mesaje private până când membrul nu pornește conversația cu botul.
5. Tokenul botului și secretul webhook-ului vor exista numai ca Worker Secrets în Cloudflare. Nu se pun în GitHub, în frontend sau în D1.

## Model de date
Migrarea `migrations/0002_telegram_assignments.sql` este aditivă. Adaugă:
- catalogul de roluri și lista de membri eligibili pe rol;
- întruniri în stări draft/validated;
- repartizări cu persoana curentă și persoana inițială;
- confirmări „Am văzut”;
- jurnal de înlocuiri;
- legături Telegram pentru membri și administrator;
- coduri de conectare;
- setări și jurnal idempotent al notificărilor.

## Reguli de siguranță
- Importul are previzualizare; nu suprascrie repartizări validate fără confirmarea administratorului.
- Repartizările existente în calendar nu sunt șterse sau modificate automat.
- Transferul nu poate viza o persoană neeligibilă sau deja ocupată în același interval incompatibil.
- Actualizarea repartizării și jurnalul schimbării se scriu atomic.
- Retry-urile notificărilor nu trebuie să dubleze mesajele.
- Orele se calculează în `Europe/Chisinau`, inclusiv la schimbarea orei.
- Raportul de cu o oră înainte citește numai versiunea validată.
- „Acceptat/Schimbat” și „Am văzut/Neconfirmat” sunt stări distincte.

## Pași de implementare
1. Migrațiile D1 și rolurile inițiale – aplicate în producție.
2. Worker API – publicat; Cron Trigger activ la fiecare minut.
3. Interfață admin pentru linkuri Telegram, eligibilitate și creare/validare repartizări – implementată pe ramura de lucru.
4. Configurarea webhook-ului Telegram și publicarea ramurii în aplicația web.
5. Importul graficului Excel/PDF cu previzualizare și validare explicită.
6. Configurarea listelor de eligibilitate și testele end-to-end înainte de activarea pentru toți membrii.

## Configurație la activare
- `TELEGRAM_BOT_TOKEN` – Worker Secret.
- `TELEGRAM_WEBHOOK_SECRET` – Worker Secret.
- `TELEGRAM_GROUP_CHAT_ID` – setare privată în Worker.
- `PUBLIC_APP_URL` – URL-ul aplicației.
- Cron Trigger pentru verificări periodice, cu interpretarea orei locale `Europe/Chisinau`.

Nu trimite tokenuri sau parole în chat și nu le salva în repository.
