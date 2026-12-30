import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../server/app.js';
describe('API access controls', () => {
    it('rejects profile and wallet requests without Telegram init data', async () => {
        await request(app).get('/api/me').expect(401);
        await request(app).get('/api/wallet').expect(401);
        await request(app).post('/api/deposits').send({ amountSantim: 5000, method: 'telebirr' }).expect(401);
        await request(app).get('/api/deposits').expect(401);
    });
    it('returns a structured error for unknown API paths', async () => {
        const response = await request(app).get('/api/not-a-route').expect(404);
        expect(response.body).toMatchObject({ error: 'NOT_FOUND' });
    });
});
