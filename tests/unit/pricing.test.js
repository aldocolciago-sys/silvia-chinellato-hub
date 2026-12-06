import { describe, it, expect } from 'vitest';
import { loadFunctions } from '../support/app-source.js';

/** Funzioni pure del tariffario (sezione "Tariffe" del sito). */
const { normalizePricing, formatPriceEuro, pricingUpdatedLabel, pricingPlaces } = loadFunctions(
    ['normalizePricing', 'formatPriceEuro', 'pricingUpdatedLabel', 'pricingPlaces'],
    { structuredClone },
    { consts: ['PRICING_SECTIONS', 'DEFAULT_PRICING_ITEMS', 'DEFAULT_PRICING_SETTINGS'] }
);

/** Lo spazio prima di € è un a-capo non separabile: nei confronti lo trattiamo come spazio normale. */
const plain = (text) => text.replace(/ | /g, ' ');

const item = (overrides = {}) => ({ id: 'pr_1', section: 'osteopatia', title: 'Seduta', price: 50, visible: true, order: 1, ...overrides });

describe('formatPriceEuro', () => {
    it.each([
        [50, '50 €'],
        [120, '120 €'],
        [37.5, '37,50 €'],
        [0, '0 €']
    ])('%s → %s', (value, expected) => {
        expect(plain(formatPriceEuro(value))).toBe(expected);
    });

    it('valori non numerici: stringa vuota', () => {
        expect(formatPriceEuro('abc')).toBe('');
        expect(formatPriceEuro(undefined)).toBe('');
    });
});

describe('normalizePricing', () => {
    it('database vuoto e tariffario mai salvato: voci predefinite (osteopatia 50 €, idrocolonterapia 120 €)', () => {
        const pricing = normalizePricing([], null);
        expect(pricing).toMatchObject({ loaded: true, source: 'defaults', settingsFromDb: false });
        expect(pricing.items.map(i => [i.section, i.title, i.price])).toEqual([
            ['osteopatia', 'Seduta di osteopatia', 50],
            ['idrocolonterapia', 'Seduta di idrocolonterapia', 120]
        ]);
        expect(pricing.settings.showOnSite).toBe(true);
        expect(pricing.settings.subtitles.osteopatia).toContain('Via San Giuseppe 25');
        expect(pricing.settings.subtitles.idrocolonterapia).toContain('Polisalute');
    });

    it('se Silvia ha eliminato tutte le voci, non tornano quelle predefinite', () => {
        const pricing = normalizePricing([], { itemsSaved: true, showOnSite: true });
        expect(pricing.source).toBe('database');
        expect(pricing.items).toEqual([]);
    });

    it('le voci del database sostituiscono quelle predefinite, in ordine di sezione e posizione', () => {
        const pricing = normalizePricing([
            item({ id: 'b', section: 'idrocolonterapia', title: 'Idro', price: 120, order: 1 }),
            item({ id: 'c', title: 'Ciclo di 5 sedute', price: 225, order: 2 }),
            item({ id: 'a', title: 'Seduta', price: '50', order: 1 })
        ], null);
        expect(pricing.source).toBe('database');
        expect(pricing.items.map(i => i.id)).toEqual(['a', 'c', 'b']);
        expect(pricing.items[0].price).toBe(50);
    });

    it('scarta voci non valide (sezione sconosciuta, prezzo mancante o negativo, id non sicuro)', () => {
        const pricing = normalizePricing([
            item({ id: 'ok' }),
            item({ id: 'x1', section: 'massaggi' }),
            item({ id: 'x2', price: 'abc' }),
            item({ id: 'x3', price: -10 }),
            item({ id: 'x4', title: '   ' }),
            item({ id: "x5');alert(1);('" })
        ], null);
        expect(pricing.items.map(i => i.id)).toEqual(['ok']);
    });

    it('impostazioni: valori mancanti presi dai predefiniti; un sottotitolo svuotato resta vuoto', () => {
        const pricing = normalizePricing([item()], { showOnSite: false, subtitles: { osteopatia: '' }, updatedAt: '2026-12-06T10:00:00.000Z' });
        expect(pricing.settings.showOnSite).toBe(false);
        expect(pricing.settings.subtitles.osteopatia).toBe('');
        expect(pricing.settings.subtitles.idrocolonterapia).toContain('CMS');
        expect(pricing.settingsFromDb).toBe(true);
    });

    it('una voce senza "visible" è visibile', () => {
        const { visible, ...rest } = item();
        expect(normalizePricing([rest], null).items[0].visible).toBe(true);
    });
});

describe('pricingPlaces', () => {
    it('un luogo per riga, senza spazi e righe vuote', () => {
        expect(pricingPlaces('  CMS, Carate \r\n\n Polisalute, Cinisello  ')).toEqual(['CMS, Carate', 'Polisalute, Cinisello']);
        expect(pricingPlaces('')).toEqual([]);
        expect(pricingPlaces(undefined)).toEqual([]);
    });
    it('idrocolonterapia: per partenza CMS e Polisalute, ognuno con il suo indirizzo', () => {
        expect(pricingPlaces(normalizePricing([], null).settings.subtitles.idrocolonterapia)).toEqual([
            'CMS Centro Medico Polispecialistico, Piazza Risorgimento 3, Carate Brianza',
            'Centro Polisalute, Via E. de Amicis 67, Cinisello Balsamo'
        ]);
    });
});

describe('pricingUpdatedLabel', () => {
    it('mese e anno in italiano', () => {
        expect(pricingUpdatedLabel('2026-12-06T10:00:00.000Z')).toBe('Tariffe aggiornate a dicembre 2026');
    });
    it('senza data valida: nessuna scritta', () => {
        expect(pricingUpdatedLabel(null)).toBe('');
        expect(pricingUpdatedLabel('non una data')).toBe('');
    });
});
