import { expect, test } from '@playwright/test';
import { penaltyOf } from '../../../services/post-service/src/modules/penalties/ladder';

const DAY = 86_400_000;
const now = new Date('2026-12-01T12:00:00Z');
const ago = (days: number) => ({ createdAt: new Date(now.getTime() - days * DAY) });

test.describe('penaltyOf', () => {
	test('no violations, no penalty', () => {
		expect(penaltyOf([], now)).toMatchObject({ level: 0, isActive: false, isPermanent: false });
	});

	test('the first violation lasts 7 days from the newest one', () => {
		expect(penaltyOf([ago(6)], now)).toMatchObject({ level: 1, isActive: true });
		expect(penaltyOf([ago(8)], now)).toMatchObject({ level: 1, isActive: false });
	});

	test('the second lasts 30 days, and the expired first still counts towards the level', () => {
		expect(penaltyOf([ago(200), ago(29)], now)).toMatchObject({ level: 2, isActive: true });
		expect(penaltyOf([ago(200), ago(31)], now)).toMatchObject({ level: 2, isActive: false });
	});

	test('the third and later are permanent, whatever their age', () => {
		const penalty = penaltyOf([ago(900), ago(800), ago(700)], now);
		expect(penalty).toMatchObject({ level: 3, isActive: true, isPermanent: true, until: null });
		expect(penaltyOf([ago(1), ago(2), ago(3), ago(4)], now).isPermanent).toBe(true);
	});
});
