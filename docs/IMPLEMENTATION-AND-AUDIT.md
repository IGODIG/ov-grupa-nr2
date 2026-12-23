# OV – Grupa Nr. 2 · Audit tehnic și plan operațional

Ultima revizie: 23 decembrie 2026  
Frontend: GitHub Pages · API: Cloudflare Worker · Date: Cloudflare D1  
Scop: aplicație mobilă pentru informarea și coordonarea Grupei Nr. 2, Orhei Vest.

## 1. Arhitectura verificată

- Frontend static în `index.html`, fără framework/build step.
- GitHub Pages publică branch-ul `main` prin GitHub Actions.
- PWA: `manifest.webmanifest`, `sw.js`, pictograme PNG 192/512 și SVG.
- API Worker: `ov-grupa-nr2-api`.
- Baza de date D1: `ov-grupa-nr2`.
- Frontend-ul nu include parole sau chei de configurare. Tokenul de sesiune este păstrat în `sessionStorage`; parola este verificată server-side prin PBKDF2.
- Datele publice sunt limitate la directorul grupei și evenimente. Notele de sprijin sunt protejate prin rolul admin.

## 2. Funcții existente confirmate în cod

### Acces și navigare
- Acces public fără cont la Acasă, Calendar, Destindere și Membrii.
- Autentificare pentru administrare.
- Două niveluri de rol în backend: `admin` și `member`.
- Buton de autentificare în modul public și Deconectare în sesiune.
- Meniu inferior cu patru elemente publice; Sprijin este adăugat pentru administrator.
- La deconectare, zona privată Sprijin este eliminată din DOM pentru a nu lăsa notele încărcate în pagina publică.

### Calendar și evenimente
- Vizualizare lunară, selecție de zi și evidențierea evenimentelor.
- Categorii: vizită, destindere, broadcasting, curățenie, predicare și altele.
- Adăugare, editare și ștergere prin API; editarea și ștergerea seriilor recurente afectează întreaga serie.
- Recurențe săptămânale și lunare.
- Alegerea membrului vizitat pentru evenimentele de tip Vizită.
- Format obligatoriu pentru Destindere: Pizza, Burger, Sushi sau Desert.
- Export de eveniment în format ICS.
- Detectare de duplicate cu confirmare înainte de salvare.
- Broadcasting lunar: prima zi de luni, ca regulă de afișare; nu este creat automat un rând separat în D1.

### Destindere
- Patru carduri tematice cu imagini.
- Evenimente viitoare recurente și istoric.
- Un singur container pentru istoric; containerul duplicat a fost eliminat.

### Membri
- Director public cu căutare și listă de membri.
- Datele de profil extinse nu sunt publicate de endpoint-ul directorului.

### Sprijin
- Zonă administrativă privată.
- Adăugare, editare, arhivare și reactivare note.
- Categorii: vizită, conversație, ajutor practic, încurajare și altele.
- API-ul verifică rolul de administrator.
- Schema D1 a fost corectată: `support_notes.member_user_id` referă acum `group_members.id`, nu `users.id`. Acest lucru rezolvă incompatibilitatea care ar fi blocat salvarea notelor pentru membrii din director.
- Nu se colectează intenționat informații sensibile; notele trebuie să rămână minimale și numai cu acordul persoanei.

## 3. Corecții aplicate în această rundă

- Eliminat containerul duplicat `relaxHistory`, care putea lăsa un panou de istoric gol.
- Formularul Sprijin are layout responsive: o coloană pe mobil și două coloane pe ecrane mai late.
- La logout, secțiunea privată Sprijin este eliminată complet din DOM.
- Cache-ul Service Worker a fost incrementat la `ov-grupa-nr2-v15`, pentru a forța actualizarea fișierelor statice după publicare.
- Verificată sintaxa JavaScript a paginii după corecțiile frontend.
- Corectată schema foreign key a tabelului `support_notes`; verificarea `PRAGMA foreign_key_list(support_notes)` confirmă referința către `group_members(id)`.

## 3a. Aspect nou (ramura `aspect-nou`, 23 decembrie 2026)

- Acasă: soare care vorbește, drumul până la următoarea activitate, patru dale (Predicare, Membrii, Destindere, Ce urmează), alegere la întâmplare a formatului de mâncare. Informații utile este un rând sub dale.
- Paleta OV, 6 culori, definite o singură dată la începutul stilurilor: alb `#FFFFFF` (fundal, carduri), gri închis `#292929` (tot textul), albastru `#4A6DA7` (butoane, linkuri, iconița activă, oamenii din scene), portocaliu `#E08A3C` (doar pe Acasă: salutul și cercurile de la Destindere și Ce urmează), gri deschis `#DFDFDF` (contururi, linii), galben `#F4C95D` (doar soarele). Formatele de mâncare au iconițe în loc de fotografii externe.
- Acasă: dalele apar pe rând la deschidere, soarele face cu mâna, trec doi nori, fiecare iconiță are mișcarea ei, iar la atingere dala se apasă și iconița sare.
- Pagină nouă Predicare, fără nume de perechi. Scene SVG proprii la Predicare, Broadcasting, Destindere și Membrii, fără sigle sau imagini jw.org; televizorul este un simplu link către jw.org. Toate animațiile se opresc la „mișcare redusă”.
- Lista activităților arată fiecare serie o singură dată, cu data cea mai apropiată. Calendarul se deschide pe ziua curentă.
- Corectate: apariția evenimentelor lunare în ziua lor, decalajul de o zi după schimbarea orei, săgețile lunilor în zilele 29-31, datele rămase în formulare după deconectare, formularul de logare deschis în afara ecranului, revenirea la Acasă pe internet lent.
- Iconițe: Tabler Icons (licență MIT). Cache Service Worker: `ov-grupa-nr2-v24`.

## 4. Probleme rămase / îmbunătățiri recomandate

### Prioritate înaltă
- Test end-to-end pe telefoane reale pentru: login, logout, creare/editare/ștergere eveniment, recurente, vizită cu membru selectat, salvare/editare/arhivare notă.
- Test de autorizare cu cont de membru: POST/PUT/DELETE evenimente și toate rutele Sprijin trebuie să răspundă 403.
- Verificare instalare PWA pe Android și iOS și actualizarea versiunii instalate.
- Verificare vizuală pentru lățimi 320, 360, 390 și 430 px; capturile anterioare au arătat overflow în header și controale native în formular.
- Adăugarea unui backup și a unei proceduri documentate de restaurare D1.

### Prioritate medie
- Administrare conturi: listă utilizatori, dezactivare/reactivare, resetare parolă și audit al rolurilor.
- Gestionarea excepțiilor pentru recurențe: anularea unei singure apariții fără ștergerea întregii serii.
- Validare suplimentară a datei/orei și a valorilor de categorie la nivel API.
- Curățarea periodică a înregistrărilor vechi din `login_attempts` și sesiunilor expirate.
- Loguri tehnice fără conținutul notelor private.
- Confirmare de succes/eroare vizibilă și consistentă pentru fiecare acțiune.
- Optimizarea imaginilor externe și fallback când Unsplash nu este disponibil.

### Prioritate redusă
- Galerie foto pentru destinderi, numai cu acordul persoanelor fotografiate.
- Notificări push. Tabelele și listener-ul din Service Worker există, dar endpoint-urile de abonare/livrare și interfața de opt-in nu sunt finalizate.
- Indicator de stare online/offline și mesaj clar când datele API nu pot fi încărcate.
- Îmbunătățiri de accesibilitate: contrast WCAG, focus vizibil, etichete explicite, aria-live pentru mesaje și navigare completă cu tastatura.

## 5. Limitările verificării curente

- Verificarea codului, a schemei D1 și a configurației PWA este efectuată.
- Sintaxa JavaScript a frontend-ului a fost verificată după ultimele corecții.
- Nu a fost executată o suită automată de browser și nu s-au efectuat teste end-to-end cu un cont de membru/admin.
- Nu s-a confirmat vizual instalarea pe iOS/Android în această rundă.
- Prin urmare, funcțiile marcate ca existente sunt confirmate în cod/schema, nu toate confirmate prin utilizare reală.

## 6. Criterii de acceptare pentru operare

Aplicația poate fi considerată gata de operare după ce trec toate testele:
1. Publicul vede doar cele patru secțiuni publice.
2. Administratorul vede și Sprijin; după logout, notele private nu mai rămân în DOM.
3. Membrul autentificat nu poate crea, modifica sau șterge evenimente și nu poate accesa Sprijin.
4. Evenimentele recurente apar corect în lunile următoare.
5. Editarea și ștergerea unui eveniment actualizează toate vizualizările.
6. Notele Sprijin se salvează, se editează și se arhivează cu membrul corect.
7. Nu există scroll orizontal la lățimi mobile uzuale.
8. PWA se instalează și încarcă pagina actualizată după schimbarea cache-ului.
9. Erorile API sunt afișate clar, fără expunerea detaliilor interne.
10. Există backup verificat al bazei de date.

## 7. Reguli de produs

- Numele rămâne **OV – Grupa Nr. 2**; OV înseamnă Orhei Vest.
- Nu se inventează date pentru programul de curățenie.
- Broadcasting rămâne eveniment recurent în calendar.
- Nu se adaugă funcții de aniversare.
- Informațiile private de sprijin sunt accesibile exclusiv administratorilor.
