import { msg } from './i18n'

export interface SummaryTemplate {
  id: string
  label: string
  /** One line explaining when to pick it. */
  hint: string
  /** Section headings, in the order the summary should follow. */
  outline: Array<{ heading: string; guidance: string }>
}

/**
 * A verbale, an interview and a training session do not want the same
 * sections. The outline is what actually shapes the model's answer, so each
 * kind of meeting gets its own.
 */
export const TEMPLATES: SummaryTemplate[] = [
  {
    id: 'riunione',
    label: msg('Riunione'),
    hint: msg('Verbale generico, adatto alla maggior parte delle call di lavoro.'),
    outline: [
      { heading: msg('Sintesi'), guidance: msg('Da tre a cinque frasi su di cosa si è parlato e come è finita.') },
      { heading: msg('Punti chiave'), guidance: msg('I temi affrontati, con il dettaglio che conta.') },
      { heading: msg('Decisioni'), guidance: msg('Cosa è stato deciso o concordato.') },
      { heading: msg('Azioni da fare'), guidance: msg('Elenco con responsabile e scadenza quando emergono.') },
      { heading: msg('Domande aperte'), guidance: msg('Questioni rimaste in sospeso.') },
      { heading: msg('Dettagli rilevanti'), guidance: msg('Numeri, nomi, strumenti, riferimenti citati.') }
    ]
  },
  {
    id: 'formazione',
    label: msg('Formazione o demo'),
    hint: msg('Qualcuno spiega uno strumento o una procedura: privilegia i passaggi operativi.'),
    outline: [
      { heading: msg('Sintesi'), guidance: msg('Cosa è stato insegnato o mostrato, in poche frasi.') },
      { heading: msg('Argomenti trattati'), guidance: msg('Gli argomenti in ordine, con le nozioni che servono.') },
      {
        heading: msg('Procedure passo per passo'),
        guidance:
          msg("Le sequenze operative mostrate, nell'ordine esatto in cui vanno eseguite.")
      },
      { heading: msg('Da ricordare'), guidance: msg('Avvertenze, scorciatoie, errori da evitare citati durante la spiegazione.') },
      { heading: msg('Domande rimaste aperte'), guidance: msg('Dubbi sollevati e non risolti.') },
      { heading: msg('Azioni da fare'), guidance: msg('Cosa provare o configurare dopo, con il responsabile.') }
    ]
  },
  {
    id: 'colloquio',
    label: msg('Colloquio'),
    hint: msg('Selezione di un candidato: esperienza, motivazione, condizioni.'),
    outline: [
      { heading: msg('Sintesi'), guidance: msg('Impressione complessiva e come si è concluso il colloquio.') },
      { heading: msg('Percorso ed esperienza'), guidance: msg('Cosa ha fatto finora il candidato, nelle sue parole.') },
      { heading: msg('Competenze emerse'), guidance: msg('Capacità dimostrate o dichiarate, con gli esempi portati.') },
      { heading: msg('Motivazione e aspettative'), guidance: msg('Perché è interessato e cosa cerca.') },
      { heading: msg('Condizioni discusse'), guidance: msg('Inquadramento, compenso, disponibilità, sede.') },
      { heading: msg('Punti di attenzione'), guidance: msg('Perplessità o aspetti da verificare, senza inventarne.') },
      { heading: msg('Prossimi passi'), guidance: msg('Cosa è stato concordato, con scadenza e responsabile.') }
    ]
  },
  {
    id: 'uno-a-uno',
    label: msg('Uno a uno'),
    hint: msg('Allineamento con una persona del team.'),
    outline: [
      { heading: msg('Sintesi'), guidance: msg('Il senso generale della conversazione.') },
      { heading: msg('Come sta andando'), guidance: msg('Stato del lavoro e del morale, per come è emerso.') },
      { heading: msg('Ostacoli'), guidance: msg('Cosa sta rallentando o bloccando.') },
      { heading: msg('Feedback scambiato'), guidance: msg('Riscontri dati e ricevuti.') },
      { heading: msg('Impegni presi'), guidance: msg('Chi fa cosa, entro quando.') },
      { heading: msg('Da riprendere la prossima volta'), guidance: msg('Temi rimandati.') }
    ]
  },
  {
    id: 'commerciale',
    label: msg('Call commerciale'),
    hint: msg('Conversazione con un cliente o un prospect.'),
    outline: [
      { heading: msg('Sintesi'), guidance: msg('Chi è il cliente, cosa cerca, a che punto siamo.') },
      { heading: msg('Esigenze emerse'), guidance: msg('I problemi che il cliente vuole risolvere, nelle sue parole.') },
      { heading: msg('Obiezioni e dubbi'), guidance: msg('Resistenze sollevate e come sono state affrontate.') },
      { heading: msg('Soluzione proposta'), guidance: msg('Cosa è stato presentato e come è stato accolto.') },
      { heading: msg('Condizioni discusse'), guidance: msg('Prezzi, tempi, vincoli contrattuali citati.') },
      { heading: msg('Prossimi passi'), guidance: msg('Impegni presi dalle due parti, con scadenza.') }
    ]
  }
]

export const DEFAULT_TEMPLATE = 'riunione'

export function templateById(id: string): SummaryTemplate {
  return TEMPLATES.find((template) => template.id === id) ?? TEMPLATES[0]
}

/** The outline as the model receives it. */
export function renderOutline(template: SummaryTemplate): string {
  return template.outline
    .map((section) => `## ${section.heading}\n${section.guidance}`)
    .join('\n\n')
}
