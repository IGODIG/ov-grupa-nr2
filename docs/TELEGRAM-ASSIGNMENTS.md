# Telegram – repartizări și notificări

Status: implementare în lucru, ramura `feature/telegram-assignments`.

## Principii confirmate
- Un singur administrator al botului.
- Membrii folosesc Telegram pentru toate acțiunile personale; aplicația web rămâne panoul administratorului.
- Un grup Telegram comun este folosit pentru comunicări generale. Însărcinările, confirmările și înlocuirile sunt gestionate în privat cu botul.
- La 08:00, membrul primește toate însărcinările din ziua respectivă într-un singur mesaj.
- Dacă nu apasă „Am văzut” în 30 de minute, primește un singur memento.
- Cu 2 ore înainte de întrunire, primește un memento separat.
- „Am văzut” înseamnă confirmarea vizualizării, nu confirmarea executării însărcinării.
- La o solicitare de înlocuire, membrul alege numai din lista de persoane eligibile configurată de administrator pentru rolul respectiv. Transferul se efectuează imediat, fără acceptul persoanei înlocuitoare și fără o a doua aprobare; administratorul este notificat.
- Înainte de transfer se verifică eligibilitatea și conflictele de program. Toate schimbările sunt păstrate în istoric.
- Cu o oră înainte, administratorul primește raportul ultimei versiuni validate. Data întrunirii este afișată o singură dată pentru toate rolurile acelei zile.
- Raportul are coloanele: Rol | Persoana | Status. Statusul este „Acceptat” dacă persoana inițial repartizată a rămas pe rol și „Schimbat” dacă a existat un transfer. Pentru transfer, persoana este afișată „Inițial → Înlocuitor”.
- Starea „Am văzut” este separată de statusul „Acceptat/Schimbat”.

## Flux de conectare Telegram
1. Administratorul conectează contul Telegram la contul admin deja existent în aplicație.
2. Pentru fiecare membru, aplicația generează un cod de conectare cu expirare scurtă.
3. Membrul deschide botul și trimite `/start COD`; backend-ul verifică hash-ul codului și leagă Telegram user ID + private chat ID de membrul corect.
4. Botul nu trimite niciun mesaj privat până când membrul nu a pornit conversația cu botul.
5. Tokenul botului, secretul webhook-ului și cheia de protecție a webhook-ului rămân exclusiv în Cloudflare Worker Secrets. Nu se pun în GitHub sau în D1.

## Model de date
Migrarea `migrations/0002_telegram_assignments.sql` este aditivă și păstrează toate tabelele existente. Ea adaugă:
- catalogul de roluri și eligibilitatea pe rol;
- întruniri cu stare draft/validated;
- repartizări curente și persoana inițial repartizată;
- confirmări „Am văzut”;
- jurnal de schimbări;
- legături Telegram pentru membri și administrator;
- coduri de conectare;
- setări și jurnal idempotent de notificări.

## Reguli de siguranță și consistență
- Niciun import nu suprascrie repartizări publicate fără previzualizare și validare explicită de către administrator.
- Repartizările existente din calendar nu sunt șterse sau modificate de import.
- Un transfer nu poate fi făcut către o persoană care nu este eligibilă pentru rol.
- Un transfer nu poate produce o suprapunere incompatibilă în aceeași întrunire.
- Actualizarea repartizării și scrierea jurnalului de schimbare trebuie executate în aceeași tranzacție D1.
- Trimiterea mesajelor este idempotentă; retry-urile nu trebuie să dubleze notificările.
- Toate momentele se calculează în fusul `Europe/Chisinau`, nu prin offset fix UTC.
- Raportul administratorului citește numai întruniri validate.

## Plan tehnic
1. Aplicare migrare D1 după revizuire.
2. Extinderea Worker-ului API existent cu endpoint-uri admin pentru roluri, eligibilitate, import, validare, confirmări și jurnal.
3. Adăugarea unui Worker separat pentru webhook Telegram și notificări programate, cu binding către aceeași bază D1.
4. Setarea webhook-ului Telegram cu secret token și setarea Cron Trigger.
5. UI admin în aplicația existentă pentru configurarea rolurilor, eligibilității, import și validare.
6. Teste cu conturi Telegram de test înainte de activarea pentru întregul grup.

## Configurație necesară la activare
- `TELEGRAM_BOT_TOKEN` – Worker Secret.
- `TELEGRAM_WEBHOOK_SECRET` – Worker Secret.
- `TELEGRAM_GROUP_CHAT_ID` – identificatorul grupului; setare privată în Worker.
- `PUBLIC_APP_URL` – URL-ul aplicației.
- Cron Trigger pentru verificări periodice; joburile verifică ora locală `Europe/Chisinau`.

Nu se solicită și nu se stochează tokenuri în conversație sau în fișierele repository-ului.
