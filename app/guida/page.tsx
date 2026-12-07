/**
 * The guide for the social media manager — what it shows, what each button
 * does, and what stays with JJ. Static: nothing here reads or writes data.
 */
import { PageHead } from "../../components/Ui";

export const metadata = { title: "Guida, cockpit GGO Med" };

const section = "border-t border-line py-8";
const h2 = "document-title mb-3 text-[1.5rem]";

export default function GuidePage() {
    return (
        <div className="pb-12">
            <PageHead title="Guida" lead="Come scorre il lavoro social di GGO Med in questo cockpit." />
            <div className="max-w-[46rem] px-10 max-sm:px-5">
            <section className="field-mint -mx-10 px-10 py-8 max-sm:-mx-5 max-sm:px-5">
                <h2 className={h2}>Novità</h2>
                {/* Newest first. Every change the social media manager can see adds an entry here. */}
                <dl className="space-y-4">
                    <div>
                        <dt className="font-semibold">7 dicembre 2026: riprendi una bozza e trova il girato da Oggi</dt>
                        <dd>Se passi da <a className="underline" href="/posts">Proponi</a> a un&apos;altra pagina e torni nella stessa scheda del browser, ritrovi i campi compilati. Scegli di nuovo i file e ripeti la conferma sulla privacy. In <a className="underline" href="/review">Oggi</a> trovi anche <strong>Carica media</strong> e la sezione dedicata alle modifiche che hai chiesto. Se manca un file necessario per il controllo, puoi chiedere modifiche prima di segnare il post pronto per JJ.</dd>
                    </div>
                    <div>
                        <dt className="font-semibold">1 dicembre 2026: chiedi agli agenti dal post</dt>
                        <dd>Aprendo un post da <a className="underline" href="/review">Oggi</a>, o dai tuoi post in <a className="underline" href="/posts#miei">Proponi</a>, trovi <strong>Chiedi agli agenti</strong>: il messaggio parte con il post già indicato e le risposte si leggono lì e in <a className="underline" href="/briefs">Brief</a>. Un post tuo che JJ rimanda lo correggi tu: gli agenti non lo toccano, salvo che glielo chieda tu.</dd>
                    </div>
                    <div>
                        <dt className="font-semibold">Dicembre 2026: Ernesto ti risponde subito</dt>
                        <dd>Quando scrivi a Ernesto nei <a className="underline" href="/briefs">Brief</a>, di solito ti arriva una <strong>risposta rapida</strong> in pochi minuti: conferma, ti chiede quello che manca e dice quando se ne occupa. Il lavoro vero resta nei suoi turni. Le altre conversazioni restano come prima.</dd>
                    </div>
                    <div>
                        <dt className="font-semibold">1 dicembre 2026: parli con più agenti, ed Ernesto ti ascolta subito dopo JJ</dt>
                        <dd>Nei <a className="underline" href="/briefs">Brief</a> ora scrivi anche a Edmondo e Daria (il sito), Berenice (ricerca), Emily (newsletter) e Ambrogio (se qualcosa non funziona; legge il lunedì). Sul lavoro social la tua direzione per Ernesto viene seconda solo a quella di JJ, e resta davanti a lui finché non chiudi la conversazione: quando una cosa è fatta, chiudila.</dd>
                    </div>
                    <div>
                        <dt className="font-semibold">Dicembre 2026: il cockpit ha un aspetto nuovo</dt>
                        <dd>
                            La Coda social ora si chiama <a className="underline" href="/review">Oggi</a> e comincia da quello che tocca a te: prima i post che JJ ti ha rimandato, poi quelli da controllare, poi i tuoi. Un post rimandato si sistema con <strong>Correggi e riproponi</strong>: il testo è già scritto, i file vanno scelti di nuovo. In <a className="underline" href="/posts">Proponi</a> vedi i giorni liberi del calendario e l&apos;anteprima mentre scrivi. Ogni post racconta <strong>Che cosa è successo</strong>. Il rosso vuol dire una cosa sola, «esce al pubblico», e quel pulsante ce l&apos;ha solo JJ. Sul telefono il menu è in basso; Risultati, Carica media, Pagine del sito, Guida ed Esci sono in «Altro».
                        </dd>
                    </div>
                    <div>
                        <dt className="font-semibold">1 dicembre 2026: Proponi un post</dt>
                        <dd>Il tuo lavoro finito, fatto con Canva, CapCut o altro, si carica da <a className="underline" href="/posts">Proponi un post</a>: immagine, carosello o reel, per Instagram e Facebook. Il server prepara i file, la casa fa il suo controllo e poi decide JJ. Da lì segui a che punto è ogni post e riscarichi i file. TikTok e le storie non passano da qui.</dd>
                    </div>
                    <div>
                        <dt className="font-semibold">1 dicembre 2026: Scarica</dt>
                        <dd>Le immagini e i video dei post si scaricano dall&apos;anteprima, anche aprendo un post da <a className="underline" href="/review">Oggi</a>.</dd>
                    </div>
                </dl>
            </section>

            <section className="py-8">
                <h2 className={h2}>Guida al brand e ai social</h2>
                <p>Lo standard GGO Med per il lavoro social, approvato da JJ: le quattro regole che non si piegano, la voce, come nominare JJ, loghi e colori, formati e dimensioni, schemi per le didascalie, i canali e la checklist da seguire prima di programmare.</p>
                <p className="mt-2"><a className="underline" href="/api/social/library/social-media-guide" target="_blank" rel="noopener">Apri la guida interattiva</a> (scelta del formato, colori che si copiano con un clic, una schermata per le didascalie, una checklist che ricorda le tue spunte) oppure <a className="underline" href="/api/social/library/social-media-guide.pdf">scarica il PDF</a>.</p>
                <p className="mt-2">È interna: non inoltrarla e non pubblicarne nessuna parte.</p>
            </section>

            <section className={section}>
                <h2 className={h2}>Come si muove il lavoro</h2>
                <ol className="list-decimal space-y-1 pl-5">
                    <li>Gli agenti della casa pianificano e producono ogni post: immagini, didascalia e hashtag.</li>
                    <li>Quando un post è pronto per essere giudicato <strong>aspetta JJ</strong> e compare in <a className="underline" href="/review">Oggi</a>.</li>
                    <li>Lo controlli e lo segni <strong>Pronto per JJ</strong>, aggiungi una nota, oppure <strong>chiedi modifiche</strong>.</li>
                    <li>Decide JJ: approva, e <strong>approvare è pubblicare</strong> (la sua approvazione pubblica il post nel Social Planner del sito e lo passa a Buffer, che lo pubblica nel suo giorno), oppure lo rimanda, di solito con la tua nota.</li>
                </ol>
            </section>

            <section className={section}>
                <h2 className={h2}>I tre pulsanti</h2>
                <dl className="space-y-3">
                    <div>
                        <dt className="font-semibold">Pronto per JJ</dt>
                        <dd>Hai controllato il post e pensi che possa uscire. Aggiungi una breve nota se c&apos;è qualcosa che merita la sua attenzione. JJ vede &ldquo;Controllato da&rdquo; con il tuo nome e l&apos;ora. Non pubblica niente.</dd>
                    </div>
                    <div>
                        <dt className="font-semibold">Aggiungi nota</dt>
                        <dd>Lascia un commento nella storia del post senza cambiarne lo stato — una domanda, un suggerimento, un fatto da verificare.</dd>
                    </div>
                    <div>
                        <dt className="font-semibold">Chiedi modifiche</dt>
                        <dd>Il post va rilavorato. Scrivi prima cosa va cambiato: la nota è obbligatoria. JJ vede &ldquo;Modifiche chieste&rdquo; con il tuo nome sul post e lo rimanda al team; il post resta in coda finché non lo fa.</dd>
                    </div>
                </dl>
            </section>

            <section className={section}>
                <h2 className={h2}>Cosa resta a JJ</h2>
                <p>Pubblicare, in ogni forma — un post, una risposta a un commento, una pagina del sito, una newsletter — spetta a JJ. Approvare, programmare o inviare a Buffer, rimandare un post, rifiutarlo, chiuderlo o eliminarlo, e cambiare una data di pubblicazione spettano solo a lui. Tu agisci sui post che aspettano JJ, quelli di Oggi. I pulsanti per il resto non ti vengono mostrati, e il server li rifiuta se richiesti. È voluto: GGO Med è uno studio medico, e niente arriva al pubblico senza l&apos;approvazione del clinico.</p>
            </section>

            <section className={section}>
                <h2 className={h2}>Le note sono una storia condivisa</h2>
                <p>Ogni nota si aggiunge al post con data, ora e nome di chi la scrive, su una riga, e niente viene mai sovrascritto. Il campo è condiviso e corto (1.600 caratteri per le persone, il resto è riservato agli agenti), quindi tieni le note brevi. Scrivi come su un documento condiviso: chiara, precisa, gentile. Puoi scrivere le note e i brief in italiano; ciò che GGO Med pubblica resta in inglese britannico.</p>
                <p className="mt-2">Le parentesi quadre diventano tonde: gli agenti usano marcatori tra parentesi quadre nello stesso campo.</p>
            </section>

            <section className={section}>
                <h2 className={h2}>Dare la direzione alla casa</h2>
                <p>Nei <a className="underline" href="/briefs">Brief</a> dici agli agenti cosa produrre. Scegli a chi è rivolto — Ernesto pianifica e gestisce la produzione social; Samantha scrive le didascalie, Greta monta il girato reale e Titti divide le registrazioni grezze, tutti tramite Ernesto; Ginevra crea reel generativi; Natascia risponde alle domande sui numeri; Berenice fa ricerca ed Emily scrive la newsletter, tramite Ernesto; Edmondo cura il sito, con Daria; Ambrogio se qualcosa non funziona, e legge una volta a settimana, il lunedì — e scrivi cosa vuoi, per chi, entro quando e perché. Il tuo brief è firmato con il tuo nome. Gli agenti lo leggono al loro prossimo turno (Ernesto alle 07:15, 13:00 e 18:00) e rispondono nella stessa conversazione. Ernesto di solito manda anche una risposta rapida entro pochi minuti.</p>
                <p className="mt-2">Ernesto ha l&apos;obbligo di ascoltarti, con una priorità seconda solo a quella di JJ: sul lavoro social la tua direzione viene prima del suo piano e dei consigli degli altri agenti, e resta valida finché non chiudi la conversazione. Se la parola di JJ o una regola della casa glielo impedisce, te lo dice e propone la cosa più vicina. Per gli agenti fuori dal social il tuo messaggio è una domanda o una segnalazione: ti rispondono, ma non resta davanti a loro come per Ernesto.</p>
                <p className="mt-2">Una <strong>strategia social</strong> va a Ernesto e orienta ogni piano che fa finché non la chiudi o la sostituisci. Se JJ ha aperta una sua strategia, la sua viene prima.</p>
                <p className="mt-2">Cosa un brief non può fare: pubblicare qualcosa, approvare un post, spendere oltre il budget settimanale della casa per i video generati (Ernesto chiede a JJ), o cambiare le regole della casa. Ogni bozza passa comunque dal controllo clinico e di conformità della casa, e ogni post aspetta comunque l&apos;approvazione di JJ. Puoi mandare venti messaggi al giorno.</p>
            </section>

            <section className={section}>
                <h2 className={h2}>Commenti</h2>
                <p>In <a className="underline" href="/comments">Commenti</a> trovi i commenti YouTube in attesa di risposta, ognuno con la bozza di Samantha. <strong>Suggerisci una risposta</strong> le dà le tue parole o cosa dovrebbe dire la risposta: lei riscrive la bozza al giro successivo, e la nuova bozza passa dal controllo clinico e di conformità della casa come tutte le altre. <strong>Bozza pronta per JJ</strong> gli dice che hai controllato la bozza a schermo. Una risposta viene pubblicata solo quando JJ la approva — approvare è pubblicare — e viene pubblicata esattamente la bozza che ha approvato. Se una bozza non ha passato il controllo di conformità, solo JJ può chiederne un&apos;altra.</p>
                <p className="mt-2"><strong>Dati sanitari.</strong> Se un commento parla della salute di qualcuno, premi <strong>Contiene dati sanitari</strong> e conferma: nessun agente prepara più bozze, e JJ vede il segno. Non incollare mai dati sanitari in un suggerimento, in un brief o in uno strumento di intelligenza artificiale.</p>
                <p className="mt-2">La casa non legge ancora i commenti di Instagram e Facebook.</p>
            </section>

            <section className={section}>
                <h2 className={h2}>Numeri e sito</h2>
                <p>In <a className="underline" href="/performance">Risultati</a> trovi la lettura settimanale di Natascia e i numeri che la casa raccoglie ogni domenica (ricerca, sito, Instagram e Facebook, YouTube, newsletter). <a className="underline" href="/website">Pagine del sito</a> elenca ogni pagina di ggomed.co.uk con il suo stato. Sono entrambi in sola lettura; se lì qualcosa andrebbe cambiato, manda un brief.</p>
            </section>

            <section className={section}>
                <h2 className={h2}>Proporre un post tuo</h2>
                <p>In <a className="underline" href="/posts">Proponi un post</a> porti un post fatto con i tuoi strumenti, per esempio Canva o CapCut: immagine, carosello o reel, per Instagram e Facebook. Il server toglie i metadati, converte i file nel formato giusto e trascrive il parlato; il post entra nel calendario in bozza e un brief con il tuo nome chiede a Ernesto il controllo della casa. Se passa, arriva a JJ; se no, trovi la risposta nei Brief.</p>
                <p className="mt-2">Puoi ritirarlo finché il server non ha preparato i file; dopo, lo chiude JJ. Da Oggi e da qui puoi scaricare i file dei post.</p>
            </section>

            <section className={section}>
                <h2 className={h2}>Caricare i media</h2>
                <p><a className="underline" href="/carico">Carica media</a> accetta video e audio (MP4, MOV, M4V, WebM, MKV, AVI, M4A, MP3, WAV), anche direttamente dal telefono. I file grandi salgono a pezzi e ripartono se il segnale cade: premi <em>Riprendi</em>. Il server prepara il girato per il montaggio. Puoi annullare solo i tuoi caricamenti.</p>
                <p className="mt-2">Non caricare mai niente che mostri o renda riconoscibile un paziente.</p>
            </section>

            <section className={section}>
                <h2 className={h2}>Il tuo account</h2>
                <ul className="list-disc space-y-1 pl-5">
                    <li>La tua password è tua: nessun altro la conosce. Se la dimentichi, chiedi a JJ un nuovo link.</li>
                    <li>Dopo diverse password sbagliate, l&apos;accesso si blocca per quindici minuti.</li>
                    <li>Tutto quello che fai qui viene registrato con il tuo nome.</li>
                    <li>Il tuo accordo firmato: <a className="underline" href="/api/contract/signed">scarica la tua copia</a> (un PDF di GGO Med con il testo firmato e le firme), oppure guardane lo stato nella <a className="underline" href="/benvenuto">pagina di benvenuto</a>.</li>
                </ul>
            </section>
            </div>
        </div>
    );
}
