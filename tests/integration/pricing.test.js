import { describe, it, expect, afterEach } from 'vitest';
import { bootApp, PUBLIC } from '../support/jsdom-app.js';
import { seedDocs, center, pricingItem } from '../fixtures/seed.js';
import { mockControl } from '../mocks/firebase/firebase-mock-core.js';

/**
 * Tariffario: sezione "Tariffe" del sito e finestra "Tariffario" dell'area riservata.
 * Voci in public/data/pricing_list, impostazioni in public/data/pricing_settings/main.
 */
let app;
afterEach(() => app?.close());

const plain = (text) => text.replace(/ | /g, ' ').replace(/\s+/g, ' ').trim();
const publicText = () => plain(app.byId('tariffe-pubblica').textContent);
const pricingLinks = () => app.$$('[data-pricing-link]');
const visibleCards = () => app.$$('#public-pricing-grid [data-pricing-section]').map(el => el.getAttribute('data-pricing-section'));

async function visitor(data = {}, options = {}) {
    app = await bootApp({ docs: seedDocs(data), ...options });
    await app.flush();
    return app;
}

async function admin(data = {}) {
    app = await bootApp({ docs: seedDocs({ centers: [center({ id: 'c1' })], ...data }) });
    await app.login();
    app.window.closeSyncReportModal();
    await app.window.openPricingAdminModal();
    await app.flush();
    return app;
}

describe('sezione Tariffe del sito', () => {
    it('senza tariffario salvato mostra i prezzi di partenza: osteopatia 50 €, idrocolonterapia 120 €', async () => {
        await visitor();
        expect(app.isHidden('tariffe-pubblica')).toBe(false);
        expect(visibleCards()).toEqual(['osteopatia', 'idrocolonterapia']);
        expect(publicText()).toContain('Seduta di osteopatia 50 €');
        expect(publicText()).toContain('Seduta di idrocolonterapia 120 €');
        expect(publicText()).toContain('Via San Giuseppe 25');
        // stesso prezzo nelle due sedi: CMS e Polisalute, uno per riga
        const places = app.$$('[data-pricing-section="idrocolonterapia"] [data-pricing-place]').map(li => plain(li.textContent));
        expect(places).toEqual(['CMS Centro Medico Polispecialistico, Piazza Risorgimento 3, Carate Brianza', 'Centro Polisalute, Via E. de Amicis 67, Cinisello Balsamo']);
        expect(pricingLinks().every(a => !a.classList.contains('hidden'))).toBe(true);
        expect(app.isHidden('public-pricing-updated')).toBe(true);
    });

    it('mostra le voci salvate da Silvia, in ordine, senza quelle nascoste, con la data di aggiornamento', async () => {
        await visitor({
            pricingItems: [
                pricingItem({ id: 'a', title: 'Prima visita', price: 60, duration: '60 minuti', order: 1 }),
                pricingItem({ id: 'b', title: 'Seduta di controllo', price: 50, note: 'dalla seconda seduta', order: 2 }),
                pricingItem({ id: 'c', title: 'Voce in prova', price: 10, visible: false, order: 3 }),
                pricingItem({ id: 'd', section: 'idrocolonterapia', title: 'Seduta di idrocolonterapia', price: 120, order: 1 })
            ],
            pricingSettings: { showOnSite: true, itemsSaved: true, updatedAt: '2026-12-06T10:00:00.000Z', subtitles: { osteopatia: 'Studio di Carate', idrocolonterapia: 'CMS e Polisalute' } }
        });
        const osteo = plain(app.$('[data-pricing-section="osteopatia"]').textContent);
        expect(osteo.indexOf('Prima visita')).toBeLessThan(osteo.indexOf('Seduta di controllo'));
        expect(osteo).toContain('60 minuti');
        expect(osteo).toContain('dalla seconda seduta');
        expect(osteo).toContain('Studio di Carate');
        expect(osteo).not.toContain('Voce in prova');
        expect(app.text('public-pricing-updated')).toBe('Tariffe aggiornate a dicembre 2026');
    });

    it('una sezione senza voci visibili non compare; se non resta nulla sparisce tutta la sezione e il link nel menu', async () => {
        await visitor({ pricingItems: [pricingItem({ id: 'a', section: 'idrocolonterapia' })], pricingSettings: { itemsSaved: true } });
        expect(visibleCards()).toEqual(['idrocolonterapia']);
        app.close();
        await visitor({ pricingItems: [], pricingSettings: { itemsSaved: true } });
        expect(app.isHidden('tariffe-pubblica')).toBe(true);
        expect(pricingLinks().every(a => a.classList.contains('hidden'))).toBe(true);
    });

    it('con "Mostra il tariffario sul sito" spento la sezione è nascosta', async () => {
        await visitor({ pricingItems: [pricingItem()], pricingSettings: { showOnSite: false, itemsSaved: true } });
        expect(app.isHidden('tariffe-pubblica')).toBe(true);
        expect(pricingLinks().every(a => a.classList.contains('hidden'))).toBe(true);
    });

    it('se il database non risponde non mostra prezzi (nemmeno quelli di partenza)', async () => {
        await visitor({}, { beforeScript: () => mockControl.failNext('getDocs', `${PUBLIC}/pricing_list`, { persistent: true }) });
        expect(app.isHidden('tariffe-pubblica')).toBe(true);
        expect(app.byId('public-pricing-grid').innerHTML).toBe('');
        // le altre sezioni restano
        expect(app.$$('#public-treatments-grid > div')).toHaveLength(3);
    });

    it('i testi delle voci sono mostrati come testo, non come HTML', async () => {
        await visitor({ pricingItems: [pricingItem({ title: '<img src=x onerror=alert(1)>Seduta' })], pricingSettings: { itemsSaved: true } });
        expect(app.$('#public-pricing-grid img')).toBeNull();
        expect(publicText()).toContain('<img src=x onerror=alert(1)>Seduta');
    });
});

describe('Tariffario nell’area riservata', () => {
    it('prima modifica: salva nel database anche le voci di partenza e aggiorna subito il sito', async () => {
        await admin();
        expect(app.text('pricing-admin-updated')).toContain('Prezzi di partenza');
        expect(app.text('pricing-management-list')).toContain('Seduta di osteopatia');
        app.setValue('pricing-section', 'osteopatia');
        app.setValue('pricing-title', 'Ciclo di 5 sedute');
        app.setValue('pricing-price', '225');
        app.setValue('pricing-note', 'da usare entro 6 mesi');
        await app.submit('pricing-form');
        expect(app.toast()).toBe('Voce aggiunta al tariffario.');
        const saved = mockControl.list(`${PUBLIC}/pricing_list`);
        expect(saved.map(i => i.title).sort()).toEqual(['Ciclo di 5 sedute', 'Seduta di idrocolonterapia', 'Seduta di osteopatia']);
        const added = saved.find(i => i.title === 'Ciclo di 5 sedute');
        expect(added).toMatchObject({ section: 'osteopatia', price: 225, note: 'da usare entro 6 mesi', visible: true, order: 2 });
        expect(app.mock.get(`${PUBLIC}/pricing_settings/main`)).toMatchObject({ itemsSaved: true, showOnSite: true });
        expect(app.mock.get(`${PUBLIC}/pricing_settings/main`).updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        expect(publicText()).toContain('Ciclo di 5 sedute da usare entro 6 mesi 225 €');
        expect(app.byId('pricing-title').value).toBe('');
    });

    it('modifica il prezzo di una voce', async () => {
        await admin({ pricingItems: [pricingItem({ id: 'pr_1', price: 50 })], pricingSettings: { itemsSaved: true } });
        app.window.editPricingItem('pr_1');
        expect(app.text('pricing-form-title')).toBe('Modifica voce');
        expect(app.byId('pricing-price').value).toBe('50');
        app.setValue('pricing-price', '55');
        await app.submit('pricing-form');
        expect(app.mock.get(`${PUBLIC}/pricing_list/pr_1`).price).toBe(55);
        expect(app.toast()).toBe('Voce del tariffario aggiornata.');
        expect(publicText()).toContain('Seduta di osteopatia 55 €');
        expect(app.text('pricing-form-title')).toBe('Aggiungi voce');
    });

    it('nasconde una voce senza eliminarla', async () => {
        await admin({ pricingItems: [pricingItem({ id: 'pr_1' }), pricingItem({ id: 'pr_2', title: 'Seconda', order: 2 })], pricingSettings: { itemsSaved: true } });
        app.window.editPricingItem('pr_2');
        app.byId('pricing-visible').checked = false;
        await app.submit('pricing-form');
        expect(app.mock.get(`${PUBLIC}/pricing_list/pr_2`).visible).toBe(false);
        expect(app.text('pricing-management-list')).toContain('Nascosta');
        expect(publicText()).not.toContain('Seconda');
    });

    it('cambia l’ordine delle voci con le frecce', async () => {
        await admin({ pricingItems: [pricingItem({ id: 'a', title: 'Prima', order: 1 }), pricingItem({ id: 'b', title: 'Seconda', order: 2 })], pricingSettings: { itemsSaved: true } });
        await app.window.movePricingItem('b', -1);
        await app.flush();
        expect(app.mock.get(`${PUBLIC}/pricing_list/b`).order).toBe(1);
        expect(app.mock.get(`${PUBLIC}/pricing_list/a`).order).toBe(2);
        const osteo = publicText();
        expect(osteo.indexOf('Seconda')).toBeLessThan(osteo.indexOf('Prima'));
    });

    it('elimina una voce dopo conferma; eliminando l’ultima la scheda sparisce dal sito', async () => {
        await admin({ pricingItems: [pricingItem({ id: 'a' }), pricingItem({ id: 'b', section: 'idrocolonterapia', title: 'Idro', price: 120 })], pricingSettings: { itemsSaved: true } });
        app.window.confirmDeletePricingItem('a');
        expect(app.text('confirm-text')).toContain('Seduta di osteopatia');
        await app.confirm();
        expect(app.mock.has(`${PUBLIC}/pricing_list/a`)).toBe(false);
        expect(app.toast()).toBe('Voce eliminata dal tariffario.');
        expect(visibleCards()).toEqual(['idrocolonterapia']);
    });

    it('eliminando una voce di partenza non ricompare al caricamento successivo', async () => {
        await admin();
        app.window.confirmDeletePricingItem('pr_osteopatia_seduta');
        await app.confirm();
        expect(app.mock.has(`${PUBLIC}/pricing_list/pr_osteopatia_seduta`)).toBe(false);
        expect(app.mock.has(`${PUBLIC}/pricing_list/pr_idrocolonterapia_seduta`)).toBe(true);
        await app.fn.loadPublicPricing();
        expect(app.state.pricing.items.map(i => i.id)).toEqual(['pr_idrocolonterapia_seduta']);
    });

    it('impostazioni: spegne il tariffario sul sito e cambia il testo della sede', async () => {
        await admin({ pricingItems: [pricingItem()], pricingSettings: { itemsSaved: true, updatedAt: '2026-11-01T10:00:00.000Z' } });
        expect(app.byId('pricing-show-on-site').checked).toBe(true);
        app.setValue('pricing-subtitle-osteopatia', 'Studio di Via San Giuseppe');
        app.byId('pricing-show-on-site').checked = false;
        await app.submit('pricing-settings-form');
        expect(app.toast()).toBe('Impostazioni del tariffario salvate.');
        const settings = app.mock.get(`${PUBLIC}/pricing_settings/main`);
        expect(settings).toMatchObject({ showOnSite: false, subtitles: { osteopatia: 'Studio di Via San Giuseppe' } });
        // le impostazioni non cambiano la data "Tariffe aggiornate a…"
        expect(settings.updatedAt).toBe('2026-11-01T10:00:00.000Z');
        expect(app.isHidden('tariffe-pubblica')).toBe(true);
    });

    it('luoghi: uno per riga, salvati senza righe vuote e mostrati uno sotto l’altro', async () => {
        await admin({ pricingItems: [pricingItem({ section: 'idrocolonterapia' })], pricingSettings: { itemsSaved: true } });
        expect(app.byId('pricing-subtitle-idrocolonterapia').value.split('\n')).toHaveLength(2);
        app.setValue('pricing-subtitle-idrocolonterapia', '  CMS Carate Brianza \n\n Polisalute Cinisello  \n');
        await app.submit('pricing-settings-form');
        expect(app.mock.get(`${PUBLIC}/pricing_settings/main`).subtitles.idrocolonterapia).toBe('CMS Carate Brianza\nPolisalute Cinisello');
        expect(app.$$('[data-pricing-place]').map(li => plain(li.textContent))).toEqual(['CMS Carate Brianza', 'Polisalute Cinisello']);
    });

    it('rifiuta una voce senza prezzo valido', async () => {
        await admin();
        app.setValue('pricing-title', 'Senza prezzo');
        app.setValue('pricing-price', '');
        await app.submit('pricing-form');
        expect(app.toast()).toBe('Scrivi la voce e un prezzo valido.');
        expect(app.mock.list(`${PUBLIC}/pricing_list`)).toEqual([]);
    });

    it('segnala l’errore se il salvataggio fallisce e conserva il modulo', async () => {
        await admin({ pricingItems: [pricingItem()], pricingSettings: { itemsSaved: true } });
        app.setValue('pricing-title', 'Nuova voce');
        app.setValue('pricing-price', '70');
        app.mock.failNext('setDoc', `${PUBLIC}/pricing_list`);
        await app.submit('pricing-form');
        expect(app.toast()).toBe('Errore: voce non salvata. Controlla i permessi Firestore.');
        expect(app.state.pricing.items.map(i => i.title)).toEqual(['Seduta di osteopatia']);
        expect(app.byId('pricing-title').value).toBe('Nuova voce');
    });

    it('se il tariffario non si riesce a leggere, la finestra non si apre (niente salvataggi alla cieca)', async () => {
        app = await bootApp({ docs: seedDocs({ centers: [center({ id: 'c1' })] }), beforeScript: () => mockControl.failNext('getDocs', `${PUBLIC}/pricing_list`, { persistent: true }) });
        await app.login();
        app.window.closeSyncReportModal();
        await app.window.openPricingAdminModal();
        expect(app.isHidden('pricing-admin-modal')).toBe(true);
        expect(app.toast()).toBe('Tariffario non disponibile: controlla la connessione e riprova.');
    });

    it('i prezzi privati dei compensi non finiscono nel tariffario pubblico', async () => {
        await admin();
        const publicPaths = Object.keys(app.mock.dump()).filter(p => p.startsWith(PUBLIC));
        expect(publicPaths.some(p => p.includes('settings/finance'))).toBe(false);
        expect(app.state.pricing.items.every(i => !('rateOsteopatia' in i))).toBe(true);
    });
});

describe('backup del tariffario', () => {
    it('esporta e ripristina voci e impostazioni salvate', async () => {
        await admin({ pricingItems: [pricingItem({ id: 'pr_9', price: 65 })], pricingSettings: { itemsSaved: true, showOnSite: true } });
        const payload = app.fn.buildBackupPayload();
        expect(payload.data.pricingItems.map(i => i.id)).toEqual(['pr_9']);
        expect(payload.data.pricingSettings).toMatchObject({ itemsSaved: true });
        expect(payload.counts.pricingItems).toBe(1);
        expect(app.fn.validateBackupPayload(structuredClone(payload)).data.pricingItems).toHaveLength(1);
    });

    it('un backup vecchio senza tariffario resta valido', async () => {
        await admin();
        const payload = app.fn.buildBackupPayload();
        delete payload.data.pricingItems;
        delete payload.data.pricingSettings;
        const checked = app.fn.validateBackupPayload(payload);
        expect(checked.data.pricingItems).toEqual([]);
        expect(checked.data.pricingSettings).toBeNull();
    });

    it('le voci di partenza (mai salvate) non entrano nel backup', async () => {
        await admin();
        expect(app.fn.buildBackupPayload().data.pricingItems).toEqual([]);
    });
});
