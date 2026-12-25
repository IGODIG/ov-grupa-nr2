# Telegram – repartizări și notificări

Status la 25.12.2026: schema Telegram a fost aplicată bazei D1 de producție; cele 8 roluri au fost inițializate. Secretele `TELEGRAM_BOT_TOKEN` și `TELEGRAM_WEBHOOK_SECRET` sunt prezente în Worker. Logica Telegram nu este încă implementată/publicată, webhook-ul nu este setat, iar notificările programate nu sunt active. Sursa Worker-ului existent a fost salvată în `cloudflare/ov-grupa-nr2-api.js` ca bază de lucru.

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
1. Migrarea D1 și rolurile inițiale – aplicate în producție.
2. Endpoint-uri API protejate pentru roluri, eligibilitate, import, validare, confirmări și istoric.
3. Integrarea webhook-ului și a notificărilor programate în Worker-ul API existent.
4. Configurarea webhook-ului cu secret și a Cron Trigger, numai după publicarea și verificarea codului.
5. Interfață admin în aplicația existentă.
6. Teste end-to-end cu un cont admin și câțiva membri înainte de activare în grup.

## Configurație la activare
- `TELEGRAM_BOT_TOKEN` – Worker Secret.
- `TELEGRAM_WEBHOOK_SECRET` – Worker Secret.
- `TELEGRAM_GROUP_CHAT_ID` – setare privată în Worker.
- `PUBLIC_APP_URL` – URL-ul aplicației.
- Cron Trigger pentru verificări periodice, cu interpretarea orei locale `Europe/Chisinau`.

Nu trimite tokenuri sau parole în chat și nu le salva în repository.
