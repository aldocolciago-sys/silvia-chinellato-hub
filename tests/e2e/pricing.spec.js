import { test, expect, loginViaUi, firestore, isMobile } from './fixtures.js';
import { seedDocs, center, PUBLIC } from '../fixtures/seed.js';

/** Tariffario: Silvia aggiunge e modifica le voci dall'area riservata, il sito le mostra nella sezione Tariffe. */
test.describe('tariffario', () => {
    test.use({ firebaseSeed: { docs: seedDocs({ centers: [center({ id: 'c1', name: 'Centro Polisalute' })] }), popupUser: { email: 'silviachine@gmail.com', uid: 'uid-silvia' } } });

    async function openPricing(page) {
        if (isMobile(page)) {
            await page.locator('#mobile-admin-nav').getByRole('button', { name: 'Altro' }).click();
            await page.locator('#mobile-admin-more').getByRole('button', { name: 'Tariffario', exact: true }).click();
        } else {
            await page.locator('#private-view > header').getByTitle('Tariffario', { exact: true }).click();
        }
        await expect(page.locator('#pricing-admin-modal')).toBeVisible();
    }

    test('aggiunge una voce e modifica un prezzo: il sito si aggiorna', async ({ page, pageErrors }) => {
        await loginViaUi(page);
        await openPricing(page);
        const modal = page.locator('#pricing-admin-modal');
        await expect(modal.locator('[data-pricing-admin-section="osteopatia"]')).toContainText('Seduta di osteopatia');

        await modal.getByLabel('Sezione').selectOption('osteopatia');
        await modal.getByLabel('Voce *').fill('Prima visita');
        await modal.getByLabel('Prezzo (€) *').fill('60');
        await modal.getByLabel('Durata (facoltativa)').fill('60 minuti');
        await modal.getByRole('button', { name: 'Salva voce' }).click();
        await expect(page.locator('#toast-message')).toHaveText('Voce aggiunta al tariffario.');

        const osteo = modal.locator('[data-pricing-admin-section="osteopatia"] [data-pricing-item]');
        await expect(osteo).toHaveCount(2);
        // la nuova voce va in cima con la freccia "su"
        await modal.getByRole('button', { name: 'Sposta su: Prima visita' }).click();
        await expect(osteo.first()).toContainText('Prima visita');

        await modal.locator('[data-pricing-admin-section="idrocolonterapia"]').getByRole('button', { name: 'Modifica' }).click();
        await expect(modal.getByLabel('Prezzo (€) *')).toHaveValue('120');
        await modal.getByLabel('Prezzo (€) *').fill('125');
        await modal.getByRole('button', { name: 'Aggiorna voce' }).click();
        await expect(page.locator('#toast-message')).toHaveText('Voce del tariffario aggiornata.');

        const saved = await firestore(page).list(`${PUBLIC}/pricing_list`);
        expect(saved.map(i => [i.title, i.price]).sort()).toEqual([['Prima visita', 60], ['Seduta di idrocolonterapia', 125], ['Seduta di osteopatia', 50]]);

        await modal.getByRole('button', { name: 'Chiudi' }).first().click();
        await expect(modal).toBeHidden();
        await page.evaluate(() => window.handleLogout?.());
        await expect(page.locator('#public-view')).toBeVisible();
        const section = page.locator('#tariffe-pubblica');
        await expect(section.locator('[data-pricing-section="osteopatia"] [data-pricing-row]').first()).toContainText('Prima visita');
        await expect(section.locator('[data-pricing-section="idrocolonterapia"] [data-pricing-price]')).toHaveText(/^125\s€$/);
        await expect(section).toContainText(/Tariffe aggiornate a \w+ \d{4}/);
        expect(pageErrors.map(e => e.message)).toEqual([]);
    });

    test('elimina una voce dopo conferma', async ({ page }) => {
        await loginViaUi(page);
        await openPricing(page);
        const modal = page.locator('#pricing-admin-modal');
        await modal.locator('[data-pricing-admin-section="osteopatia"]').getByRole('button', { name: 'Elimina' }).click();
        await expect(page.locator('#confirm-text')).toContainText('Seduta di osteopatia');
        await page.locator('#confirm-ok-btn').click();
        await expect(page.locator('#toast-message')).toHaveText('Voce eliminata dal tariffario.');
        await expect(modal.locator('[data-pricing-admin-section="osteopatia"]')).toContainText('Nessuna voce');
        expect(await firestore(page).has(`${PUBLIC}/pricing_list/pr_osteopatia_seduta`)).toBe(false);
    });
});
